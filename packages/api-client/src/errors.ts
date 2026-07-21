export type ApiErrorKind =
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'rate_limit'
  | 'server'
  | 'invalid_response'
  | 'configuration'
  | 'unknown';

export interface ApiErrorOptions {
  kind: ApiErrorKind;
  code: string;
  message: string;
  status?: number;
  requestId?: string;
  details?: unknown;
  retryable?: boolean;
  retryAfterMs?: number;
  cause?: unknown;
}

/** Structured application error shared by web and mobile adapters. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;

  readonly code: string;

  readonly status?: number;

  readonly requestId?: string;

  readonly details?: unknown;

  readonly retryable: boolean;

  readonly retryAfterMs?: number;

  constructor({
    kind,
    code,
    message,
    status,
    requestId,
    details,
    retryable = false,
    retryAfterMs,
    cause,
  }: ApiErrorOptions) {
    super(message, { cause });
    this.name = 'ApiError';
    this.kind = kind;
    this.code = code;
    this.status = status;
    this.requestId = requestId;
    this.details = details;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

export const isApiError = (error: unknown): error is ApiError =>
  error instanceof ApiError;

export interface NormalizeApiErrorFallback {
  kind?: ApiErrorKind;
  code?: string;
  message?: string;
  status?: number;
  retryable?: boolean;
}

/** Preserve structured errors and safely wrap legacy/network exceptions. */
export const normalizeApiError = (
  error: unknown,
  fallback: NormalizeApiErrorFallback = {},
): ApiError => {
  if (isApiError(error)) {
    return error;
  }

  const isAbortError =
    error instanceof Error && error.name === 'AbortError';
  const isNetworkError = error instanceof TypeError;
  const kind = fallback.kind ?? (isAbortError ? 'timeout' : isNetworkError ? 'network' : 'unknown');
  const code =
    fallback.code ??
    (isAbortError ? 'REQUEST_TIMEOUT' : isNetworkError ? 'NETWORK_ERROR' : 'UNKNOWN_ERROR');

  return new ApiError({
    kind,
    code,
    message:
      error instanceof Error
        ? error.message
        : fallback.message ?? 'An unknown error occurred.',
    status: fallback.status,
    retryable: fallback.retryable ?? (isAbortError || isNetworkError),
    cause: error,
  });
};
