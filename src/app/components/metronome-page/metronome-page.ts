import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  OnDestroy,
  signal,
} from '@angular/core';
import { MetronomeControlsComponent } from '../metronome-controls/metronome-controls';
import { MetronomeHeaderComponent } from '../metronome-header/metronome-header';
import { SavedSequencesMenuComponent } from '../saved-sequences-menu/saved-sequences-menu';
import { TimelineEditorComponent } from '../timeline-editor/timeline-editor';
import {
  PersistedState,
  SavedSequence,
  SoundProfile,
  SOUND_PROFILES,
  Theme,
  TimelinePersistedSlot,
  TimelineSlot,
  TimeSignature,
  VALID_DENOMINATORS,
  WorkletConfig,
  WorkletMessage,
} from '../../models/metronome.models';
import { MetronomeAudioService } from '../../services/metronome-audio.service';
import { KeepAwakeService } from '../../services/keep-awake.service';
import { MetronomeDataService } from '../../services/metronome-data.service';
import { MetronomeStorageService } from '../../services/metronome-storage.service';
import { SequenceIoService } from '../../services/sequence-io.service';

@Component({
  selector: 'app-metronome-page',
  imports: [
    MetronomeHeaderComponent,
    SavedSequencesMenuComponent,
    MetronomeControlsComponent,
    TimelineEditorComponent,
  ],
  host: {
    '(window:keydown)': 'onWindowKeydown($event)',
    '(document:visibilitychange)': 'onDocumentVisibilityChange()',
  },
  templateUrl: './metronome-page.html',
  styleUrl: './metronome-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MetronomePageComponent implements OnDestroy {
  protected readonly title = 'Metronome Lab';
  protected readonly validDenominators = VALID_DENOMINATORS;
  protected readonly soundProfiles = SOUND_PROFILES;
  protected readonly minBpm = 30;
  protected readonly maxBpm = 320;

  protected readonly bpm = signal(120);
  protected readonly loopEnabled = signal(true);
  protected readonly soundProfile = signal<SoundProfile>('classic');
  protected readonly preCountNumerator = signal(4);
  protected readonly preCountDenominator = signal(4);
  protected readonly timeline = signal<TimelineSlot[]>([
    { id: 1, numerator: 4, denominator: 4, repeatCount: 1 },
  ]);
  protected readonly theme = signal<Theme>('dark');

  protected readonly isPlaying = signal(false);
  protected readonly isStarting = signal(false);
  protected readonly playbackError = signal<string | null>(null);
  protected readonly isPreCountActive = signal(false);
  protected readonly activeBarIndex = signal(-1);
  protected readonly activeBeat = signal(0);
  protected readonly elapsedSeconds = signal(0);
  protected readonly isMenuOpen = signal(false);
  protected readonly saveSequenceName = signal('');
  protected readonly savedSequences = signal<SavedSequence[]>([]);
  protected readonly activeSequenceName = signal<string | null>(null);
  protected readonly editingSequenceOriginalName = signal<string | null>(null);
  protected readonly menuNotice = signal<string | null>(null);

  protected readonly elapsedLabel = computed(() => this.formatElapsedTime(this.elapsedSeconds()));

  protected readonly stateLabel = computed(() => {
    if (this.playbackError()) {
      return this.playbackError()!;
    }

    if (this.isStarting()) {
      return 'Preparing audio…';
    }

    if (!this.isPlaying()) {
      return 'Stopped';
    }

    if (this.isPreCountActive()) {
      return `Pre-count beat ${this.activeBeat()} of ${this.preCountNumerator()}`;
    }

    const barNumber = this.activeBarIndex() + 1;
    const barCount = this.timeline().length;
    return `Bar ${barNumber}/${barCount} · Beat ${this.activeBeat()}`;
  });

  private readonly metronomeAudioService = inject(MetronomeAudioService);
  private readonly keepAwakeService = inject(KeepAwakeService);
  private readonly metronomeDataService = inject(MetronomeDataService);
  private readonly metronomeStorageService = inject(MetronomeStorageService);
  private readonly sequenceIoService = inject(SequenceIoService);
  private nextTimelineId = 2;
  private elapsedTimerId: number | null = null;
  private elapsedStartTimeMs: number | null = null;
  private activeSlotScrollRafId: number | null = null;
  private themeTransitionTimerId: number | null = null;
  private tapTimes: number[] = [];

  constructor() {
    this.loadState();
    this.syncThemeToDocument();

    effect(() => {
      this.saveState();
    });

    effect(() => {
      const config = this.buildWorkletConfig();
      this.metronomeAudioService.applyConfig(config);
    });

    effect(() => {
      const playing = this.isPlaying();
      const inPreCount = this.isPreCountActive();
      const activeIndex = this.activeBarIndex();

      if (this.activeSlotScrollRafId !== null) {
        window.cancelAnimationFrame(this.activeSlotScrollRafId);
        this.activeSlotScrollRafId = null;
      }

      if (!playing || inPreCount || activeIndex < 0) {
        return;
      }

      this.scrollActiveSlotIntoView(activeIndex);
    });
  }

  ngOnDestroy(): void {
    this.clearThemeTransitionTimer();
    this.resetPlaybackState();
    void this.keepAwakeService.destroy();
    void this.metronomeAudioService.destroy();
  }

  protected setBpm(rawValue: string): void {
    const parsed = Number.parseInt(rawValue, 10);
    if (Number.isNaN(parsed)) {
      return;
    }

    this.bpm.set(this.clamp(parsed, this.minBpm, this.maxBpm));
  }

  protected setPreCountNumerator(rawValue: string): void {
    const parsed = Number.parseInt(rawValue, 10);
    if (Number.isNaN(parsed)) {
      return;
    }

    this.preCountNumerator.set(this.clamp(parsed, 0, 16));
  }

  protected setPreCountDenominator(rawValue: string): void {
    const parsed = Number.parseInt(rawValue, 10);
    if (!VALID_DENOMINATORS.includes(parsed)) {
      return;
    }

    this.preCountDenominator.set(parsed);
  }

  protected toggleTheme(): void {
    this.theme.set(this.theme() === 'dark' ? 'light' : 'dark');
    this.syncThemeToDocument();
  }

  protected toggleLoop(): void {
    this.loopEnabled.update((current) => !current);
  }

  protected adjustBpm(amount: number): void {
    this.bpm.set(this.clamp(this.bpm() + amount, this.minBpm, this.maxBpm));
  }

  protected tapTempo(): void {
    const now = Date.now();
    const previousTap = this.tapTimes.at(-1);

    if (previousTap === undefined || now - previousTap > 2000) {
      this.tapTimes = [now];
      return;
    }

    this.tapTimes = [...this.tapTimes, now].slice(-6);
    if (this.tapTimes.length < 2) {
      return;
    }

    const totalInterval = this.tapTimes
      .slice(1)
      .reduce((sum, tap, index) => sum + tap - this.tapTimes[index], 0);
    const averageInterval = totalInterval / (this.tapTimes.length - 1);
    this.bpm.set(this.clamp(Math.round(60000 / averageInterval), this.minBpm, this.maxBpm));
  }

  protected setSoundProfile(rawValue: string): void {
    if (!SOUND_PROFILES.includes(rawValue as SoundProfile)) {
      return;
    }

    this.soundProfile.set(rawValue as SoundProfile);
  }

  protected soundProfileLabel(profile: SoundProfile): string {
    switch (profile) {
      case 'analog':
        return 'Analog';
      case 'clave':
        return 'Clave';
      case 'snap':
        return 'Snap';
      case 'wood':
        return 'Wood';
      case 'digital':
        return 'Digital';
      case 'soft':
        return 'Soft';
      case 'bell':
        return 'Bell';
      case 'clicky':
        return 'Clicky';
      case 'classic':
      default:
        return 'Classic';
    }
  }

  protected toggleMenu(): void {
    this.isMenuOpen.update((current) => !current);
    this.menuNotice.set(null);
  }

  protected closeMenu(): void {
    this.isMenuOpen.set(false);
  }

  protected updateSaveSequenceName(rawValue: string): void {
    this.saveSequenceName.set(rawValue);
    if (this.menuNotice()) {
      this.menuNotice.set(null);
    }
  }

  protected saveCurrentSequence(): void {
    const name = this.saveSequenceName().trim();
    if (!name) {
      this.menuNotice.set('Enter a name before saving the sequence.');
      return;
    }

    const editingOriginalName = this.editingSequenceOriginalName();
    const nextSequence: SavedSequence = {
      name,
      bpm: this.bpm(),
      timeline: this.metronomeDataService.serializeTimeline(this.timeline()),
    };

    let replacedExisting = false;
    let blockedByNameConflict = false;
    this.savedSequences.update((sequences) => {
      const existingIndex = sequences.findIndex(
        (sequence) => sequence.name.toLowerCase() === name.toLowerCase(),
      );

      if (editingOriginalName) {
        const editingIndex = sequences.findIndex((sequence) => sequence.name === editingOriginalName);
        if (editingIndex < 0) {
          return sequences;
        }

        if (existingIndex >= 0 && existingIndex !== editingIndex) {
          blockedByNameConflict = true;
          return sequences;
        }

        replacedExisting = true;
        const nextSequences = [...sequences];
        nextSequences[editingIndex] = nextSequence;
        return nextSequences;
      }

      if (existingIndex < 0) {
        return [...sequences, nextSequence];
      }

      replacedExisting = true;
      const nextSequences = [...sequences];
      nextSequences[existingIndex] = nextSequence;
      return nextSequences;
    });

    if (blockedByNameConflict) {
      this.menuNotice.set(`A sequence named "${name}" already exists.`);
      return;
    }

    this.activeSequenceName.set(name);
    this.saveSequenceName.set(name);
    this.editingSequenceOriginalName.set(name);
    this.menuNotice.set(replacedExisting ? `Updated "${name}".` : `Saved "${name}".`);
  }

  protected loadSavedSequence(name: string): void {
    const sequence = this.savedSequences().find((entry) => entry.name === name);
    if (!sequence) {
      this.menuNotice.set('Sequence not found.');
      return;
    }

    if (this.isPlaying()) {
      this.stopPlayback();
    }

    this.bpm.set(this.clamp(sequence.bpm ?? 120, this.minBpm, this.maxBpm));
    this.applySavedTimeline(sequence.timeline);
    this.activeSequenceName.set(sequence.name);
    this.saveSequenceName.set(sequence.name);
    this.editingSequenceOriginalName.set(null);
    this.menuNotice.set(`Loaded "${sequence.name}".`);
    this.isMenuOpen.set(false);
  }

  protected editSavedSequence(name: string): void {
    const sequence = this.savedSequences().find((entry) => entry.name === name);
    if (!sequence) {
      this.menuNotice.set('Sequence not found.');
      return;
    }

    if (this.isPlaying()) {
      this.stopPlayback();
    }

    this.bpm.set(this.clamp(sequence.bpm ?? 120, this.minBpm, this.maxBpm));
    this.applySavedTimeline(sequence.timeline);
    this.activeSequenceName.set(sequence.name);
    this.saveSequenceName.set(sequence.name);
    this.editingSequenceOriginalName.set(sequence.name);
    this.menuNotice.set(`Editing "${sequence.name}".`);
  }

  protected deleteSavedSequence(name: string): void {
    const exists = this.savedSequences().some((sequence) => sequence.name === name);
    if (!exists) {
      this.menuNotice.set('Sequence not found.');
      return;
    }

    this.savedSequences.update((sequences) => sequences.filter((sequence) => sequence.name !== name));

    if (this.activeSequenceName() === name) {
      this.activeSequenceName.set(null);
    }

    if (this.editingSequenceOriginalName() === name) {
      this.editingSequenceOriginalName.set(null);
      this.saveSequenceName.set('');
    }

    this.menuNotice.set(`Deleted "${name}".`);
  }

  protected exportSavedSequences(): void {
    const sequences = this.savedSequences();
    if (sequences.length === 0) {
      this.menuNotice.set('There are no saved sequences to export.');
      return;
    }

    this.sequenceIoService.exportSavedSequences(sequences);
    this.menuNotice.set(`Exported ${sequences.length} sequence${sequences.length === 1 ? '' : 's'}.`);
  }

  protected importSavedSequences(fileList: FileList | null, input: HTMLInputElement): void {
    const file = fileList?.item(0);
    if (!file) {
      return;
    }

    this.sequenceIoService.readTextFile(file, {
      onLoad: (rawJson) => {
        try {
          const importedSequences = this.metronomeDataService.parseImportedSequences(
            rawJson,
            this.minBpm,
            this.maxBpm,
          );
          if (importedSequences.length === 0) {
            this.menuNotice.set('The JSON file does not contain any valid saved sequences.');
            return;
          }

          let addedCount = 0;
          let updatedCount = 0;
          this.savedSequences.update((sequences) => {
            const nextSequences = [...sequences];

            for (const importedSequence of importedSequences) {
              const existingIndex = nextSequences.findIndex(
                (sequence) => sequence.name.toLowerCase() === importedSequence.name.toLowerCase(),
              );

              if (existingIndex >= 0) {
                nextSequences[existingIndex] = importedSequence;
                updatedCount += 1;
              } else {
                nextSequences.push(importedSequence);
                addedCount += 1;
              }
            }

            return nextSequences;
          });

          this.menuNotice.set(
            `Imported ${addedCount + updatedCount} sequence${addedCount + updatedCount === 1 ? '' : 's'} (${addedCount} new, ${updatedCount} updated).`,
          );
        } catch {
          this.menuNotice.set('Invalid JSON file.');
        } finally {
          input.value = '';
        }
      },
      onError: () => {
        input.value = '';
        this.menuNotice.set('Could not read the selected JSON file.');
      },
    });
  }

  protected addSlot(): void {
    const slot: TimelineSlot = {
      id: this.nextTimelineId++,
      numerator: 4,
      denominator: 4,
      repeatCount: 1,
    };

    this.activeSequenceName.set(null);
    this.editingSequenceOriginalName.set(null);
    this.timeline.update((slots) => [...slots, slot]);
  }

  protected removeSlot(slotId: number): void {
    const nextSlots = this.timeline().filter((slot) => slot.id !== slotId);
    if (nextSlots.length === 0) {
      return;
    }

    this.activeSequenceName.set(null);
    this.editingSequenceOriginalName.set(null);
    this.timeline.set(nextSlots);
  }

  protected moveSlot(slotId: number, direction: -1 | 1): void {
    const slots = [...this.timeline()];
    const index = slots.findIndex((slot) => slot.id === slotId);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= slots.length) {
      return;
    }

    const [moved] = slots.splice(index, 1);
    slots.splice(nextIndex, 0, moved);
    this.activeSequenceName.set(null);
    this.editingSequenceOriginalName.set(null);
    this.timeline.set(slots);
  }

  protected updateSlotNumerator(slotId: number, rawValue: string): void {
    const parsed = Number.parseInt(rawValue, 10);
    if (Number.isNaN(parsed)) {
      return;
    }

    this.activeSequenceName.set(null);
    this.editingSequenceOriginalName.set(null);
    this.timeline.update((slots) =>
      slots.map((slot) =>
        slot.id === slotId ? { ...slot, numerator: this.clamp(parsed, 1, 16) } : slot,
      ),
    );
  }

  protected updateSlotDenominator(slotId: number, rawValue: string): void {
    const parsed = Number.parseInt(rawValue, 10);
    if (!VALID_DENOMINATORS.includes(parsed)) {
      return;
    }

    this.activeSequenceName.set(null);
    this.editingSequenceOriginalName.set(null);
    this.timeline.update((slots) =>
      slots.map((slot) => (slot.id === slotId ? { ...slot, denominator: parsed } : slot)),
    );
  }

  protected updateSlotRepeatCount(slotId: number, rawValue: string): void {
    const parsed = Number.parseInt(rawValue, 10);
    if (Number.isNaN(parsed)) {
      return;
    }

    this.activeSequenceName.set(null);
    this.editingSequenceOriginalName.set(null);
    this.timeline.update((slots) =>
      slots.map((slot) =>
        slot.id === slotId ? { ...slot, repeatCount: this.clamp(parsed, 1, 16) } : slot,
      ),
    );
  }

  protected togglePlayback(): void {
    if (this.isPlaying()) {
      this.stopPlayback();
      return;
    }

    void this.startPlayback();
  }

  protected onWindowKeydown(event: KeyboardEvent): void {
    if (event.code === 'Escape' && this.isMenuOpen()) {
      this.closeMenu();
      return;
    }

    if (event.code !== 'Space') {
      return;
    }

    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest('input, select, textarea, button, [contenteditable="true"]')
    ) {
      return;
    }

    if (event.repeat) {
      return;
    }

    event.preventDefault();
    this.togglePlayback();
  }

  protected onDocumentVisibilityChange(): void {
    if (typeof document === 'undefined') {
      return;
    }

    void this.keepAwakeService.handleVisibilityChange(document.visibilityState, () => this.isPlaying());
  }

  private async startPlayback(): Promise<void> {
    if (this.timeline().length === 0 || this.isStarting()) {
      return;
    }

    this.isStarting.set(true);
    this.playbackError.set(null);

    try {
      await this.keepAwakeService.enable(() => this.isPlaying());
      await this.metronomeAudioService.ensureAudioEngine((message) => {
        this.handleWorkletMessage(message);
      });

      if (!this.metronomeAudioService.hasAudioContext()) {
        this.playbackError.set('Audio is unavailable in this browser.');
        return;
      }

      this.isPlaying.set(true);
      this.isPreCountActive.set(this.preCountNumerator() > 0);
      this.activeBeat.set(0);
      this.activeBarIndex.set(-1);
      this.resetElapsedCounter();
      await this.keepAwakeService.enable(() => this.isPlaying());

      this.metronomeAudioService.start(
        () => this.buildWorkletConfig(),
        {
          isPlaying: () => this.isPlaying(),
          onBeat: ({ beatNumber, barIndex, isPreCount }) => {
            this.activeBeat.set(beatNumber);
            this.activeBarIndex.set(barIndex);
            this.isPreCountActive.set(isPreCount);

            if (!isPreCount && barIndex === 0 && this.elapsedStartTimeMs === null) {
              this.startElapsedCounter();
            }
          },
          onStopped: () => {
            this.resetPlaybackState();
          },
        },
        (message) => {
          this.handleWorkletMessage(message);
        },
      );
    } catch {
      this.playbackError.set('Could not start audio. Check browser permissions and try again.');
      this.resetPlaybackState(false);
    } finally {
      this.isStarting.set(false);
    }
  }

  private stopPlayback(): void {
    this.metronomeAudioService.stop();
    this.resetPlaybackState();
  }

  private handleWorkletMessage(message: WorkletMessage): void {
    if (message.type === 'beat') {
      this.activeBeat.set(message.beatNumber);
      this.activeBarIndex.set(message.barIndex);
      this.isPreCountActive.set(message.isPreCount);

      if (!message.isPreCount && message.barIndex === 0 && this.elapsedStartTimeMs === null) {
        this.startElapsedCounter();
      }

      return;
    }

    this.resetPlaybackState();
  }

  private resetPlaybackState(clearError = true): void {
    this.stopElapsedCounter();
    void this.keepAwakeService.disable();
    this.isPlaying.set(false);
    this.isStarting.set(false);
    this.isPreCountActive.set(false);
    this.activeBarIndex.set(-1);
    this.activeBeat.set(0);
    this.elapsedSeconds.set(0);
    if (clearError) {
      this.playbackError.set(null);
    }
  }

  private buildWorkletConfig(): WorkletConfig {
    return {
      bpm: this.bpm(),
      loopEnabled: this.loopEnabled(),
      preCount: {
        numerator: this.preCountNumerator(),
        denominator: this.preCountDenominator(),
      },
      soundProfile: this.soundProfile(),
      timeline: this.timeline().map((slot) => ({
        numerator: slot.numerator,
        denominator: slot.denominator,
        repeatCount: slot.repeatCount,
      })),
    };
  }

  private loadState(): void {
    try {
      const parsed = this.metronomeStorageService.loadState();
      if (!parsed) {
        return;
      }

      this.bpm.set(this.clamp(parsed.bpm ?? 120, this.minBpm, this.maxBpm));
      this.loopEnabled.set(parsed.loopEnabled ?? true);
      this.soundProfile.set(this.normalizeSoundProfile(parsed.soundProfile));
      this.savedSequences.set(
        this.metronomeDataService.normalizeSavedSequences(parsed.savedSequences, this.minBpm, this.maxBpm),
      );

      const preNum = this.clamp(parsed.preCount?.numerator ?? 4, 0, 16);
      const preDen = this.normalizeDenominator(parsed.preCount?.denominator ?? 4);
      this.preCountNumerator.set(preNum);
      this.preCountDenominator.set(preDen);

      const restoredTimeline = (parsed.timeline ?? []).map((slot, index) => ({
        id: index + 1,
        numerator: this.clamp(Number(slot.numerator ?? 4), 1, 16),
        denominator: this.normalizeDenominator(slot.denominator),
        repeatCount: this.clamp(Number(slot.repeatCount ?? 1), 1, 16),
      }));

      if (restoredTimeline.length > 0) {
        this.timeline.set(restoredTimeline);
        this.nextTimelineId = restoredTimeline.length + 1;
      }

      this.theme.set(parsed.theme === 'light' ? 'light' : 'dark');
    } catch {
      this.resetToDefaults();
    }
  }

  private saveState(): void {
    const payload: PersistedState = {
      bpm: this.bpm(),
      loopEnabled: this.loopEnabled(),
      preCount: {
        numerator: this.preCountNumerator(),
        denominator: this.preCountDenominator(),
      },
      soundProfile: this.soundProfile(),
      savedSequences: this.savedSequences(),
      timeline: this.timeline().map((slot) => ({
        numerator: slot.numerator,
        denominator: slot.denominator,
        repeatCount: slot.repeatCount,
      })),
      theme: this.theme(),
    };

    this.metronomeStorageService.saveState(payload);
  }

  private syncThemeToDocument(): void {
    if (typeof document === 'undefined') {
      return;
    }

    const root = document.documentElement;
    this.clearThemeTransitionTimer();
    root.classList.add('theme-transitioning');
    root.setAttribute('data-theme', this.theme());

    this.themeTransitionTimerId = window.setTimeout(() => {
      root.classList.remove('theme-transitioning');
      this.themeTransitionTimerId = null;
    }, 520);
  }

  private clearThemeTransitionTimer(): void {
    if (this.themeTransitionTimerId !== null) {
      window.clearTimeout(this.themeTransitionTimerId);
      this.themeTransitionTimerId = null;
    }

    if (typeof document !== 'undefined') {
      document.documentElement.classList.remove('theme-transitioning');
    }
  }

  private resetToDefaults(): void {
    this.bpm.set(120);
    this.loopEnabled.set(true);
    this.soundProfile.set('classic');
    this.savedSequences.set([]);
    this.activeSequenceName.set(null);
    this.editingSequenceOriginalName.set(null);
    this.saveSequenceName.set('');
    this.menuNotice.set(null);
    this.isMenuOpen.set(false);
    this.preCountNumerator.set(4);
    this.preCountDenominator.set(4);
    this.timeline.set([{ id: 1, numerator: 4, denominator: 4, repeatCount: 1 }]);
    this.nextTimelineId = 2;
    this.theme.set('dark');
  }

  private normalizeDenominator(value: unknown): number {
    const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10);
    return VALID_DENOMINATORS.includes(parsed) ? parsed : 4;
  }

  private normalizeSoundProfile(value: unknown): SoundProfile {
    return SOUND_PROFILES.includes(value as SoundProfile) ? (value as SoundProfile) : 'classic';
  }

  private applySavedTimeline(timeline: TimelinePersistedSlot[]): void {
    const normalizedTimeline = this.metronomeDataService.serializeTimeline(timeline).map((slot, index) => ({
      id: index + 1,
      numerator: slot.numerator,
      denominator: slot.denominator,
      repeatCount: slot.repeatCount ?? 1,
    }));

    if (normalizedTimeline.length === 0) {
      return;
    }

    this.timeline.set(normalizedTimeline);
    this.nextTimelineId = normalizedTimeline.length + 1;
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }

  private startElapsedCounter(): void {
    this.elapsedStartTimeMs = Date.now();
    this.elapsedSeconds.set(0);

    if (this.elapsedTimerId !== null) {
      window.clearInterval(this.elapsedTimerId);
    }

    this.elapsedTimerId = window.setInterval(() => {
      if (this.elapsedStartTimeMs === null) {
        return;
      }

      const nextSeconds = Math.floor((Date.now() - this.elapsedStartTimeMs) / 1000);
      this.elapsedSeconds.set(nextSeconds);
    }, 250);
  }

  private stopElapsedCounter(): void {
    if (this.elapsedTimerId !== null) {
      window.clearInterval(this.elapsedTimerId);
      this.elapsedTimerId = null;
    }

    this.elapsedStartTimeMs = null;
  }

  private resetElapsedCounter(): void {
    this.stopElapsedCounter();
    this.elapsedSeconds.set(0);
  }

  private formatElapsedTime(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60)
      .toString()
      .padStart(2, '0');
    const seconds = Math.floor(totalSeconds % 60)
      .toString()
      .padStart(2, '0');

    return `${minutes}:${seconds}`;
  }

  private scrollActiveSlotIntoView(activeIndex: number): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const isSmallScreen = window.matchMedia('(max-width: 1024px)').matches;
    if (!isSmallScreen) {
      return;
    }

    if (this.activeSlotScrollRafId !== null) {
      window.cancelAnimationFrame(this.activeSlotScrollRafId);
    }

    this.activeSlotScrollRafId = window.requestAnimationFrame(() => {
      const slotElement = document.querySelector<HTMLElement>(`.slot[data-slot-index="${activeIndex}"]`);
      if (slotElement) {
        slotElement.scrollIntoView({
          behavior: 'instant',
          block: 'nearest',
          inline: 'center',
        });
      }

      this.activeSlotScrollRafId = null;
    });
  }

}
