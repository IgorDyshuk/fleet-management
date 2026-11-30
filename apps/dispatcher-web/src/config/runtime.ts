import { ApiError } from '@project-fleet/api-client';

export type ApiMode = 'mock' | 'shared_mock' | 'http';

export interface RuntimeConfig {
  apiMode: ApiMode;
  apiBaseUrl: string | null;
  apiTimeoutMs: number;
}

const DEFAULT_API_MODE: ApiMode = 'http';
const DEFAULT_API_TIMEOUT_MS = 15_000;

const readApiMode = (value: string | undefined): ApiMode => {
  if (!value) {
    return DEFAULT_API_MODE;
  }

  if (value === 'mock' || value === 'shared_mock' || value === 'http') {
    return value;
  }

  throw new ApiError({
    kind: 'configuration',
      code: 'API_MODE_INVALID',
    message: `Invalid VITE_API_MODE "${value}". Expected "mock", "shared_mock" or "http".`,
  });
};

const readApiTimeout = (rawValue: string | undefined): number => {
  const normalizedValue = rawValue?.trim();
  if (!normalizedValue) {
    return DEFAULT_API_TIMEOUT_MS;
  }

  const timeoutMs = Number(normalizedValue);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new ApiError({
      kind: 'configuration',
      code: 'API_TIMEOUT_INVALID',
      message: 'VITE_API_TIMEOUT_MS must be a positive number.',
    });
  }

  return timeoutMs;
};

const readApiBaseUrl = (
  mode: ApiMode,
  value: string | undefined,
): string | null => {
  const normalizedValue = value?.trim().replace(/\/$/, '') ?? '';

  if (mode === 'mock') {
    return normalizedValue || null;
  }

  if (!normalizedValue) {
    throw new ApiError({
      kind: 'configuration',
      code: 'API_BASE_URL_REQUIRED',
      message: 'VITE_API_BASE_URL is required when VITE_API_MODE is "http".',
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalizedValue);
  } catch {
    throw new ApiError({
      kind: 'configuration',
      code: 'API_BASE_URL_INVALID',
      message: 'VITE_API_BASE_URL must be a valid absolute URL.',
    });
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new ApiError({
      kind: 'configuration',
      code: 'API_BASE_URL_PROTOCOL_INVALID',
      message: 'VITE_API_BASE_URL must use the http or https protocol.',
    });
  }

  return normalizedValue;
};

export const readRuntimeConfig = (
  env: Pick<
    ImportMetaEnv,
    'VITE_API_MODE' | 'VITE_API_BASE_URL' | 'VITE_API_TIMEOUT_MS'
  > = import.meta.env,
): RuntimeConfig => {
  const apiMode = readApiMode(env.VITE_API_MODE);

  return {
    apiMode,
    apiBaseUrl: readApiBaseUrl(apiMode, env.VITE_API_BASE_URL),
    apiTimeoutMs: readApiTimeout(env.VITE_API_TIMEOUT_MS),
  };
};
