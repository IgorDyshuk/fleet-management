import type { AdminUserDetail, AdminUsersService } from './adminUsersModel';

export type UserHistoryData = Pick<AdminUserDetail, 'role' | 'activity'>;

export interface UserHistoryEntry {
  data: UserHistoryData | null;
  error: unknown;
  loading: boolean;
  stale: boolean;
  profileStale: boolean;
}

const emptyEntry: UserHistoryEntry = { data: null, error: null, loading: false, stale: true, profileStale: true };

/** Session-scoped history shared by a user card and its full history route. */
export class UserHistoryStore {
  private foreground = true;
  private readonly service: AdminUsersService;
  private readonly entries = new Map<string, UserHistoryEntry>();
  private readonly revisions = new Map<string, number>();
  private readonly requests = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();

  constructor(service: AdminUsersService) { this.service = service; }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getEntry = (id: string) => this.entries.get(id) ?? emptyEntry;
  setForeground(foreground: boolean) { this.foreground = foreground; }
  getRevision = (id: string) => this.revisions.get(id) ?? 0;

  private publish(id: string, entry: UserHistoryEntry) {
    this.entries.set(id, entry);
    for (const listener of this.listeners) listener();
  }

  seed(id: string, data: UserHistoryData | null, revision: number) {
    if (revision !== this.getRevision(id)) return;
    this.publish(id, { data: data ? { role: data.role, activity: data.activity } : null, error: null, loading: false, stale: false, profileStale: false });
  }

  invalidate(id?: string, profile = false) {
    const ids = id ? [id] : [...new Set([...this.entries.keys(), ...this.requests.keys()])];
    for (const key of ids) {
      this.revisions.set(key, this.getRevision(key) + 1);
      this.publish(key, { ...this.getEntry(key), error: null, stale: true, profileStale: profile || this.getEntry(key).profileStale });
    }
  }

  ensureLoaded(id: string): Promise<void> {
    if (!this.foreground) return Promise.resolve();
    const pending = this.requests.get(id);
    if (pending) return pending;
    if (!this.getEntry(id).stale) return Promise.resolve();
    const request = this.load(id).finally(() => {
      if (this.requests.get(id) === request) this.requests.delete(id);
    });
    this.requests.set(id, request);
    return request;
  }

  refresh(id: string) {
    this.invalidate(id);
    return this.ensureLoaded(id);
  }

  private async load(id: string) {
    // An invalidation during a read requires another read, not reuse of its old response.
    let revision: number;
    do {
      revision = this.getRevision(id);
      this.publish(id, { ...this.getEntry(id), error: null, loading: true });
      try {
        const entry = this.getEntry(id);
        const data = entry.data && !entry.profileStale && this.service.listUserActivity
          ? { role: entry.data.role, activity: await this.service.listUserActivity(id) }
          : await this.service.getUserById(id);
        if (revision === this.getRevision(id)) this.seed(id, data, revision);
      } catch (error) {
        if (revision === this.getRevision(id)) {
          // Retry explicitly or on the next focus; avoid an error-driven request loop.
          this.publish(id, { ...this.getEntry(id), error, loading: false, stale: true });
        }
      }
    } while (revision !== this.getRevision(id) && this.foreground);
    if (this.getEntry(id).loading) this.publish(id, { ...this.getEntry(id), loading: false });
  }
}
