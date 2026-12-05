/** Coalesces invalidations while a mounted read view is hidden. */
export class DeferredViewRefresh {
  private active = false;
  private dirty = false;

  setActive(active: boolean) { this.active = active; }

  async invalidate(refresh: () => void | Promise<unknown>) {
    this.dirty = true;
    await this.flush(refresh);
  }

  async flush(refresh: () => void | Promise<unknown>) {
    if (!this.active || !this.dirty) return;
    this.dirty = false;
    try { await refresh(); }
    catch (error) { this.dirty = true; throw error; }
  }
}
