import type { ApiError } from '@project-fleet/api-client';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';

interface AppErrorContextValue {
  clearReportedError(): void;
  reportedError: ApiError | null;
  reportError(error: ApiError): void;
}

const AppErrorContext = createContext<AppErrorContextValue | null>(null);

export function AppErrorProvider({ children }: { children: ReactNode }) {
  const [reportedError, setReportedError] = useState<ApiError | null>(null);
  const clearReportedError = useCallback(() => setReportedError(null), []);
  const reportError = useCallback((error: ApiError) => setReportedError(error), []);

  const value = useMemo(
    () => ({ clearReportedError, reportedError, reportError }),
    [clearReportedError, reportedError, reportError],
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
