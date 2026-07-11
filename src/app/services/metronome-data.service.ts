import { Injectable } from '@angular/core';
import {
  SavedSequence,
  SequenceExportPayload,
  TimelinePersistedSlot,
  TimeSignature,
  VALID_DENOMINATORS,
} from '../models/metronome.models';

@Injectable({ providedIn: 'root' })
export class MetronomeDataService {
  normalizeDenominator(value: unknown): number {
    const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10);
    return VALID_DENOMINATORS.includes(parsed) ? parsed : 4;
  }

  serializeTimeline(
    timeline: Array<TimeSignature & { repeatCount?: number }>,
  ): TimelinePersistedSlot[] {
    return timeline.map((slot) => ({
      numerator: this.clamp(Number(slot.numerator ?? 4), 1, 16),
      denominator: this.normalizeDenominator(slot.denominator),
      repeatCount: this.clamp(Number(slot.repeatCount ?? 1), 1, 16),
    }));
  }

  normalizeSavedSequences(value: unknown, minBpm: number, maxBpm: number): SavedSequence[] {
    if (!Array.isArray(value)) {
      return [];
    }

    return value
      .map((entry) => {
        const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
        const timeline = this.serializeTimeline(Array.isArray(entry?.timeline) ? entry.timeline : []);

        if (!name || timeline.length === 0) {
          return null;
        }

        return {
          name,
          bpm: this.clamp(Number(entry?.bpm ?? 120), minBpm, maxBpm),
          timeline,
        } satisfies SavedSequence;
      })
      .filter((entry): entry is SavedSequence => entry !== null);
  }

  parseImportedSequences(rawJson: string, minBpm: number, maxBpm: number): SavedSequence[] {
    const parsed = JSON.parse(rawJson) as unknown;

    if (Array.isArray(parsed)) {
      return this.normalizeSavedSequences(parsed, minBpm, maxBpm);
    }

    if (parsed && typeof parsed === 'object' && 'sequences' in parsed) {
      return this.normalizeSavedSequences((parsed as SequenceExportPayload).sequences, minBpm, maxBpm);
    }

    throw new Error('Unsupported import format');
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }
}
