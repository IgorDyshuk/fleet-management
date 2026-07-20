import { ApiError, normalizeApiError } from '@project-fleet/api-client';

export { normalizeApiError };

export const createAuthRequiredError = () =>
  new ApiError({
    kind: 'unauthorized',
    code: 'AUTH_REQUIRED',
    message: 'Спочатку увійдіть у застосунок.',
    status: 401,
  });
