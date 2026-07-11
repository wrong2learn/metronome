import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { KeepAwakeService } from './keep-awake.service';

const enableMock = vi.fn(async () => undefined);
const disableMock = vi.fn(() => undefined);

vi.mock('nosleep.js', () => ({
  default: class MockNoSleep {
    enable = enableMock;
    disable = disableMock;
  },
}));

describe('KeepAwakeService', () => {
  let service: KeepAwakeService;
  let wakeLockRequestMock: ReturnType<typeof vi.fn>;
  let releaseMock: ReturnType<typeof vi.fn>;
  let originalWakeLock: unknown;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(KeepAwakeService);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });

    releaseMock = vi.fn(async () => undefined);
    wakeLockRequestMock = vi.fn(async () => ({
      release: releaseMock,
      addEventListener: vi.fn(),
    }));

    originalWakeLock = (navigator as Navigator & { wakeLock?: unknown }).wakeLock;
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request: wakeLockRequestMock },
    });

    enableMock.mockClear();
    disableMock.mockClear();
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: originalWakeLock,
    });
  });

  it('acquires screen wake lock while playing', async () => {
    await service.enable(() => true);

    expect(wakeLockRequestMock).toHaveBeenCalledWith('screen');
    expect(enableMock).not.toHaveBeenCalled();
  });

  it('falls back to NoSleep when wake lock API is unavailable', async () => {
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: undefined,
    });

    await service.enable(() => true);

    expect(enableMock).toHaveBeenCalledTimes(1);
  });

  it('releases wake lock when document becomes hidden', async () => {
    await service.enable(() => true);
    await service.handleVisibilityChange('hidden', () => true);

    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it('disables NoSleep and wake lock on disable', async () => {
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: undefined,
    });

    await service.enable(() => true);
    await service.disable();

    expect(disableMock).toHaveBeenCalledTimes(1);
  });
});
