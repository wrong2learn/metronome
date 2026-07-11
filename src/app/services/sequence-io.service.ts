import { Injectable } from '@angular/core';
import { SequenceExportPayload, SavedSequence } from '../models/metronome.models';

@Injectable({ providedIn: 'root' })
export class SequenceIoService {
  exportSavedSequences(sequences: SavedSequence[]): boolean {
    if (typeof document === 'undefined' || typeof URL === 'undefined') {
      return false;
    }

    const payload: SequenceExportPayload = {
      version: 1,
      sequences,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const downloadLink = document.createElement('a');
    downloadLink.href = url;
    downloadLink.download = 'metronome-saved-sequences.json';
    downloadLink.click();
    URL.revokeObjectURL(url);
    return true;
  }

  readTextFile(
    file: File,
    handlers: {
      onLoad: (content: string) => void;
      onError: () => void;
    },
  ): void {
    const reader = new FileReader();
    reader.onerror = () => {
      handlers.onError();
    };
    reader.onload = () => {
      handlers.onLoad(String(reader.result ?? ''));
    };
    reader.readAsText(file);
  }
}
