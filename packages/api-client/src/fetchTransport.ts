import { ApiError, isApiError } from './errors.ts';
import type {
  AccessTokenProvider,
  ApiTransport,
  ApiTransportRequest,
} from './transport.ts';

export interface FetchApiTransportConfig {
  baseUrl: string;
  timeoutMs: number;
  tokenProvider?: AccessTokenProvider;
  fetchImplementation?: typeof fetch;
  logger?: ApiTransportLogger;
}

export interface ApiTransportLogEvent {
  method: ApiTransportRequest['method'];
  path: string;
  status?: number;
  durationMs: number;
  requestId?: string;
  errorCode?: string;
}

/** Receives only redacted transport metadata, never headers, bodies or tokens. */
export interface ApiTransportLogger {
  onRequestCompleted(event: ApiTransportLogEvent): void;
}

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const getString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  return typeof candidate === 'string' && candidate.length > 0
    ? candidate
    : undefined;
};

const getHeaderRequestId = (response: Response) =>
  response.headers.get('x-request-id') ?? undefined;

const getResponseRequestId = (body: unknown, response: Response) => {
  if (isRecord(body)) {
    const meta = body.meta;
    if (isRecord(meta)) {
      const requestId = getString(meta, 'requestId');
      if (requestId) {
        return requestId;
      }
    }

    const error = body.error;
    if (isRecord(error)) {
      const requestId = getString(error, 'requestId');
      if (requestId) {
        return requestId;
      }
    }
  }

  return getHeaderRequestId(response);
};

const getErrorKind = (status: number): ApiError['kind'] => {
  if (status === 401) {
    return 'unauthorized';
  }
  if (status === 403) {
    return 'forbidden';
  }
  if (status === 404) {
    return 'not_found';
  }
  if (status === 409) {
    return 'conflict';
  }
  if (status === 422 || status === 400) {
    return 'validation';
  }
  if (status === 429) {
    return 'rate_limit';
  }
  if (status >= 500) {
    return 'server';
  }
  return 'unknown';
};

const getRetryAfterMs = (response: Response) => {
  const value = response.headers.get('retry-after');
  if (!value) {
    return undefined;
  }

  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1_000 : undefined;
};

const readResponseBody = async (
  response: Response,
  maxResponseBytes?: number,
): Promise<unknown> => {
  const contentLength = Number(response.headers.get('content-length'));
  if (
    maxResponseBytes !== undefined &&
    Number.isFinite(contentLength) &&
    contentLength > maxResponseBytes
  ) {
    throw new ApiError({
      kind: 'invalid_response',
      code: 'RESPONSE_TOO_LARGE',
      message: 'The server response is too large to process safely.',
      details: { contentLength, maxResponseBytes },
    });
  }

  const text = await response.text();
  if (maxResponseBytes !== undefined && text.length > maxResponseBytes) {
    throw new ApiError({
      kind: 'invalid_response',
      code: 'RESPONSE_TOO_LARGE',
      message: 'The server response is too large to process safely.',
      details: { maxResponseBytes },
    });
  }
  if (!text.trim()) {
    return undefined;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
};

const normalizePath = (path: string) => (path.startsWith('/') ? path : `/${path}`);

const createUrl = (
  baseUrl: string,
  path: string,
  query: ApiTransportRequest['query'],
) => {
  const url = new URL(`${baseUrl}${normalizePath(path)}`);

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null) {
      url.searchParams.set(key, String(value));
    }
  }

  return url;
};

const toRequestFailure = (
  error: unknown,
  timedOut: boolean,
  externallyAborted: boolean,
) => {
  if (isApiError(error)) {
    return error;
  }

  if (timedOut) {
    return new ApiError({
      kind: 'timeout',
      code: 'REQUEST_TIMEOUT',
      message: 'The request timed out.',
      retryable: true,
      cause: error,
    });
  }

  if (externallyAborted) {
    return new ApiError({
      kind: 'aborted',
      code: 'REQUEST_ABORTED',
      message: 'The request was aborted.',
      cause: error,
    });
  }

  if (error instanceof TypeError) {
    return new ApiError({
      kind: 'network',
      code: 'NETWORK_ERROR',
      message: 'The network request failed.',
      retryable: true,
      cause: error,
    });
  }

  return new ApiError({
    kind: 'unknown',
    code: 'REQUEST_FAILED',
    message: 'The request could not be completed.',
    cause: error,
  });
};

/**
 * Generic mobile HTTP transport. It understands only the shared API envelope;
 * endpoint-specific DTO mapping remains in services added by later stages.
 */
export class FetchApiTransport implements ApiTransport {
  private readonly baseUrl: string;

  private readonly timeoutMs: number;

  private readonly tokenProvider?: AccessTokenProvider;

