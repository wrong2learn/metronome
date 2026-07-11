const VALID_DENOMINATORS = [2, 4, 8, 16];
const DEFAULT_TIMELINE = [{ numerator: 4, denominator: 4, repeatCount: 1 }];
const SOUND_PROFILES = ['classic', 'wood', 'digital', 'soft', 'bell', 'clicky'];

class MetronomeProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.bpm = 120;
    this.loopEnabled = true;
    this.preCount = { numerator: 4, denominator: 4 };
    this.soundProfile = 'classic';
    this.timeline = DEFAULT_TIMELINE;
    this.isPlaying = false;
    this.phase = 'idle';
    this.currentSlotIndex = 0;
    this.currentSlotRepeat = 0;
    this.currentBeatIndex = 0;
    this.currentPreCountBeat = 0;
    this.framesUntilNextBeat = 0;
    this.clickFramesRemaining = 0;
    this.clickFrameIndex = 0;
    this.clickAccent = false;

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  handleMessage(data) {
    if (!data || !data.type) {
      return;
    }

    if (data.type === 'config') {
      this.applyConfig(data.config);
      return;
    }

    if (data.type === 'start') {
      this.applyConfig(data.config);
      this.start();
      return;
    }

    if (data.type === 'stop') {
      this.stopImmediately();
    }
  }

  applyConfig(config) {
    const nextTimeline = Array.isArray(config?.timeline)
      ? config.timeline
          .map((slot) => ({
            numerator: this.clamp(slot?.numerator ?? 4, 1, 16),
            denominator: this.normalizeDenominator(slot?.denominator ?? 4),
            repeatCount: this.clamp(slot?.repeatCount ?? 1, 1, 16),
          }))
          .filter((slot) => slot.numerator > 0)
      : [];

    this.timeline = nextTimeline.length > 0 ? nextTimeline : DEFAULT_TIMELINE;
    this.bpm = this.clamp(config?.bpm ?? 120, 30, 320);
    this.loopEnabled = Boolean(config?.loopEnabled ?? true);
    this.soundProfile = this.normalizeSoundProfile(config?.soundProfile);
    this.preCount = {
      numerator: this.clamp(config?.preCount?.numerator ?? 4, 0, 16),
      denominator: this.normalizeDenominator(config?.preCount?.denominator ?? 4),
    };

    if (this.currentSlotIndex >= this.timeline.length) {
      this.currentSlotIndex = 0;
      this.currentSlotRepeat = 0;
      this.currentBeatIndex = 0;
    }

    const slot = this.timeline[this.currentSlotIndex] ?? this.timeline[0];
    if (this.currentBeatIndex >= slot.numerator) {
      this.currentBeatIndex = 0;
    }

    if (this.currentSlotRepeat >= slot.repeatCount) {
      this.currentSlotRepeat = 0;
    }

    if (this.currentPreCountBeat >= this.preCount.numerator) {
      this.currentPreCountBeat = 0;
    }
  }

  start() {
    this.isPlaying = true;
    this.phase = this.preCount.numerator > 0 ? 'precount' : 'timeline';
    this.currentSlotIndex = 0;
    this.currentSlotRepeat = 0;
    this.currentBeatIndex = 0;
    this.currentPreCountBeat = 0;
    this.framesUntilNextBeat = 0;
  }

  stopImmediately() {
    this.isPlaying = false;
    this.phase = 'idle';
    this.framesUntilNextBeat = 0;
    this.clickFramesRemaining = 0;
    this.clickFrameIndex = 0;
    this.port.postMessage({ type: 'stopped' });
  }

  stopAfterCurrentClick() {
    this.isPlaying = false;
    this.phase = 'idle';
    this.framesUntilNextBeat = 0;
    this.port.postMessage({ type: 'stopped' });
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) {
      return true;
    }

    const frameLength = output[0].length;
    for (let sampleIndex = 0; sampleIndex < frameLength; sampleIndex += 1) {
      if (this.isPlaying && this.framesUntilNextBeat <= 0) {
        this.triggerBeat();
      }

      const sample = this.clickFramesRemaining > 0 ? this.nextClickSample() : 0;
      for (let channelIndex = 0; channelIndex < output.length; channelIndex += 1) {
        output[channelIndex][sampleIndex] = sample;
      }

      if (this.isPlaying) {
        this.framesUntilNextBeat -= 1;
      }
    }

    return true;
  }

  triggerBeat() {
    if (!this.isPlaying) {
      return;
    }

    if (this.phase === 'precount') {
      const beatNumber = this.currentPreCountBeat + 1;
      this.startClick(this.currentPreCountBeat === 0);
      this.port.postMessage({
        type: 'beat',
        beatNumber,
        barIndex: -1,
        isPreCount: true,
      });

      this.currentPreCountBeat += 1;
      this.framesUntilNextBeat = this.getBeatFrameCount(this.preCount.denominator);

      if (this.currentPreCountBeat >= this.preCount.numerator) {
        this.phase = 'timeline';
        this.currentPreCountBeat = 0;
        this.currentSlotIndex = 0;
        this.currentSlotRepeat = 0;
        this.currentBeatIndex = 0;
      }
      return;
    }

    const slot = this.timeline[this.currentSlotIndex] ?? this.timeline[0];
    const beatNumber = this.currentBeatIndex + 1;
    this.startClick(this.currentBeatIndex === 0);
    this.port.postMessage({
      type: 'beat',
      beatNumber,
      barIndex: this.currentSlotIndex,
      isPreCount: false,
    });

    this.currentBeatIndex += 1;
    this.framesUntilNextBeat = this.getBeatFrameCount(slot.denominator);

    if (this.currentBeatIndex >= slot.numerator) {
      this.currentBeatIndex = 0;
      this.currentSlotRepeat += 1;

      if (this.currentSlotRepeat >= slot.repeatCount) {
        this.currentSlotRepeat = 0;
        this.currentSlotIndex += 1;

        if (this.currentSlotIndex >= this.timeline.length) {
          if (this.loopEnabled) {
            this.currentSlotIndex = 0;
          } else {
            this.currentSlotIndex = 0;
            this.stopAfterCurrentClick();
          }
        }
      }
    }
  }

  startClick(accent) {
    this.clickAccent = accent;
    this.clickFrameIndex = 0;
    const voicing = this.getClickVoicing(accent);
    this.clickFramesRemaining = Math.max(1, Math.floor(sampleRate * voicing.durationSeconds));
  }

  nextClickSample() {
    const time = this.clickFrameIndex / sampleRate;
    const voicing = this.getClickVoicing(this.clickAccent);
    const attackFrames = Math.max(1, Math.floor(sampleRate * 0.0012));
    const attack = Math.min(1, this.clickFrameIndex / attackFrames);
    const decay = Math.exp(-time * voicing.decayRate);
    const body = Math.sin(2 * Math.PI * voicing.bodyFrequency * time);
    const harmonic = 0.28 * Math.sin(2 * Math.PI * voicing.harmonicFrequency * time);

    // Add a very short high-frequency transient for a sharper metronome attack.
    const transientEnvelope = Math.exp(-time * 220);
    const transient =
      voicing.transientLevel * transientEnvelope * Math.sin(2 * Math.PI * voicing.transientFrequency * time);
    const sample = voicing.amplitude * attack * decay * (body + harmonic) + transient;

    this.clickFrameIndex += 1;
    this.clickFramesRemaining -= 1;

    return sample;
  }

  getBeatFrameCount(denominator) {
    const normalizedDenominator = this.normalizeDenominator(denominator);
    const beatSeconds = (60 / this.bpm) * (4 / normalizedDenominator);
    return Math.max(1, Math.round(sampleRate * beatSeconds));
  }

  normalizeDenominator(value) {
    return VALID_DENOMINATORS.includes(value) ? value : 4;
  }

  normalizeSoundProfile(value) {
    return SOUND_PROFILES.includes(value) ? value : 'classic';
  }

  getClickVoicing(accent) {
    switch (this.soundProfile) {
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

  clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }
}

registerProcessor('metronome-processor', MetronomeProcessor);
