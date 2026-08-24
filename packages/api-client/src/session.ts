/** Credential material consumed by services and never exposed through AuthState. */
export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string | null;
  /**
   * Server device bound to this authenticated installation. It is optional so
   * sessions written before device-aware login responses remain readable.
   */
  registeredDeviceId?: string;
}

export interface SessionStorage {
  load(): Promise<StoredSession | null>;
  save(session: StoredSession): Promise<void>;
  clear(): Promise<void>;
}

/** A short-lived secret used only by the future mandatory password-change flow. */
export interface FirstLoginChallenge {
  passwordChangeToken: string;
  passwordChangeTokenExpiresAt: string;
}

export interface FirstLoginChallengeStorage {
  loadFirstLoginChallenge(): Promise<FirstLoginChallenge | null>;
  saveFirstLoginChallenge(challenge: FirstLoginChallenge): Promise<void>;
  clearFirstLoginChallenge(): Promise<void>;
}