  private readonly fetchImplementation: typeof fetch;

  private readonly logger?: ApiTransportLogger;

  constructor({
    baseUrl,
    timeoutMs,
    tokenProvider,
    fetchImplementation = fetch,
    logger,
  }: FetchApiTransportConfig) {
    const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, '');
    if (!normalizedBaseUrl) {
      throw new ApiError({
        kind: 'configuration',
        code: 'API_BASE_URL_REQUIRED',
        message: 'An API base URL is required.',
      });
    }

    try {
      const parsedUrl = new URL(normalizedBaseUrl);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('Unsupported API protocol.');
      }
    } catch (error) {
      throw new ApiError({
        kind: 'configuration',
        code: 'API_BASE_URL_INVALID',
        message: 'The API base URL is invalid.',
        cause: error,
      });
    }

    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new ApiError({
        kind: 'configuration',
        code: 'API_TIMEOUT_INVALID',
        message: 'The API timeout must be positive.',
      });
    }

    this.baseUrl = normalizedBaseUrl;
    this.timeoutMs = timeoutMs;
    this.tokenProvider = tokenProvider;
    this.fetchImplementation = fetchImplementation;
    this.logger = logger;
  }

  async request<TData>(request: ApiTransportRequest): Promise<TData> {
    const startedAt = Date.now();
    let status: number | undefined;
    let requestId: string | undefined;
    let errorCode: string | undefined;
    const controller = new AbortController();
    let timedOut = false;
    let externallyAborted = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    const abortFromCaller = () => {
      externallyAborted = true;
      controller.abort();
    };

    if (request.signal?.aborted) {
      abortFromCaller();
    } else {
      request.signal?.addEventListener('abort', abortFromCaller, { once: true });
    }

    try {
      const headers = new Headers(request.headers);
      headers.set('Accept', 'application/json');
      if (request.idempotencyKey) {
        headers.set('Idempotency-Key', request.idempotencyKey);
      }

      if (request.authenticated && this.tokenProvider) {
        const accessToken = await this.tokenProvider.getAccessToken();
        if (accessToken) {
          headers.set('Authorization', `Bearer ${accessToken}`);
        }
      }

      let body: string | undefined;
      if (request.body !== undefined) {
        body = JSON.stringify(request.body);
        if (body === undefined) {
          throw new ApiError({
            kind: 'configuration',
            code: 'REQUEST_BODY_INVALID',
            message: 'The request body cannot be serialized as JSON.',
          });
        }
        headers.set('Content-Type', 'application/json');
      }

      const response = await this.fetchImplementation(
        createUrl(this.baseUrl, request.path, request.query),
        {
          body,
          headers,
          method: request.method,
          signal: controller.signal,
        },
      );
      status = response.status;

      if (response.status === 204) {
        requestId = getHeaderRequestId(response);
        return undefined as TData;
      }

      const responseBody = await readResponseBody(
        response,
        request.maxResponseBytes,
      );
      requestId = getResponseRequestId(responseBody, response);

      if (!response.ok) {
        const backendError = isRecord(responseBody) && isRecord(responseBody.error)
          ? responseBody.error
          : undefined;
        const code = backendError ? getString(backendError, 'code') : undefined;
        const message = backendError
          ? getString(backendError, 'message')
          : undefined;
        const details = backendError?.details;
        const apiError = new ApiError({
          kind: getErrorKind(response.status),
          code: code ?? `HTTP_${response.status}`,
          message: message ?? `The server returned HTTP ${response.status}.`,
          status: response.status,
          requestId,
          details,
          retryable: response.status >= 500 || response.status === 429,
          retryAfterMs: getRetryAfterMs(response),
        });
        errorCode = apiError.code;
        throw apiError;
      }

      if (responseBody === undefined) {
        return undefined as TData;
      }

      if (!isRecord(responseBody) || !Object.hasOwn(responseBody, 'data')) {
        const apiError = new ApiError({
          kind: 'invalid_response',
          code: 'RESPONSE_ENVELOPE_INVALID',
          message: 'The server returned an invalid success response.',
          status: response.status,
          requestId,
        });
        errorCode = apiError.code;
        throw apiError;
      }

      return (request.responseMode === 'envelope'
        ? responseBody
        : responseBody.data) as TData;
    } catch (error) {
      const apiError = toRequestFailure(error, timedOut, externallyAborted);
      errorCode ??= apiError.code;
      throw apiError;
    } finally {
      clearTimeout(timeoutId);
      request.signal?.removeEventListener('abort', abortFromCaller);
      this.logger?.onRequestCompleted({
        durationMs: Date.now() - startedAt,
        errorCode,
        method: request.method,
        path: normalizePath(request.path),
        requestId,
        status,
      });
    }
  }
}
