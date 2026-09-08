export type ApiHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiTransportRequest {
  method: ApiHttpMethod;
  path: string;
  query?: Readonly<Record<string, string | number | boolean | null | undefined>>;
  headers?: Readonly<Record<string, string>>;
  body?: unknown;
  authenticated?: boolean;
  idempotencyKey?: string;
  signal?: AbortSignal;
  /** Rejects responses that are too large to process safely on a mobile JS heap. */
  maxResponseBytes?: number;
  /**
   * Keeps the complete successful API envelope for endpoints whose top-level
   * metadata is part of their contract. All existing requests continue to
   * receive only `data` by default.
   */
  responseMode?: 'data' | 'envelope';
}

/** Reads an access token without exposing credential material to React state. */
export interface AccessTokenProvider {
  getAccessToken(): Promise<string | null>;
}

/** Transport unwraps a successful envelope by default and throws ApiError on failure. */
export interface ApiTransport {
  request<TData>(request: ApiTransportRequest): Promise<TData>;
}
