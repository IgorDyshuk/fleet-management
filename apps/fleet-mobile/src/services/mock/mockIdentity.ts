export const CURRENT_MOCK_DRIVER_AUTH_ID = 'user-driver-1';
export const CURRENT_MOCK_DRIVER_ADMIN_ID = 'admin-worker-driver-1';

export const resolveMockAuthUserId = (adminUserId: string) =>
  adminUserId === CURRENT_MOCK_DRIVER_ADMIN_ID
    ? CURRENT_MOCK_DRIVER_AUTH_ID
    : adminUserId;

export const resolveMockAdminUserId = (authUserId: string) =>
  authUserId === CURRENT_MOCK_DRIVER_AUTH_ID
    ? CURRENT_MOCK_DRIVER_ADMIN_ID
    : authUserId;
