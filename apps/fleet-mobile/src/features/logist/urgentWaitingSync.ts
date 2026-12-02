type SyncOptions<T> = {
  foreground: boolean;
  connected: boolean;
  read: (fresh: boolean) => Promise<T>;
  receive: (value: T) => void;
};

/** Synchronization owned by one focused waiting screen. Store events are handled separately. */
export class UrgentWaitingSync<T> {
  private disposed = false;
  private foreground: boolean;
  private connected: boolean;
  private reading = false;
  private reconcileAgain = false;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  private readonly options: SyncOptions<T>;

  constructor(options: SyncOptions<T>) {
    this.options = options;
    this.foreground = options.foreground;
    this.connected = options.connected;
  }

  get active() { return !this.disposed && this.foreground; }

  start() { void this.refresh(); }

  update(foreground: boolean, connected: boolean) {
    const resumed = foreground && !this.foreground;
    const recovered = connected && !this.connected;
    this.foreground = foreground;
    this.connected = connected;
    this.clearTimer();
    if (!this.active) return;
    if (resumed || recovered) {
      // A read begun before recovery cannot stand in for the fresh reconciliation.
      if (this.reading) this.reconcileAgain = true;
      else {
        this.reconcileAgain = false;
        void this.refresh(true);
      }
    } else this.schedule();
  }

  dispose() {
    this.disposed = true;
    this.clearTimer();
  }

  private clearTimer() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule() {
    if (!this.active || (this.connected && this.failures === 0) || this.reading || this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.refresh();
    }, Math.min(2_000 * 2 ** this.failures, 30_000));
  }

  private async refresh(fresh = false) {
    if (!this.active || this.reading) return;
    this.reading = true;
    try {
      const value = await this.options.read(fresh);
      this.failures = 0;
      if (this.active && !this.reconcileAgain) this.options.receive(value);
    } catch {
      // Keep cached waiting data during network failures, then retry with backoff.
      this.failures += 1;
    } finally {
      this.reading = false;
      if (this.active && this.reconcileAgain) {
        this.reconcileAgain = false;
        void this.refresh(true);
      } else this.schedule();
    }
  }
}
