import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError } from '@project-fleet/api-client';

import { readRuntimeConfig } from '../src/config/runtime.ts';

test('runtime config defaults to mock mode and keeps backend URL optional', () => {
  assert.deepEqual(readRuntimeConfig({}), {
    apiMode: 'mock',
    apiBaseUrl: null,
    apiTimeoutMs: 15_000,
    expoProjectId: null,
  });
});

test('runtime config reads and normalizes the HTTP composition settings', () => {
  assert.deepEqual(
    readRuntimeConfig({
      EXPO_PUBLIC_API_MODE: ' HTTP ',
      EXPO_PUBLIC_API_BASE_URL: 'https://staging.example.test/api/',
      EXPO_PUBLIC_API_TIMEOUT_MS: '25000',
    }),
    {
      apiMode: 'http',
      apiBaseUrl: 'https://staging.example.test/api',
      apiTimeoutMs: 25_000,
      expoProjectId: null,
    },
  );
});

test('runtime config supports a shared mock server URL', () => {
  assert.deepEqual(
    readRuntimeConfig({
      EXPO_PUBLIC_API_MODE: 'shared_mock',
      EXPO_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4010/',
    }),
    {
      apiMode: 'shared_mock',
      apiBaseUrl: 'http://127.0.0.1:4010',
      apiTimeoutMs: 15_000,
      expoProjectId: null,
    },
  );
});

test('runtime config keeps the public Expo project id for native push registration', () => {
  assert.equal(
    readRuntimeConfig({ EXPO_PUBLIC_EXPO_PROJECT_ID: '  project-fleet-eas-id  ' }).expoProjectId,
    'project-fleet-eas-id',
  );
});

test('runtime config rejects an unknown API mode with a structured error', () => {
  assert.throws(
    () => readRuntimeConfig({ EXPO_PUBLIC_API_MODE: 'local' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.kind, 'configuration');
      assert.equal(error.code, 'API_MODE_INVALID');
      return true;
    },
  );
});

test('runtime config requires a valid HTTP URL only in HTTP mode', () => {
  for (const [apiBaseUrl, expectedCode] of [
    ['', 'API_BASE_URL_REQUIRED'],
    ['backend.local', 'API_BASE_URL_INVALID'],
    ['ftp://backend.local', 'API_BASE_URL_PROTOCOL_INVALID'],
  ]) {
    assert.throws(
      () =>
        readRuntimeConfig({
          EXPO_PUBLIC_API_MODE: 'http',
          EXPO_PUBLIC_API_BASE_URL: apiBaseUrl,
        }),
      (error) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.code, expectedCode);
        return true;
      },
    );
  }
});

test('runtime config requires a URL for shared mock mode', () => {
  assert.throws(
    () => readRuntimeConfig({ EXPO_PUBLIC_API_MODE: 'shared_mock' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.code, 'API_BASE_URL_REQUIRED');
      return true;
    },
  );
});

test('runtime config rejects non-positive and non-numeric timeouts', () => {
  for (const timeout of ['0', '-1', 'not-a-number']) {
    assert.throws(
      () =>
        readRuntimeConfig({
          EXPO_PUBLIC_API_TIMEOUT_MS: timeout,
        }),
      (error) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.code, 'API_TIMEOUT_INVALID');
        return true;
      },
    );
  }
});
