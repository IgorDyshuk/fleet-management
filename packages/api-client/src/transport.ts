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
}

/** Reads an access token without exposing credential material to React state. */
export interface AccessTokenProvider {
  getAccessToken(): Promise<string | null>;
}

/** Transport unwraps a successful envelope and throws ApiError on failure. */
export interface ApiTransport {
  request<TData>(request: ApiTransportRequest): Promise<TData>;
}
