import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { WorkletConfig } from '../models/metronome.models';
import { MetronomeAudioService } from './metronome-audio.service';

describe('MetronomeAudioService', () => {
  let service: MetronomeAudioService;

  const baseConfig: WorkletConfig = {
    bpm: 120,
    loopEnabled: true,
    preCount: { numerator: 4, denominator: 4 },
    soundProfile: 'classic',
    timeline: [{ numerator: 4, denominator: 4, repeatCount: 1 }],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(MetronomeAudioService);
  });

  it('reports context availability', () => {
    expect(service.hasAudioContext()).toBe(false);

    (service as unknown as { audioContext: unknown }).audioContext = { state: 'running' };
    expect(service.hasAudioContext()).toBe(true);
  });

  it('sends start to worklet node when worklet engine is active', () => {
    const postMessage = vi.fn();
    const port: {
      postMessage: ReturnType<typeof vi.fn>;
      onmessage: ((event: { data: unknown }) => void) | null;
    } = {
      postMessage,
      onmessage: null,
    };

    (service as unknown as { engineMode: 'worklet'; metronomeNode: unknown }).engineMode = 'worklet';
    (service as unknown as { metronomeNode: unknown }).metronomeNode = {
      port,
      disconnect: vi.fn(),
    };

    const onWorkletMessage = vi.fn();
    service.start(() => baseConfig, { isPlaying: () => true, onBeat: vi.fn(), onStopped: vi.fn() }, onWorkletMessage);

    expect(postMessage).toHaveBeenCalledWith({ type: 'start', config: baseConfig });

    port.onmessage?.({ data: { type: 'stopped' } });
    expect(onWorkletMessage).toHaveBeenCalledWith({ type: 'stopped' });
  });

  it('delegates to fallback engine when worklet node is unavailable', () => {
    const fallbackSpy = vi
      .spyOn(service as unknown as { startFallbackEngine: (...args: unknown[]) => void }, 'startFallbackEngine')
      .mockImplementation(() => undefined);

    (service as unknown as { engineMode: 'fallback'; metronomeNode: unknown }).engineMode = 'fallback';
    (service as unknown as { metronomeNode: unknown }).metronomeNode = null;

    const callbacks = { isPlaying: () => true, onBeat: vi.fn(), onStopped: vi.fn() };
    service.start(() => baseConfig, callbacks, vi.fn());

    expect(fallbackSpy).toHaveBeenCalledWith(expect.any(Function), callbacks);
  });

  it('sends stop command when worklet engine is active', () => {
    const postMessage = vi.fn();

    (service as unknown as { engineMode: 'worklet'; metronomeNode: unknown }).engineMode = 'worklet';
    (service as unknown as { metronomeNode: unknown }).metronomeNode = {
      port: { postMessage },
      disconnect: vi.fn(),
    };

    service.stop();

    expect(postMessage).toHaveBeenCalledWith({ type: 'stop' });
  });

  it('destroys worklet node and closes audio context', async () => {
    const postMessage = vi.fn();
    const disconnect = vi.fn();
    const close = vi.fn(async () => undefined);

    (service as unknown as { engineMode: 'worklet'; metronomeNode: unknown; audioContext: unknown }).engineMode =
      'worklet';
    (service as unknown as { metronomeNode: unknown }).metronomeNode = {
      port: { postMessage },
      disconnect,
    };
    (service as unknown as { audioContext: unknown }).audioContext = {
      close,
    };

    await service.destroy();

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect((service as unknown as { metronomeNode: unknown }).metronomeNode).toBeNull();
    expect((service as unknown as { audioContext: unknown }).audioContext).toBeNull();
  });
});
