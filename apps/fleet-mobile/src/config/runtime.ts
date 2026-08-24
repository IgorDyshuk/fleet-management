import { ApiError } from '@project-fleet/api-client';

export type ApiMode = 'mock' | 'shared_mock' | 'http';

export interface RuntimeConfig {
  apiMode: ApiMode;
  apiBaseUrl: string | null;
  apiTimeoutMs: number;
  expoProjectId: string | null;
}

export interface RuntimeEnv {
  EXPO_PUBLIC_API_MODE?: string;
  EXPO_PUBLIC_API_BASE_URL?: string;
  EXPO_PUBLIC_API_TIMEOUT_MS?: string;
  EXPO_PUBLIC_EXPO_PROJECT_ID?: string;
}

const DEFAULT_API_TIMEOUT_MS = 15_000;

const readApiMode = (rawValue: string | undefined): ApiMode => {
  const value = rawValue?.trim().toLowerCase();
  if (!value || value === 'mock') {
    return 'mock';
  }

  if (value === 'http' || value === 'shared_mock') {
    return value;
  }

  throw new ApiError({
    kind: 'configuration',
    code: 'API_MODE_INVALID',
    message: `Непідтримуваний режим API: ${value}.`,
  });
};

const readApiTimeout = (rawTimeout: string | undefined) => {
  const rawValue = rawTimeout?.trim();
  if (!rawValue) {
    return DEFAULT_API_TIMEOUT_MS;
  }

  const value = Number(rawValue);
  if (!Number.isFinite(value) || value <= 0) {
    throw new ApiError({
      kind: 'configuration',
      code: 'API_TIMEOUT_INVALID',
      message: 'EXPO_PUBLIC_API_TIMEOUT_MS має бути додатним числом.',
    });
  }

  return value;
};

const readApiBaseUrl = (mode: ApiMode, rawValue: string | undefined) => {
  const value = rawValue?.trim().replace(/\/$/, '') ?? '';
  if (mode === 'mock') {
    return value || null;
  }

  if (!value) {
    throw new ApiError({
      kind: 'configuration',
      code: 'API_BASE_URL_REQUIRED',
      message:
        'EXPO_PUBLIC_API_BASE_URL є обов’язковим для HTTP та shared mock режимів.',
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(value);
  } catch {
    throw new ApiError({
      kind: 'configuration',
      code: 'API_BASE_URL_INVALID',
      message: 'EXPO_PUBLIC_API_BASE_URL має бути абсолютною URL-адресою.',
    });
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new ApiError({
      kind: 'configuration',
      code: 'API_BASE_URL_PROTOCOL_INVALID',
      message: 'EXPO_PUBLIC_API_BASE_URL має використовувати http або https.',
    });
  }

  return value;
};

const defaultRuntimeEnv = (): RuntimeEnv => ({
  EXPO_PUBLIC_API_MODE: process.env.EXPO_PUBLIC_API_MODE,
  EXPO_PUBLIC_API_BASE_URL: process.env.EXPO_PUBLIC_API_BASE_URL,
  EXPO_PUBLIC_API_TIMEOUT_MS: process.env.EXPO_PUBLIC_API_TIMEOUT_MS,
  EXPO_PUBLIC_EXPO_PROJECT_ID: process.env.EXPO_PUBLIC_EXPO_PROJECT_ID,
});

export const readRuntimeConfig = (
  env: RuntimeEnv = defaultRuntimeEnv(),
): RuntimeConfig => {
  const apiMode = readApiMode(env.EXPO_PUBLIC_API_MODE);

  return {
    apiMode,
    apiBaseUrl: readApiBaseUrl(apiMode, env.EXPO_PUBLIC_API_BASE_URL),
    apiTimeoutMs: readApiTimeout(env.EXPO_PUBLIC_API_TIMEOUT_MS),
    expoProjectId: env.EXPO_PUBLIC_EXPO_PROJECT_ID?.trim() || null,
  };
};
