import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { SoundProfile } from '../../models/metronome.models';

@Component({
  selector: 'app-metronome-controls',
  templateUrl: './metronome-controls.html',
  styleUrl: './metronome-controls.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MetronomeControlsComponent {
  readonly bpm = input.required<number>();
  readonly minBpm = input.required<number>();
  readonly maxBpm = input.required<number>();
  readonly soundProfiles = input.required<SoundProfile[]>();
  readonly currentSoundProfile = input.required<SoundProfile>();
  readonly isPlaying = input.required<boolean>();
  readonly isStarting = input.required<boolean>();
  readonly loopEnabled = input.required<boolean>();
  readonly preCountNumerator = input.required<number>();
  readonly preCountDenominator = input.required<number>();
  readonly validDenominators = input.required<readonly number[]>();
  readonly elapsedLabel = input.required<string>();
  readonly stateLabel = input.required<string>();
  readonly hasPlaybackError = input.required<boolean>();

  readonly bpmInput = output<string>();
  readonly adjustBpm = output<number>();
  readonly tapTempo = output<void>();
  readonly preCountNumeratorInput = output<string>();
  readonly preCountDenominatorChange = output<string>();
  readonly soundProfileChange = output<string>();
  readonly togglePlayback = output<void>();
  readonly toggleLoop = output<void>();
  readonly soundProfileLabel = input.required<(profile: SoundProfile) => string>();
}
