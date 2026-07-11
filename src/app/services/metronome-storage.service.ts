import { Injectable } from '@angular/core';
import { PersistedState } from '../models/metronome.models';

const STORAGE_KEY = 'metronome.settings.v1';

@Injectable({ providedIn: 'root' })
export class MetronomeStorageService {
  loadState(): Partial<PersistedState> | null {
    if (typeof localStorage === 'undefined') {
      return null;
    }

    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }

    return JSON.parse(raw) as Partial<PersistedState>;
  }

  saveState(payload: PersistedState): void {
    if (typeof localStorage === 'undefined') {
      return;
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }
}
