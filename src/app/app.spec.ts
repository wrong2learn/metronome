import { TestBed } from '@angular/core/testing';
import { MetronomePageComponent } from './components/metronome-page/metronome-page';

describe('MetronomePageComponent', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MetronomePageComponent],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(MetronomePageComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render title', async () => {
    const fixture = TestBed.createComponent(MetronomePageComponent);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Metronome Lab');
  });

  it('should restore denominators from persisted string values', async () => {
    localStorage.setItem(
      'metronome.settings.v1',
      JSON.stringify({
        bpm: 120,
        loopEnabled: true,
        preCount: { numerator: 4, denominator: '8' },
        timeline: [
          { numerator: 7, denominator: '8' },
          { numerator: 5, denominator: '16' },
        ],
        theme: 'dark',
      }),
    );

    const fixture = TestBed.createComponent(MetronomePageComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const denominatorSelects = Array.from(
      compiled.querySelectorAll('.slot-signature select'),
    ) as HTMLSelectElement[];

    expect(denominatorSelects.length).toBe(2);
    expect(denominatorSelects[0]?.value).toBe('8');
    expect(denominatorSelects[1]?.value).toBe('16');
  });

  it('should restore repeat counts and default missing repeat count to 1', async () => {
    localStorage.setItem(
      'metronome.settings.v1',
      JSON.stringify({
        bpm: 120,
        loopEnabled: true,
        preCount: { numerator: 4, denominator: 4 },
        timeline: [
          { numerator: 4, denominator: 4, repeatCount: '3' },
          { numerator: 3, denominator: 8 },
        ],
        theme: 'dark',
      }),
    );

    const fixture = TestBed.createComponent(MetronomePageComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const repeatInputs = Array.from(compiled.querySelectorAll('.slot-loop-input')) as HTMLInputElement[];

    expect(repeatInputs.length).toBe(2);
    expect(repeatInputs[0]?.value).toBe('3');
    expect(repeatInputs[1]?.value).toBe('1');
  });

  it('should restore the selected sound profile from persisted settings', async () => {
    localStorage.setItem(
      'metronome.settings.v1',
      JSON.stringify({
        bpm: 120,
        loopEnabled: true,
        soundProfile: 'wood',
        preCount: { numerator: 4, denominator: 4 },
        timeline: [{ numerator: 4, denominator: 4, repeatCount: 1 }],
        theme: 'dark',
      }),
    );

    const fixture = TestBed.createComponent(MetronomePageComponent);
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const soundSelect = compiled.querySelector('#sound-profile-select') as HTMLSelectElement | null;

    expect(soundSelect?.value).toBe('wood');
  });

  it('should show saved sequences in the hamburger menu and expose import/export actions', async () => {
    localStorage.setItem(
      'metronome.settings.v1',
      JSON.stringify({
        bpm: 120,
        loopEnabled: true,
        soundProfile: 'classic',
        preCount: { numerator: 4, denominator: 4 },
        timeline: [{ numerator: 4, denominator: 4, repeatCount: 1 }],
        savedSequences: [
          {
            name: 'Odd Cycle',
            bpm: 132,
            timeline: [
              { numerator: 4, denominator: 4, repeatCount: 1 },
              { numerator: 7, denominator: 8, repeatCount: 2 },
            ],
          },
        ],
        theme: 'dark',
      }),
    );

    const fixture = TestBed.createComponent(MetronomePageComponent);
    await fixture.whenStable();
    (fixture.componentInstance as any).toggleMenu();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const savedButtons = Array.from(compiled.querySelectorAll('.saved-sequence-btn')) as HTMLButtonElement[];
    const exportButton = Array.from(compiled.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Export JSON',
    );
    const importButton = Array.from(compiled.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Import JSON',
    );

    expect(savedButtons.length).toBe(1);
    expect(savedButtons[0]?.textContent).toContain('Odd Cycle');
    expect(savedButtons[0]?.textContent).toContain('132 BPM');
    expect(exportButton).toBeTruthy();
    expect(importButton).toBeTruthy();
  });

  it('should always show import and hide export when there are no saved sequences', async () => {
    const fixture = TestBed.createComponent(MetronomePageComponent);
    await fixture.whenStable();
    (fixture.componentInstance as any).toggleMenu();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const exportButton = Array.from(compiled.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Export JSON',
    );
    const importButton = Array.from(compiled.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Import JSON',
    );

    expect(exportButton).toBeUndefined();
    expect(importButton).toBeTruthy();
  });

  it('should import saved sequences from a json file', async () => {
    const fixture = TestBed.createComponent(MetronomePageComponent);
    await fixture.whenStable();

    const component = fixture.componentInstance as any;
    const input = document.createElement('input');
    const originalFileReader = window.FileReader;

    class MockFileReader {
      public result: string | ArrayBuffer | null = null;
      public onload: ((this: FileReader, ev: ProgressEvent<FileReader>) => unknown) | null = null;
      public onerror: ((this: FileReader, ev: ProgressEvent<FileReader>) => unknown) | null = null;

      readAsText(): void {
        this.result = JSON.stringify({
          version: 1,
          sequences: [
            {
              name: 'Imported Groove',
              bpm: 148,
              timeline: [
                { numerator: 4, denominator: 4, repeatCount: 1 },
                { numerator: 5, denominator: 8, repeatCount: 2 },
              ],
            },
          ],
        });
        const event = new ProgressEvent('load') as ProgressEvent<FileReader>;
        this.onload?.call(this as unknown as FileReader, event);
      }
    }

    Object.defineProperty(window, 'FileReader', {
      configurable: true,
      writable: true,
      value: MockFileReader,
    });

    try {
      const file = new File(['{}'], 'saved-sequences.json', { type: 'application/json' });
      const fileList = {
        item: (index: number) => (index === 0 ? file : null),
        0: file,
        length: 1,
      } as unknown as FileList;

      component.importSavedSequences(fileList, input);

      expect(component.savedSequences().length).toBe(1);
      expect(component.savedSequences()[0].name).toBe('Imported Groove');
      expect(component.savedSequences()[0].bpm).toBe(148);
      expect(component.savedSequences()[0].timeline[1].repeatCount).toBe(2);
    } finally {
      Object.defineProperty(window, 'FileReader', {
        configurable: true,
        writable: true,
        value: originalFileReader,
      });
    }
  });

  it('should load bpm from the selected saved sequence', async () => {
    localStorage.setItem(
      'metronome.settings.v1',
      JSON.stringify({
        bpm: 100,
        loopEnabled: true,
        preCount: { numerator: 4, denominator: 4 },
        timeline: [{ numerator: 4, denominator: 4, repeatCount: 1 }],
        savedSequences: [
          {
            name: 'Fast Loop',
            bpm: 176,
            timeline: [{ numerator: 7, denominator: 8, repeatCount: 2 }],
          },
        ],
        theme: 'dark',
      }),
    );

    const fixture = TestBed.createComponent(MetronomePageComponent);
    await fixture.whenStable();

    const component = fixture.componentInstance as any;
    component.loadSavedSequence('Fast Loop');

    expect(component.bpm()).toBe(176);
  });

  it('should edit and rename a saved sequence', async () => {
    localStorage.setItem(
      'metronome.settings.v1',
      JSON.stringify({
        bpm: 120,
        loopEnabled: true,
        preCount: { numerator: 4, denominator: 4 },
        timeline: [{ numerator: 4, denominator: 4, repeatCount: 1 }],
        savedSequences: [
          {
            name: 'Old Name',
            bpm: 120,
            timeline: [{ numerator: 4, denominator: 4, repeatCount: 1 }],
          },
        ],
        theme: 'dark',
      }),
    );

    const fixture = TestBed.createComponent(MetronomePageComponent);
    await fixture.whenStable();

    const component = fixture.componentInstance as any;
    component.editSavedSequence('Old Name');
    component.setBpm('150');
    component.updateSaveSequenceName('New Name');
    component.saveCurrentSequence();

    expect(component.savedSequences().length).toBe(1);
    expect(component.savedSequences()[0].name).toBe('New Name');
    expect(component.savedSequences()[0].bpm).toBe(150);
  });

  it('should delete a saved sequence', async () => {
    localStorage.setItem(
      'metronome.settings.v1',
      JSON.stringify({
        bpm: 120,
        loopEnabled: true,
        preCount: { numerator: 4, denominator: 4 },
        timeline: [{ numerator: 4, denominator: 4, repeatCount: 1 }],
        savedSequences: [
          {
            name: 'To Delete',
            bpm: 120,
            timeline: [{ numerator: 4, denominator: 4, repeatCount: 1 }],
          },
          {
            name: 'Keep Me',
            bpm: 96,
            timeline: [{ numerator: 3, denominator: 4, repeatCount: 1 }],
          },
        ],
        theme: 'dark',
      }),
    );

    const fixture = TestBed.createComponent(MetronomePageComponent);
    await fixture.whenStable();

    const component = fixture.componentInstance as any;
    component.deleteSavedSequence('To Delete');

    expect(component.savedSequences().length).toBe(1);
    expect(component.savedSequences()[0].name).toBe('Keep Me');
  });
});

