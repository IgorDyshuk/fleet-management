import { shouldRefreshVehicleRead } from './vehicleReadInvalidation';
import { useRealtimeInvalidation } from '@/state/useRealtimeInvalidation';
import { useAppServices } from '@/state/AppServicesProvider';
import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  CompletedResourceOrder,
  ResourceOrderHistoryService,
} from '@/services/resources/resourceOrderHistoryService';

import { ResourceOrderHistoryRequestGate } from './resourceOrderHistoryRequestGate';

export type ResourceOrderHistoryStatus =
  | 'error'
  | 'loading'
  | 'success'
  | 'unavailable';

export function useResourceOrderHistory({
  pageSize,
  pollingEnabled = true,
  resourceId,
  resourceType,
  service,
}: {
  pageSize: number;
  pollingEnabled?: boolean;
  resourceId: string;
  resourceType: 'driver' | 'vehicle';
  service: ResourceOrderHistoryService;
}) {
  const { realtime } = useAppServices();
  const [items, setItems] = useState<CompletedResourceOrder[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<ResourceOrderHistoryStatus>(
    service.isAvailable ? 'loading' : 'unavailable',
  );
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const requestGateRef = useRef(new ResourceOrderHistoryRequestGate());

  const requestPage = useCallback((cursor: string | null) =>
    resourceType === 'driver'
      ? service.listCompletedOrdersPageForDriver(resourceId, {
          cursor,
          limit: pageSize,
        })
      : service.listCompletedOrdersPageForVehicle(resourceId, {
          cursor,
          limit: pageSize,
        }), [pageSize, resourceId, resourceType, service]);

  const loadFirstPage = useCallback(async (showLoading: boolean) => {
    const requestGate = requestGateRef.current;
    const requestToken = requestGate.beginFirstPage();
    setIsLoadingMore(false);
    setLoadMoreError(false);
    if (!service.isAvailable) {
      if (requestGate.isCurrent(requestToken)) {
        setItems([]);
        setHasMore(false);
        setNextCursor(null);
        setStatus('unavailable');
        setTotalCount(null);
      }
      requestGate.finish(requestToken);
      return;
    }

    if (showLoading) {
      setStatus('loading');
    }
    try {
      const page = await requestPage(null);
      if (!requestGate.isCurrent(requestToken)) return;

      setItems(page.items);
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor);
      setLoadMoreError(false);
      setStatus('success');
      setTotalCount(page.totalCount);
    } catch {
      if (!requestGate.isCurrent(requestToken)) return;
      if (showLoading) {
        setStatus('error');
      }
    } finally {
      requestGate.finish(requestToken);
    }
  }, [requestPage, service.isAvailable]);

  const refresh = useCallback(() => loadFirstPage(true), [loadFirstPage]);
  useRealtimeInvalidation('order,vehicle,user,trip', () => loadFirstPage(false), undefined,
    batch => resourceType !== 'vehicle' || shouldRefreshVehicleRead(batch, resourceId));

  const loadMore = useCallback(async () => {
    if (
      !service.isAvailable
      || !hasMore
      || !nextCursor
    ) {
      return;
    }

    const requestGate = requestGateRef.current;
    const requestToken = requestGate.beginLoadMore();
    if (!requestToken) return;

    setIsLoadingMore(true);
    setLoadMoreError(false);
    const requestedCursor = nextCursor;

    try {
      const page = await requestPage(requestedCursor);
      if (!requestGate.isCurrent(requestToken)) return;
      if (page.hasMore && page.nextCursor === requestedCursor) {
        setLoadMoreError(true);
        return;
      }

      setItems((currentItems) => {
        const knownIds = new Set(currentItems.map((item) => item.id));
        return [
          ...currentItems,
          ...page.items.filter((item) => !knownIds.has(item.id)),
        ];
      });
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor);
      setTotalCount(page.totalCount);
    } catch {
      if (requestGate.isCurrent(requestToken)) {
        setLoadMoreError(true);
      }
    } finally {
      if (requestGate.finish(requestToken)) {
        setIsLoadingMore(false);
      }
    }
  }, [hasMore, nextCursor, requestPage, service.isAvailable]);

  useEffect(() => {
    const requestGate = requestGateRef.current;
    requestGate.invalidate();

    const initialLoad = setTimeout(() => {
      setItems([]);
      setHasMore(false);
      setIsLoadingMore(false);
      setLoadMoreError(false);
      setNextCursor(null);
      setStatus(service.isAvailable ? 'loading' : 'unavailable');
      setTotalCount(null);
      void refresh();
    }, 0);
    const pollingInterval = !realtime && pollingEnabled && service.pollingIntervalMs
      ? setInterval(() => {
          void loadFirstPage(false);
        }, service.pollingIntervalMs)
      : null;

    return () => {
      requestGate.invalidate();
      clearTimeout(initialLoad);
      if (pollingInterval) {
        clearInterval(pollingInterval);
      }
    };
  }, [loadFirstPage, pollingEnabled, refresh, service.isAvailable, service.pollingIntervalMs, realtime]);

  return {
    hasMore,
    isLoadingMore,
    items,
    loadMore,
    loadMoreError,
    refresh,
    status,
    totalCount,
  };
}
