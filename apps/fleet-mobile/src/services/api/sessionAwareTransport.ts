import { ApiError, type ApiTransport, type ApiTransportRequest } from '@project-fleet/api-client';

export interface AuthenticatedRequestPreparer {
  /**
   * Refreshes a locally expired access token before a protected request.
   * Credential material remains inside the auth service and Secure Store.
   */
  ensureFreshAccessToken(): Promise<void>;
  /** Forces one recovery attempt when the server rejected an otherwise fresh token. */
  refresh(): Promise<unknown>;
}

const canRetryAfterUnauthorized = (request: ApiTransportRequest) =>
  request.method === 'GET' || Boolean(request.idempotencyKey);

/**
 * Adds session freshness and a single safe 401 recovery attempt to mobile
 * protected API calls. It deliberately does not retry arbitrary mutations:
 * every retryable command must carry the same Idempotency-Key.
 */
export class SessionAwareApiTransport implements ApiTransport {
  private readonly transport: ApiTransport;

  private readonly auth: AuthenticatedRequestPreparer;

  constructor(
    transport: ApiTransport,
    auth: AuthenticatedRequestPreparer,
  ) {
    this.transport = transport;
    this.auth = auth;
  }

  async request<TData>(request: ApiTransportRequest): Promise<TData> {
    if (!request.authenticated) {
      return this.transport.request<TData>(request);
    }

    await this.auth.ensureFreshAccessToken();

    try {
      return await this.transport.request<TData>(request);
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        error.kind !== 'unauthorized' ||
        error.code === 'USER_DELETED' ||
        !canRetryAfterUnauthorized(request)
      ) {
        throw error;
      }

      await this.auth.refresh();
      return this.transport.request<TData>(request);
    }
  }
}
