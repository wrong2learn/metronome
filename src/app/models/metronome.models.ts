export type Theme = 'light' | 'dark';
export type SoundProfile =
  | 'classic'
  | 'wood'
  | 'digital'
  | 'soft'
  | 'bell'
  | 'clicky'
  | 'analog'
  | 'clave'
  | 'snap';

export interface TimeSignature {
  numerator: number;
  denominator: number;
}

export interface TimelineSlot extends TimeSignature {
  id: number;
  repeatCount: number;
}

export interface TimelinePersistedSlot extends TimeSignature {
  repeatCount?: number;
}

export interface SavedSequence {
  name: string;
  bpm: number;
  timeline: TimelinePersistedSlot[];
}

export interface SequenceExportPayload {
  version: 1;
  sequences: SavedSequence[];
}

export interface PersistedState {
  bpm: number;
  loopEnabled: boolean;
  preCount: TimeSignature;
  soundProfile?: SoundProfile;
  savedSequences?: SavedSequence[];
  timeline: TimelinePersistedSlot[];
  theme: Theme;
}

export interface WorkletConfig {
  bpm: number;
  loopEnabled: boolean;
  preCount: TimeSignature;
  soundProfile: SoundProfile;
  timeline: Array<TimeSignature & { repeatCount: number }>;
}

export interface ClickVoicing {
  bodyFrequency: number;
  harmonicFrequency: number;
  transientFrequency: number;
  amplitude: number;
  durationSeconds: number;
  decayRate: number;
  transientLevel: number;
}

export interface WorkletBeatMessage {
  type: 'beat';
  beatNumber: number;
  barIndex: number;
  isPreCount: boolean;
}

export interface WorkletStoppedMessage {
  type: 'stopped';
}

export type WorkletMessage = WorkletBeatMessage | WorkletStoppedMessage;

export const VALID_DENOMINATORS: number[] = [2, 4, 8, 16];
export const SOUND_PROFILES: SoundProfile[] = [
  'classic',
  'wood',
  'digital',
  'soft',
  'bell',
  'clicky',
  'analog',
  'clave',
  'snap',
];
