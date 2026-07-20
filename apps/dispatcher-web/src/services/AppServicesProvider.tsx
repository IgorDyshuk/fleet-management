import type { ReactNode } from 'react';

import type { AppServices } from './createAppServices';
import { AppServicesContext } from './appServicesContext';

interface AppServicesProviderProps {
  children: ReactNode;
  services: AppServices;
}

export function AppServicesProvider({
  children,
  services,
}: AppServicesProviderProps) {
  return (
    <AppServicesContext.Provider value={services}>
      {children}
    </AppServicesContext.Provider>
  );
}
