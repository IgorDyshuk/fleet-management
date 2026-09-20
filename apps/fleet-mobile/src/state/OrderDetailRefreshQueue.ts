export const ORDER_DETAIL_REFRESH_MAX_CONCURRENCY = 2;
export const ORDER_DETAIL_REFRESH_MIN_START_INTERVAL_MS = 500;
export const ORDER_DETAIL_REFRESH_RETRY_DELAYS_MS = [2_000, 10_000, 30_000] as const;
export const ORDER_POLLING_MAX_BACKOFF_MS = 30_000;

type TimerHandle = ReturnType<typeof setTimeout>;

interface PendingOrderDetailRefresh {
  attempt: number;
  orderId: string;
  readyAt: number;
}

interface OrderDetailRefreshQueueOptions {
  clearTimer?: (timer: TimerHandle) => void;
  maxConcurrency?: number;
  minStartIntervalMs?: number;
  now?: () => number;
  retryDelaysMs?: readonly number[];
  setTimer?: (callback: () => void, delayMs: number) => TimerHandle;
}

export const getOrderPollingDelay = (
  baseIntervalMs: number,
  consecutiveFailures: number,
) => Math.min(
  ORDER_POLLING_MAX_BACKOFF_MS,
  baseIntervalMs * (2 ** Math.max(0, consecutiveFailures)),
);

/**
 * Compatibility fallback for an older compact order list. It never scans
 * orders by itself: callers enqueue only rows whose list projection changed.
 * Starts are globally paced, duplicate ids are coalesced and failed reads use
 * bounded exponential backoff.
 */
export class OrderDetailRefreshQueue {
  private activeCount = 0;

  private disposed = false;

  private nextStartAt = 0;

  private readonly pending: PendingOrderDetailRefresh[] = [];

  private readonly trackedOrderIds = new Set<string>();

  private wakeTimer: TimerHandle | null = null;

  private wakeAt: number | null = null;

  private readonly clearTimer: (timer: TimerHandle) => void;

  private readonly maxConcurrency: number;

  private readonly minStartIntervalMs: number;

  private readonly now: () => number;

  private readonly retryDelaysMs: readonly number[];

  private readonly refreshOrder: (orderId: string) => Promise<unknown>;

  private readonly setTimer: (
    callback: () => void,
    delayMs: number,
  ) => TimerHandle;

  constructor(
    refreshOrder: (orderId: string) => Promise<unknown>,
    options: OrderDetailRefreshQueueOptions = {},
  ) {
    this.clearTimer = options.clearTimer ?? clearTimeout;
    this.maxConcurrency = Math.max(
      1,
      options.maxConcurrency ?? ORDER_DETAIL_REFRESH_MAX_CONCURRENCY,
    );
    this.minStartIntervalMs = Math.max(
      0,
      options.minStartIntervalMs ?? ORDER_DETAIL_REFRESH_MIN_START_INTERVAL_MS,
    );
    this.now = options.now ?? Date.now;
    this.refreshOrder = refreshOrder;
    this.retryDelaysMs = options.retryDelaysMs
      ?? ORDER_DETAIL_REFRESH_RETRY_DELAYS_MS;
    this.setTimer = options.setTimer ?? setTimeout;
  }

  enqueue(orderId: string) {
    if (this.disposed || this.trackedOrderIds.has(orderId)) return false;
    this.trackedOrderIds.add(orderId);
    const readyAt = this.now();
    this.pending.push({ attempt: 0, orderId, readyAt });
    if (this.wakeTimer && this.wakeAt !== null && readyAt < this.wakeAt) {
      this.clearTimer(this.wakeTimer);
      this.wakeTimer = null;
      this.wakeAt = null;
    }
    this.pump();
    return true;
  }

  dispose() {
    this.disposed = true;
    if (this.wakeTimer) this.clearTimer(this.wakeTimer);
    this.wakeTimer = null;
    this.wakeAt = null;
    this.pending.length = 0;
    this.trackedOrderIds.clear();
  }

  getSnapshot() {
    return {
      activeCount: this.activeCount,
      pendingCount: this.pending.length,
      trackedCount: this.trackedOrderIds.size,
    };
  }

  private pump() {
    if (
      this.disposed
      || this.wakeTimer
      || this.activeCount >= this.maxConcurrency
      || this.pending.length === 0
    ) {
      return;
    }

    const now = this.now();
    const readyIndex = this.pending.findIndex((entry) => entry.readyAt <= now);
    if (readyIndex < 0 || now < this.nextStartAt) {
      const earliestReadyAt = this.pending.reduce(
        (earliest, entry) => Math.min(earliest, entry.readyAt),
        Number.POSITIVE_INFINITY,
      );
      const wakeAt = Math.max(this.nextStartAt, earliestReadyAt);
      this.wakeAt = wakeAt;
      this.wakeTimer = this.setTimer(() => {
        this.wakeTimer = null;
        this.wakeAt = null;
        this.pump();
      }, Math.max(0, wakeAt - now));
      return;
    }

    const [entry] = this.pending.splice(readyIndex, 1);
    this.activeCount += 1;
    this.nextStartAt = now + this.minStartIntervalMs;

    void this.refreshOrder(entry.orderId).then(
      () => {
        this.trackedOrderIds.delete(entry.orderId);
      },
      () => {
        const retryDelay = this.retryDelaysMs[entry.attempt];
        if (retryDelay === undefined || this.disposed) {
          this.trackedOrderIds.delete(entry.orderId);
          return;
        }
        this.pending.push({
          attempt: entry.attempt + 1,
          orderId: entry.orderId,
          readyAt: this.now() + retryDelay,
        });
      },
    ).finally(() => {
      this.activeCount -= 1;
      this.pump();
    });

    this.pump();
  }
}
