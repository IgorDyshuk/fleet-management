import type { ApiError } from '@project-fleet/api-client';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';

export interface AppInfoNotice {
  message: string;
  title: string;
}

interface AppErrorContextValue {
  clearReportedError(): void;
  clearReportedInfo(): void;
  reportedError: ApiError | null;
  reportedInfo: AppInfoNotice | null;
  reportError(error: ApiError): void;
  reportInfo(notice: AppInfoNotice): void;
}

const AppErrorContext = createContext<AppErrorContextValue | null>(null);

export function AppErrorProvider({ children }: { children: ReactNode }) {
  const [reportedError, setReportedError] = useState<ApiError | null>(null);
  const [reportedInfo, setReportedInfo] = useState<AppInfoNotice | null>(null);
  const clearReportedError = useCallback(() => setReportedError(null), []);
  const clearReportedInfo = useCallback(() => setReportedInfo(null), []);
  const reportError = useCallback((error: ApiError) => setReportedError(error), []);
  const reportInfo = useCallback(
    (notice: AppInfoNotice) => setReportedInfo(notice),
    [],
  );

  const value = useMemo(
    () => ({
      clearReportedError,
      clearReportedInfo,
      reportedError,
      reportedInfo,
      reportError,
      reportInfo,
    }),
    [
      clearReportedError,
      clearReportedInfo,
      reportedError,
      reportedInfo,
      reportError,
      reportInfo,
    ],
  );

  return (
    <AppErrorContext.Provider value={value}>{children}</AppErrorContext.Provider>
  );
}

export function useAppError() {
  const value = useContext(AppErrorContext);
  if (!value) {
    throw new Error('AppErrorProvider is required.');
  }
  return value;
}
