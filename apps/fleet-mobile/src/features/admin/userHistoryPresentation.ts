import type {
  AdminUserActivityItem,
  AdminWorkerRole,
} from './adminUsersModel';

export const USER_HISTORY_PREVIEW_LIMIT = 10;

export const getUserActivityPreview = (
  activity: readonly AdminUserActivityItem[],
) => activity.slice(0, USER_HISTORY_PREVIEW_LIMIT);

const userHistoryTitleByRole: Record<AdminWorkerRole, string> = {
  dispatcher: 'Історія диспетчера',
  driver: 'Історія водія',
  logist: 'Історія логіста',
};

export const getUserHistoryTitle = (role: AdminWorkerRole) =>
  userHistoryTitleByRole[role];
