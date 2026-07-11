import { Injectable } from '@angular/core';
import {
  ClickVoicing,
  SoundProfile,
  WorkletConfig,
  WorkletMessage,
} from '../models/metronome.models';

type EngineMode = 'worklet' | 'fallback';

type FallbackCallbacks = {
  isPlaying: () => boolean;
  onBeat: (beat: { beatNumber: number; barIndex: number; isPreCount: boolean }) => void;
  onStopped: () => void;
};

const WORKLET_MODULE_PATH = 'metronome-worklet.js';

@Injectable({ providedIn: 'root' })
export class MetronomeAudioService {
  private audioContext: AudioContext | null = null;
  private metronomeNode: AudioWorkletNode | null = null;
  private engineMode: EngineMode = 'worklet';
  private workletReadyPromise: Promise<void> | null = null;
  private accentBuffer: AudioBuffer | null = null;
  private normalBuffer: AudioBuffer | null = null;

  private schedulerTimerId: number | null = null;
  private fallbackNextNoteTime = 0;
  private fallbackSlotCursor = 0;
  private fallbackSlotRepeatCursor = 0;
  private fallbackBeatCursor = 0;
  private fallbackPreCountCursor = 0;
  private fallbackInPreCount = false;
  private fallbackStopQueued = false;

  private fallbackConfigProvider: (() => WorkletConfig) | null = null;
  private fallbackCallbacks: FallbackCallbacks | null = null;

  hasAudioContext(): boolean {
    return this.audioContext !== null;
  }

  async ensureAudioEngine(onWorkletMessage: (message: WorkletMessage) => void): Promise<void> {
    if (this.audioContext && (this.metronomeNode || this.engineMode === 'fallback')) {
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }
      return;
    }

    if (!this.workletReadyPromise) {
      this.workletReadyPromise = this.initializeAudioEngine(onWorkletMessage).catch(() => {
        this.engineMode = 'fallback';
        return this.initializeFallbackEngine();
      });
    }

    await this.workletReadyPromise;

