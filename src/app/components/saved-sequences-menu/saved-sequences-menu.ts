import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { SavedSequence } from '../../models/metronome.models';

@Component({
  selector: 'app-saved-sequences-menu',
  templateUrl: './saved-sequences-menu.html',
  styleUrl: './saved-sequences-menu.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SavedSequencesMenuComponent {
  readonly isOpen = input.required<boolean>();
  readonly activeSequenceName = input.required<string | null>();
  readonly menuNotice = input.required<string | null>();
  readonly saveSequenceName = input.required<string>();
  readonly editingSequenceOriginalName = input.required<string | null>();
  readonly savedSequences = input.required<SavedSequence[]>();

  readonly closeMenu = output<void>();
  readonly saveSequenceNameInput = output<string>();
  readonly saveCurrentSequence = output<void>();
  readonly exportSavedSequences = output<void>();
  readonly importSavedSequences = output<{ files: FileList | null; input: HTMLInputElement }>();
  readonly loadSavedSequence = output<string>();
  readonly editSavedSequence = output<string>();
  readonly deleteSavedSequence = output<string>();

  protected onImportChange(fileList: FileList | null, input: HTMLInputElement): void {
    this.importSavedSequences.emit({ files: fileList, input });
  }
}
