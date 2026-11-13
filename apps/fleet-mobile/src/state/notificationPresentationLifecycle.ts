type BaselineSynchronizer = () => Promise<void>;

/** Session-local presentation barrier; never blocks domain updates or user actions. */
export class NotificationPresentationLifecycle {
  private active: boolean;
  private ready = false;
  private disposed = false;
  private epoch = 0;
  private activityEpoch = 0;
  private operation: Promise<boolean> | null = null;
  private silentOperations = 0;
  private readonly sources = new Map<string, BaselineSynchronizer>();
  private readonly waiters = new Set<(ready: boolean) => void>();
  private readonly eventReceipts = new Set<string>();

  constructor(active: boolean) {
    this.active = active;
  }

  get generation() { return this.epoch; }
  get canPresent() { return this.active && this.ready && this.silentOperations === 0 && !this.disposed; }

  rememberEvent(key: string) {
    if (this.disposed || this.eventReceipts.has(key)) return false;
    this.eventReceipts.add(key);
    if (this.eventReceipts.size > 512) {
      const oldest = this.eventReceipts.values().next().value;
      if (oldest) this.eventReceipts.delete(oldest);
    }
    return true;
  }

  waitUntilReady(): Promise<boolean> {
    if (this.canPresent) return Promise.resolve(true);
    if (!this.active || this.disposed) return Promise.resolve(false);
    return new Promise((resolve) => { this.waiters.add(resolve); });
  }

  private releaseWaiters(ready: boolean) {
    for (const resolve of this.waiters) resolve(ready);
    this.waiters.clear();
  }

  async runSilently<Result>(operation: () => Promise<Result>): Promise<Result> {
    this.silentOperations += 1;
    this.epoch += 1;
    try {
      return await operation();
    } finally {
      this.silentOperations -= 1;
      if (this.canPresent) this.releaseWaiters(true);
    }
  }

  register(source: string, synchronize: BaselineSynchronizer) {
    this.sources.set(source, synchronize);
    return () => {
      if (this.sources.get(source) === synchronize) this.sources.delete(source);
    };
  }

  suspend() {
    this.active = false;
    this.ready = false;
    this.epoch += 1;
    this.activityEpoch += 1;
    this.operation = null;
    this.releaseWaiters(false);
  }

  resume() {
    if (!this.active) {
      this.active = true;
      this.ready = false;
      this.epoch += 1;
    }
    return this.reconcile();
  }

  reconcile(): Promise<boolean> {
    if (this.disposed || !this.active) return Promise.resolve(false);
    if (this.ready) return Promise.resolve(true);
    if (this.operation) return this.operation;
    const epoch = this.activityEpoch;
    const operation = Promise.allSettled([...this.sources.values()].map(async (synchronize) => synchronize()))
      .then((results) => {
        if (this.disposed || !this.active || epoch !== this.activityEpoch) return false;
        if (results.some((result) => result.status === 'rejected')) return false;
        this.ready = true;
        if (this.canPresent) this.releaseWaiters(true);
        return true;
      })
      .finally(() => {
        if (this.operation === operation) this.operation = null;
      });
    this.operation = operation;
    return operation;
  }

  dispose() {
    this.suspend();
    this.disposed = true;
    this.sources.clear();
    this.eventReceipts.clear();
  }
}