    if (this.audioContext?.state === 'suspended') {
      await this.audioContext.resume();
    }
  }

  applyConfig(config: WorkletConfig): void {
    if (this.metronomeNode) {
      this.metronomeNode.port.postMessage({ type: 'config', config });
      return;
    }

    if (this.audioContext && this.engineMode === 'fallback') {
      this.accentBuffer = this.buildClickBuffer(this.audioContext, true, config.soundProfile);
      this.normalBuffer = this.buildClickBuffer(this.audioContext, false, config.soundProfile);
    }
  }

  start(
    configProvider: () => WorkletConfig,
    callbacks: FallbackCallbacks,
    onWorkletMessage: (message: WorkletMessage) => void,
  ): void {
    this.fallbackCallbacks = callbacks;
    const initialConfig = configProvider();

    if (this.engineMode === 'worklet' && this.metronomeNode) {
      this.metronomeNode.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
        onWorkletMessage(event.data);
      };
      this.metronomeNode.port.postMessage({ type: 'start', config: initialConfig });
      return;
    }

    this.startFallbackEngine(configProvider, callbacks);
  }

  stop(): void {
    if (this.engineMode === 'worklet' && this.metronomeNode) {
      this.metronomeNode.port.postMessage({ type: 'stop' });
    }

    this.stopFallbackEngine();
  }

  async destroy(): Promise<void> {
    this.stop();

    if (this.metronomeNode) {
      this.metronomeNode.port.postMessage({ type: 'stop' });
      this.metronomeNode.disconnect();
      this.metronomeNode = null;
    }

    if (this.audioContext) {
      await this.audioContext.close();
      this.audioContext = null;
    }

    this.workletReadyPromise = null;
  }

  private async initializeAudioEngine(onWorkletMessage: (message: WorkletMessage) => void): Promise<void> {
    this.audioContext = new AudioContext({ latencyHint: 'interactive' });
    await this.audioContext.resume();

    const moduleUrl = new URL(WORKLET_MODULE_PATH, window.location.href).toString();
    await this.audioContext.audioWorklet.addModule(moduleUrl);

    this.metronomeNode = new AudioWorkletNode(this.audioContext, 'metronome-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });

    this.metronomeNode.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
      onWorkletMessage(event.data);
    };

    this.metronomeNode.connect(this.audioContext.destination);
    this.engineMode = 'worklet';
  }

  private async initializeFallbackEngine(): Promise<void> {
    if (!this.audioContext) {
      this.audioContext = new AudioContext({ latencyHint: 'interactive' });
    }

    await this.audioContext.resume();
    this.accentBuffer = this.buildClickBuffer(this.audioContext, true, 'classic');
    this.normalBuffer = this.buildClickBuffer(this.audioContext, false, 'classic');
    this.metronomeNode = null;
  }

  private startFallbackEngine(configProvider: () => WorkletConfig, callbacks: FallbackCallbacks): void {
    if (!this.audioContext) {
      return;
    }

    this.stopFallbackEngine();
    this.fallbackConfigProvider = configProvider;
    this.fallbackCallbacks = callbacks;
    this.fallbackSlotCursor = 0;
    this.fallbackSlotRepeatCursor = 0;
    this.fallbackBeatCursor = 0;
    this.fallbackPreCountCursor = 0;
    this.fallbackInPreCount = configProvider().preCount.numerator > 0;
    this.fallbackStopQueued = false;
    this.fallbackNextNoteTime = this.audioContext.currentTime + 0.05;

    this.schedulerTimerId = window.setInterval(() => {
      this.fallbackSchedulerTick();
    }, 15);
  }

  private stopFallbackEngine(): void {
    if (this.schedulerTimerId !== null) {
      window.clearInterval(this.schedulerTimerId);
      this.schedulerTimerId = null;
    }

    this.fallbackConfigProvider = null;
  }

  private fallbackSchedulerTick(): void {
    if (!this.audioContext || !this.fallbackConfigProvider || !this.fallbackCallbacks?.isPlaying()) {
      return;
    }

    const config = this.fallbackConfigProvider();
    const callbacks = this.fallbackCallbacks;
    const scheduleAheadSeconds = 0.18;
    while (this.fallbackNextNoteTime < this.audioContext.currentTime + scheduleAheadSeconds) {
      if (this.fallbackInPreCount) {
        const beatNumber = this.fallbackPreCountCursor + 1;
        const accent = this.fallbackPreCountCursor === 0;
        this.scheduleFallbackClick(this.fallbackNextNoteTime, accent);
        callbacks.onBeat({ beatNumber, barIndex: -1, isPreCount: true });

        this.fallbackPreCountCursor += 1;
        this.fallbackNextNoteTime += this.getBeatInterval(config.bpm, config.preCount.denominator);
        if (this.fallbackPreCountCursor >= config.preCount.numerator) {
          this.fallbackInPreCount = false;
          this.fallbackPreCountCursor = 0;
          this.fallbackSlotCursor = 0;
          this.fallbackSlotRepeatCursor = 0;
          this.fallbackBeatCursor = 0;
        }
        continue;
      }

      const slot = config.timeline[this.fallbackSlotCursor];
      if (!slot) {
        this.stopFallbackEngine();
        callbacks.onStopped();
        return;
      }

      const beatNumber = this.fallbackBeatCursor + 1;
      const accent = this.fallbackBeatCursor === 0;
      this.scheduleFallbackClick(this.fallbackNextNoteTime, accent);
      callbacks.onBeat({ beatNumber, barIndex: this.fallbackSlotCursor, isPreCount: false });

      this.fallbackBeatCursor += 1;
      this.fallbackNextNoteTime += this.getBeatInterval(config.bpm, slot.denominator);

      if (this.fallbackBeatCursor >= slot.numerator) {
        this.fallbackBeatCursor = 0;
        this.fallbackSlotRepeatCursor += 1;

        if (this.fallbackSlotRepeatCursor >= slot.repeatCount) {
          this.fallbackSlotRepeatCursor = 0;
          this.fallbackSlotCursor += 1;

          if (this.fallbackSlotCursor >= config.timeline.length) {
            if (config.loopEnabled) {
              this.fallbackSlotCursor = 0;
            } else {
              this.fallbackStopQueued = true;
            }
          }
        }
      }

      if (this.fallbackStopQueued) {
        this.stopFallbackEngine();
        callbacks.onStopped();
        return;
      }
    }
  }

  private scheduleFallbackClick(time: number, accent: boolean): void {
    if (!this.audioContext) {
      return;
    }

    const buffer = accent ? this.accentBuffer : this.normalBuffer;
    if (!buffer) {
      return;
    }

    const source = this.audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(this.audioContext.destination);
    source.start(time);
  }

  private buildClickBuffer(context: AudioContext, accent: boolean, profile: SoundProfile): AudioBuffer {
    const voicing = this.getClickVoicing(profile, accent);
    const durationSeconds = voicing.durationSeconds;
    const frameCount = Math.max(1, Math.floor(context.sampleRate * durationSeconds));
    const buffer = context.createBuffer(1, frameCount, context.sampleRate);
    const channelData = buffer.getChannelData(0);

    for (let index = 0; index < frameCount; index += 1) {
      const time = index / context.sampleRate;
      const attack = Math.min(1, index / Math.max(1, context.sampleRate * 0.0012));
      const decay = Math.exp(-time * voicing.decayRate);
      const body = Math.sin(2 * Math.PI * voicing.bodyFrequency * time);
      const harmonic = 0.28 * Math.sin(2 * Math.PI * voicing.harmonicFrequency * time);
      const transientEnvelope = Math.exp(-time * 220);
      const transient =
        voicing.transientLevel *
        transientEnvelope *
        Math.sin(2 * Math.PI * voicing.transientFrequency * time);
      channelData[index] = voicing.amplitude * attack * decay * (body + harmonic) + transient;
    }

    return buffer;
  }

  private getClickVoicing(profile: SoundProfile, accent: boolean): ClickVoicing {
    switch (profile) {
      case 'analog':
        return accent
          ? {
              bodyFrequency: 990,
              harmonicFrequency: 1620,
              transientFrequency: 2580,
              amplitude: 0.7,
              durationSeconds: 0.066,
              decayRate: 40,
              transientLevel: 0.1,
            }
          : {
              bodyFrequency: 690,
              harmonicFrequency: 1180,
              transientFrequency: 1820,
              amplitude: 0.26,
              durationSeconds: 0.058,
              decayRate: 54,
              transientLevel: 0.06,
            };
      case 'clave':
        return accent
          ? {
              bodyFrequency: 1680,
              harmonicFrequency: 2740,
              transientFrequency: 3820,
              amplitude: 0.76,
              durationSeconds: 0.042,
              decayRate: 72,
              transientLevel: 0.16,
            }
          : {
              bodyFrequency: 1240,
              harmonicFrequency: 2040,
              transientFrequency: 2940,
              amplitude: 0.3,
              durationSeconds: 0.033,
              decayRate: 94,
              transientLevel: 0.11,
            };
      case 'snap':
        return accent
          ? {
              bodyFrequency: 2760,
              harmonicFrequency: 5200,
              transientFrequency: 7600,
              amplitude: 0.8,
              durationSeconds: 0.022,
              decayRate: 176,
              transientLevel: 0.36,
            }
          : {
              bodyFrequency: 2080,
              harmonicFrequency: 3920,
              transientFrequency: 5860,
              amplitude: 0.31,
              durationSeconds: 0.018,
              decayRate: 202,
              transientLevel: 0.24,
            };
      case 'wood':
        return accent
          ? {
              bodyFrequency: 1420,
              harmonicFrequency: 2480,
              transientFrequency: 3180,
              amplitude: 0.72,
              durationSeconds: 0.052,
              decayRate: 56,
              transientLevel: 0.12,
            }
          : {
              bodyFrequency: 920,
              harmonicFrequency: 1560,
              transientFrequency: 2260,
              amplitude: 0.28,
              durationSeconds: 0.04,
              decayRate: 78,
              transientLevel: 0.08,
            };
      case 'soft':
        return accent
          ? {
              bodyFrequency: 1260,
              harmonicFrequency: 2120,
              transientFrequency: 3000,
              amplitude: 0.58,
              durationSeconds: 0.056,
              decayRate: 52,
              transientLevel: 0.08,
            }
          : {
              bodyFrequency: 780,
              harmonicFrequency: 1260,
              transientFrequency: 1960,
              amplitude: 0.2,
              durationSeconds: 0.046,
              decayRate: 68,
              transientLevel: 0.05,
            };
      case 'bell':
        return accent
          ? {
              bodyFrequency: 930,
              harmonicFrequency: 1860,
              transientFrequency: 2780,
              amplitude: 0.74,
              durationSeconds: 0.084,
              decayRate: 34,
              transientLevel: 0.1,
            }
          : {
              bodyFrequency: 720,
              harmonicFrequency: 1440,
              transientFrequency: 2240,
              amplitude: 0.28,
              durationSeconds: 0.064,
              decayRate: 46,
              transientLevel: 0.06,
            };
      case 'digital':
        return accent
          ? {
              bodyFrequency: 2140,
              harmonicFrequency: 4020,
              transientFrequency: 6200,
              amplitude: 0.82,
              durationSeconds: 0.034,
              decayRate: 104,
              transientLevel: 0.22,
            }
          : {
              bodyFrequency: 1640,
              harmonicFrequency: 3020,
              transientFrequency: 4700,
              amplitude: 0.32,
              durationSeconds: 0.026,
              decayRate: 132,
              transientLevel: 0.14,
            };
      case 'clicky':
        return accent
          ? {
              bodyFrequency: 2420,
              harmonicFrequency: 4660,
              transientFrequency: 7200,
              amplitude: 0.88,
              durationSeconds: 0.028,
              decayRate: 142,
              transientLevel: 0.3,
            }
          : {
              bodyFrequency: 1780,
              harmonicFrequency: 3440,
              transientFrequency: 5600,
              amplitude: 0.34,
              durationSeconds: 0.022,
              decayRate: 168,
              transientLevel: 0.2,
            };
      case 'classic':
      default:
        return accent
          ? {
              bodyFrequency: 1820,
              harmonicFrequency: 3360,
              transientFrequency: 5200,
              amplitude: 0.84,
              durationSeconds: 0.048,
              decayRate: 66,
              transientLevel: 0.18,
            }
          : {
              bodyFrequency: 1180,
              harmonicFrequency: 1840,
              transientFrequency: 2800,
              amplitude: 0.34,
              durationSeconds: 0.036,
              decayRate: 92,
              transientLevel: 0.18,
            };
    }
  }

  private getBeatInterval(bpm: number, denominator: number): number {
    const normalizedDenominator = [2, 4, 8, 16].includes(denominator) ? denominator : 4;
    return (60 / bpm) * (4 / normalizedDenominator);
  }
}
