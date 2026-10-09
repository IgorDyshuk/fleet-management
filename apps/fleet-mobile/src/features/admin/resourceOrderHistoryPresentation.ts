import type { CompletedResourceOrder } from '@/services/resources/resourceOrderHistoryService';

export const RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT = 3;
export const RESOURCE_COMPLETED_ORDERS_PAGE_SIZE = 50;

export const getCompletedOrdersPreview = (
  items: readonly CompletedResourceOrder[],
) => items.slice(0, RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT);
