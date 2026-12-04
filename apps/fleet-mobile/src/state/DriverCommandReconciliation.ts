import type { RealtimeBatch, RealtimeResource } from '@project-fleet/api-client';

/** Only a successful post-command read can prove that a delayed event is already reconciled. */
export class DriverCommandReconciliation<Snapshot> {
  private readonly getVersions: (snapshot: Snapshot) => readonly RealtimeResource[];
  private sequence = 0;
  private latest: { snapshot: Snapshot; generation: number } | null = null;
  private pending: { promise: Promise<Snapshot>; generation: number } | null = null;

  constructor(getVersions: (snapshot: Snapshot) => readonly RealtimeResource[]) {
    this.getVersions = getVersions;
  }

  track(promise: Promise<Snapshot>, generation: number): Promise<Snapshot> {
    const sequence = ++this.sequence;
    this.latest = null;
    const tracked = promise.then(snapshot => {
      if (sequence === this.sequence) this.latest = { snapshot, generation };
      return snapshot;
    }).finally(() => {
      if (this.pending?.promise === tracked) this.pending = null;
    });
    this.pending = { promise: tracked, generation };
    return tracked;
  }

  clear() {
    this.sequence++;
    this.latest = null;
    this.pending = null;
  }

  async hasReconciled(batch: RealtimeBatch, generation: number): Promise<boolean> {
    if (batch.resync) { this.clear(); return false; }
    if (!batch.resources.length || batch.resources.some(resource => resource.version === undefined)) return false;
    const pending = this.pending;
    if (pending?.generation === generation) {
      try { await pending.promise; }
      catch { return false; }
    }
    const latest = this.latest;
    if (!latest || latest.generation !== generation) return false;
    const versions = new Map(this.getVersions(latest.snapshot)
      .map(resource => [`${resource.kind}:${resource.id}`, resource.version ?? 0]));
    return batch.resources.every(resource => (versions.get(`${resource.kind}:${resource.id}`) ?? 0) >= resource.version!);
  }
}
