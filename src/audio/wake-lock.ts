export class ScreenWakeLock {
  private sentinel: WakeLockSentinel | null = null;
  private active = false;

  private handleVisibilityChange = (): void => {
    if (this.active && document.visibilityState === 'visible') {
      void this.acquire();
    }
  };

  public async acquire(): Promise<boolean> {
    this.active = true;
    if (!('wakeLock' in navigator) || !navigator.wakeLock) {
      return false;
    }
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      this.sentinel.addEventListener('release', () => {
        this.sentinel = null;
      });
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      return true;
    } catch {
      return false;
    }
  }

  public async release(): Promise<void> {
    this.active = false;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    if (this.sentinel) {
      try {
        await this.sentinel.release();
      } catch {
        // Ignore release errors when document is hidden
      }
      this.sentinel = null;
    }
  }
}
