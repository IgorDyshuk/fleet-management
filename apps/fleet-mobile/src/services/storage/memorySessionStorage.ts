import type { SessionStorage, StoredSession } from '@project-fleet/api-client';

const cloneSession = (session: StoredSession): StoredSession => ({ ...session });

export class MemorySessionStorage implements SessionStorage {
  private session: StoredSession | null = null;

  async load(): Promise<StoredSession | null> {
    return this.session ? cloneSession(this.session) : null;
  }

  async save(session: StoredSession): Promise<void> {
    this.session = cloneSession(session);
  }

  async clear(): Promise<void> {
    this.session = null;
  }
}
