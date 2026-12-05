export type AdminReturnSection = 'users' | 'vehicles' | 'overview';

/** Reads on navigation return require evidence of a change or an unsynchronised interval. */
export class AdminReturnRefreshTracker {
  private focused = false;
  private dirty = new Set<AdminReturnSection>();

  focus() {
    this.focused = true;
    const dirty = this.dirty;
    this.dirty = new Set();
    return dirty;
  }

  blur(connected: boolean) {
    this.focused = false;
    if (!connected) this.invalidateAll();
  }

  invalidateAll() {
    if (!this.focused) this.dirty = new Set(['users', 'vehicles', 'overview']);
  }

  receive(kinds: readonly string[], resync = false) {
    if (this.focused) return;
    if (resync) { this.invalidateAll(); return; }
    if (kinds.includes('user')) this.dirty.add('users');
    if (kinds.some(kind => ['vehicle', 'shift', 'user'].includes(kind))) this.dirty.add('vehicles');
    if (kinds.some(kind => ['order', 'vehicle', 'user', 'shift', 'trip', 'driver_trip'].includes(kind))) this.dirty.add('overview');
  }
}
