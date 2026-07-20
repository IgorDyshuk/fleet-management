import type {
  SessionStorage,
  StoredSession,
} from '@project-fleet/api-client';

/** In-memory storage used by the web mock mode. It never persists credentials. */
export class MemorySessionStorage implements SessionStorage {
  private session: StoredSession | null = null;

  async load(): Promise<StoredSession | null> {
    return this.session ? { ...this.session } : null;
  }

  async save(session: StoredSession): Promise<void> {
    this.session = { ...session };
  }

  async clear(): Promise<void> {
    this.session = null;
  }
}
