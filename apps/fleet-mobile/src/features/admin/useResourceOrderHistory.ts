import { useCallback, useEffect, useState } from 'react';

import type {
  CompletedResourceOrder,
  ResourceOrderHistoryService,
} from '@/services/resources/resourceOrderHistoryService';

export type ResourceOrderHistoryStatus =
  | 'error'
  | 'loading'
  | 'success'
  | 'unavailable';

export function useResourceOrderHistory({
  resourceId,
  resourceType,
  service,
}: {
  resourceId: string;
  resourceType: 'driver' | 'vehicle';
  service: ResourceOrderHistoryService;
}) {
  const [items, setItems] = useState<CompletedResourceOrder[]>([]);
  const [status, setStatus] = useState<ResourceOrderHistoryStatus>(
    service.isAvailable ? 'loading' : 'unavailable',
  );

  const load = useCallback(async (showLoading: boolean) => {
    if (!service.isAvailable) {
      setItems([]);
      setStatus('unavailable');
      return;
    }

    if (showLoading) {
      setStatus('loading');
    }
    try {
      const nextItems = resourceType === 'driver'
        ? await service.listCompletedOrdersForDriver(resourceId)
        : await service.listCompletedOrdersForVehicle(resourceId);
      setItems(nextItems);
      setStatus('success');
    } catch {
      if (showLoading) {
        setStatus('error');
      }
    }
  }, [resourceId, resourceType, service]);

  const refresh = useCallback(() => load(true), [load]);

  useEffect(() => {
    const initialLoad = setTimeout(() => {
      void refresh();
    }, 0);
    const pollingInterval = service.pollingIntervalMs
      ? setInterval(() => {
          void load(false);
        }, service.pollingIntervalMs)
      : null;

    return () => {
      clearTimeout(initialLoad);
      if (pollingInterval) {
        clearInterval(pollingInterval);
      }
    };
  }, [load, refresh, service.pollingIntervalMs]);

  return { items, refresh, status };
}
