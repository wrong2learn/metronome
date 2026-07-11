import { Injectable } from '@angular/core';
import NoSleep from 'nosleep.js';

type WakeLockNavigator = Navigator & {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinel>;
  };
};

@Injectable({ providedIn: 'root' })
export class KeepAwakeService {
  private wakeLockSentinel: WakeLockSentinel | null = null;
  private noSleep: NoSleep | null = null;
  private noSleepEnabled = false;
  private isPlayingProvider: () => boolean = () => false;

  async enable(isPlayingProvider: () => boolean): Promise<void> {
    this.isPlayingProvider = isPlayingProvider;
    await this.acquireWakeLock();

    if (this.wakeLockSentinel) {
      this.disableNoSleepFallback();
      return;
    }

    await this.enableNoSleepFallback();
  }

  async handleVisibilityChange(
    visibilityState: DocumentVisibilityState,
    isPlayingProvider: () => boolean,
  ): Promise<void> {
    this.isPlayingProvider = isPlayingProvider;

    if (visibilityState === 'visible' && isPlayingProvider()) {
      await this.enable(isPlayingProvider);
      return;
    }

    this.disableNoSleepFallback();
    await this.releaseWakeLock();
  }

  async disable(): Promise<void> {
    this.disableNoSleepFallback();
    await this.releaseWakeLock();
  }

  async destroy(): Promise<void> {
    await this.disable();
  }

  private async acquireWakeLock(): Promise<void> {
    if (typeof navigator === 'undefined' || typeof document === 'undefined') {
      return;
    }

    if (document.visibilityState !== 'visible' || this.wakeLockSentinel) {
      return;
    }

    const wakeLockApi = (navigator as WakeLockNavigator).wakeLock;
    if (!wakeLockApi) {
      return;
    }

    try {
      const sentinel = await wakeLockApi.request('screen');
      if (!this.isPlayingProvider()) {
        await sentinel.release();
        return;
      }

      this.wakeLockSentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.wakeLockSentinel === sentinel) {
          this.wakeLockSentinel = null;
        }

        if (this.isPlayingProvider() && document.visibilityState === 'visible') {
          void this.acquireWakeLock();
        }
      });
    } catch {
      // Wake lock may be unavailable or denied; metronome playback can continue.
    }
  }

  private async enableNoSleepFallback(): Promise<void> {
    if (this.noSleepEnabled) {
      return;
    }

    if (!this.noSleep) {
      this.noSleep = new NoSleep();
    }

    try {
      await this.noSleep.enable();
      this.noSleepEnabled = true;
    } catch {
      // NoSleep fallback may fail without a direct user gesture on some browsers.
    }
  }

  private disableNoSleepFallback(): void {
    if (!this.noSleep || !this.noSleepEnabled) {
      return;
    }

    try {
      this.noSleep.disable();
    } catch {
      // Ignore disable errors if media element is already stopped.
    }

    this.noSleepEnabled = false;
  }

  private async releaseWakeLock(): Promise<void> {
    const sentinel = this.wakeLockSentinel;
    this.wakeLockSentinel = null;
    if (!sentinel) {
      return;
    }

    try {
      await sentinel.release();
    } catch {
      // Ignore release failures; browser may have already released it.
    }
  }
}
