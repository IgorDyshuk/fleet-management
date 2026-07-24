import { createContext, type ReactNode, useContext } from 'react';

import type { AppServices } from '@/services/composition/createAppServices';

const AppServicesContext = createContext<AppServices | null>(null);

export function AppServicesProvider({
  children,
  services,
}: {
  children: ReactNode;
  services: AppServices;
}) {
  return (
    <AppServicesContext.Provider value={services}>
      {children}
    </AppServicesContext.Provider>
  );
}

export function useAppServices() {
  const services = useContext(AppServicesContext);
  if (!services) {
    throw new Error('AppServicesProvider is required.');
  }
  return services;
}
