import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ApiError,
  isApiError,
  normalizeApiError,
} from '../src/errors.ts';

test('ApiError preserves structured server and retry metadata', () => {
  const details = { currentVersion: 7 };
  const cause = new Error('socket closed');
  const error = new ApiError({
    kind: 'conflict',
    code: 'VERSION_CONFLICT',
    message: 'The entity changed on the server.',
    status: 409,
    requestId: 'request-123',
    details,
    retryable: true,
    retryAfterMs: 250,
    cause,
  });

  assert.equal(error.name, 'ApiError');
  assert.equal(error.kind, 'conflict');
  assert.equal(error.code, 'VERSION_CONFLICT');
  assert.equal(error.status, 409);
  assert.equal(error.requestId, 'request-123');
  assert.equal(error.details, details);
  assert.equal(error.retryable, true);
  assert.equal(error.retryAfterMs, 250);
  assert.equal(error.cause, cause);
  assert.equal(isApiError(error), true);
});

test('ApiError defaults to a non-retryable error and rejects plain errors', () => {
  const error = new ApiError({
    kind: 'unauthorized',
    code: 'INVALID_CREDENTIALS',
    message: 'Invalid credentials.',
  });

  assert.equal(error.retryable, false);
  assert.equal(error.status, undefined);
  assert.equal(isApiError(new Error('plain')), false);
});

test('normalizeApiError preserves structured metadata and wraps legacy errors', () => {
  const structured = new ApiError({
    kind: 'rate_limit',
    code: 'AUTH_RATE_LIMITED',
    message: 'Try later.',
    status: 429,
    retryable: true,
  });
  assert.equal(normalizeApiError(structured), structured);

  const plain = new Error('Legacy mock failed.');
  const normalized = normalizeApiError(plain);
  assert.equal(normalized.code, 'UNKNOWN_ERROR');
  assert.equal(normalized.message, plain.message);
  assert.equal(normalized.cause, plain);
  assert.equal(normalized.retryable, false);
});

test('normalizeApiError recognizes retryable network and timeout failures', () => {
  const networkError = normalizeApiError(new TypeError('Network request failed'));
  assert.equal(networkError.kind, 'network');
  assert.equal(networkError.code, 'NETWORK_ERROR');
  assert.equal(networkError.retryable, true);

  const abortedRequest = new Error('Request timed out');
  abortedRequest.name = 'AbortError';
  const timeoutError = normalizeApiError(abortedRequest);
  assert.equal(timeoutError.kind, 'timeout');
  assert.equal(timeoutError.code, 'REQUEST_TIMEOUT');
  assert.equal(timeoutError.retryable, true);
});
