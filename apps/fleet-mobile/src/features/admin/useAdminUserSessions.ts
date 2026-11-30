import { useRealtimeInvalidation } from '@/state/useRealtimeInvalidation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useAppError } from '@/state/AppErrorProvider';

import type {
  AdminUserSession,
  AdminUsersService,
} from './adminUsersModel';

export type AdminUserSessionsState =
  | { error: null; sessions: AdminUserSession[]; status: 'idle' | 'loading' | 'refreshing' | 'success' }
  | { error: Error; sessions: AdminUserSession[]; status: 'error' };

export function useAdminUserSessions(
  userId: string,
  reloadKey: number,
  service: AdminUsersService,
) {
  const { reportError } = useAppError();
  const [state, setState] = useState<AdminUserSessionsState>({
    error: null,
    sessions: [],
    status: 'loading',
  });
  const [isCommandBusy, setIsCommandBusy] = useState(false);
  const operationInFlightRef = useRef(false);

  const load = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      setState((current) => ({
        error: null,
        sessions: current.sessions,
        status: mode,
      }));
      try {
        const sessions = await service.listUserSessions(userId);
        setState({ error: null, sessions, status: 'success' });
      } catch (error) {
        setState((current) => ({
          error: error instanceof Error ? error : new Error('Unknown error'),
          sessions: current.sessions,
          status: 'error',
        }));
      }
    },
    [service, userId],
  );

  useEffect(() => {
    let cancelled = false;
    void service
      .listUserSessions(userId)
      .then((sessions) => {
        if (!cancelled) {
          setState({ error: null, sessions, status: 'success' });
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setState((current) => ({
            error: error instanceof Error ? error : new Error('Unknown error'),
            sessions: current.sessions,
            status: 'error',
          }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, service, userId]);

  const runCommand = useCallback(
    async (command: () => Promise<number>) => {
      if (operationInFlightRef.current) {
        return false;
      }
      operationInFlightRef.current = true;
      setIsCommandBusy(true);
      try {
        await command();
        await load('refreshing');
        return true;
      } catch (error) {
        reportError(normalizeApiError(error));
        return false;
      } finally {
        operationInFlightRef.current = false;
        setIsCommandBusy(false);
      }
    },
    [load, reportError],
  );

  useRealtimeInvalidation('session,user', () => load('refreshing'));

  const refresh = useCallback(() => load('refreshing'), [load]);
  const revokeSession = useCallback(
    (sessionId: string) =>
      runCommand(() => service.revokeUserSession(userId, sessionId)),
    [runCommand, service, userId],
  );
  const revokeAll = useCallback(
    () => runCommand(() => service.revokeAllUserSessions(userId)),
    [runCommand, service, userId],
  );

  return useMemo(
    () => ({ ...state, isCommandBusy, refresh, revokeAll, revokeSession }),
    [isCommandBusy, refresh, revokeAll, revokeSession, state],
  );
}
