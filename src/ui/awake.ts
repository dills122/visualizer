interface Lock extends EventTarget { release(): Promise<void> }
interface Locker { request(type: 'screen'): Promise<Lock> }
type Page = EventTarget & { visibilityState: string };

/** Keeps the screen from sleeping during a song. Browsers drop the lock when the tab is hidden, so it is asked for again. */
export class Awake {
  private wanted = false;
  private asking = false;
  private lock: Lock | null = null;

  constructor(private readonly locker: Locker | undefined, private readonly page: Page) {
    page.addEventListener('visibilitychange', () => void this.settle());
  }

  set(on: boolean): void {
    if (on === this.wanted) return; // a refusal stands until the next play
    this.wanted = on;
    void this.settle();
  }

  private async settle(): Promise<void> {
    if (!this.wanted) {
      void this.lock?.release();
      this.lock = null;
      return;
    }
    if (!this.locker || this.lock || this.asking || this.page.visibilityState !== 'visible') return;
    this.asking = true;
    try {
      const lock = await this.locker.request('screen');
      this.lock = lock;
      lock.addEventListener('release', () => { if (this.lock === lock) this.lock = null; });
    } catch {
      // Low battery, or a page that may not: the screen sleeps as usual.
    }
    this.asking = false;
    if (!this.wanted) void this.settle();
  }
}
