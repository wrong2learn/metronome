import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TimelineSlot } from '../../models/metronome.models';

@Component({
  selector: 'app-timeline-editor',
  templateUrl: './timeline-editor.html',
  styleUrl: './timeline-editor.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TimelineEditorComponent {
  readonly timeline = input.required<TimelineSlot[]>();
  readonly validDenominators = input.required<readonly number[]>();
  readonly isPreCountActive = input.required<boolean>();
  readonly activeBarIndex = input.required<number>();
  readonly isPlaying = input.required<boolean>();

  readonly updateSlotRepeatCount = output<{ slotId: number; value: string }>();
  readonly updateSlotNumerator = output<{ slotId: number; value: string }>();
  readonly updateSlotDenominator = output<{ slotId: number; value: string }>();
  readonly moveSlot = output<{ slotId: number; direction: -1 | 1 }>();
  readonly removeSlot = output<number>();
  readonly addSlot = output<void>();
}
