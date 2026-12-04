/** Coordinates initial presentation and resume reads without reusing a pre-resync response. */
export class DriverBootstrapCoordinator<Snapshot> {
  private readonly waitMs: number;
  private generation: number | null = null;
  private initialRead: Promise<Snapshot> | null = null;
  private resyncRead: Promise<Snapshot> | null = null;
  private waiting: {
    promise: Promise<Snapshot>;
    resolve: (snapshot: Snapshot | PromiseLike<Snapshot>) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  constructor(waitMs = 1_500) {
    this.waitMs = waitMs;
  }

  clear() {
    if (this.waiting) {
      clearTimeout(this.waiting.timer);
      this.waiting.reject(new Error('Driver baseline interrupted.'));
    }
    this.waiting = null;
    this.initialRead = null;
    this.resyncRead = null;
    this.generation = null;
  }

  private select(generation: number) {
    if (this.generation === generation) return;
    this.clear();
    this.generation = generation;
  }

  initial(generation: number, read: () => Promise<Snapshot>): Promise<Snapshot> {
    this.select(generation);
    if (this.resyncRead) return this.resyncRead;
    if (!this.initialRead) {
      const request = read().catch(error => {
        if (this.initialRead === request) this.initialRead = null;
        throw error;
      });
      this.initialRead = request;
    }
    return this.initialRead;
  }

  baseline(generation: number, waitForResync: boolean, read: () => Promise<Snapshot>): Promise<Snapshot> {
    this.select(generation);
    if (this.resyncRead) return this.resyncRead;
    if (!waitForResync) return this.initial(generation, read);
    if (!this.waiting) {
      let resolve!: (snapshot: Snapshot | PromiseLike<Snapshot>) => void;
      let reject!: (error: Error) => void;
      const promise = new Promise<Snapshot>((yes, no) => { resolve = yes; reject = no; });
      const timer = setTimeout(() => {
        this.waiting = null;
        resolve(this.initial(generation, read));
      }, this.waitMs);
      this.waiting = { promise, resolve, reject, timer };
    }
    return this.waiting.promise;
  }

  resync(generation: number, read: () => Promise<Snapshot>): Promise<Snapshot> {
    this.select(generation);
    // Every reconnect needs a fresh read, including one in the same foreground.
    this.initialRead = null;
    const request = read().catch(error => {
      if (this.resyncRead === request) this.resyncRead = null;
      throw error;
    });
    this.resyncRead = request;
    if (this.waiting) {
      clearTimeout(this.waiting.timer);
      this.waiting.resolve(request);
      this.waiting = null;
    }
    return request;
  }
}
