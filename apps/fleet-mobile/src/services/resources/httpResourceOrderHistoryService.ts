import { ApiError, type ApiTransport } from '@project-fleet/api-client';

import type {
  CompletedResourceOrder,
  ResourceOrderHistoryPageOptions,
  ResourceOrderHistoryService,
} from './resourceOrderHistoryService.ts';

type JsonRecord = Record<string, unknown>;

type ResourceHistoryScope = 'admin' | 'logist';

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const invalidResponse = (reason: string) =>
  new ApiError({
    code: 'RESOURCE_ORDER_HISTORY_RESPONSE_INVALID',
    details: { reason },
    kind: 'invalid_response',
    message: 'Сервер повернув некоректні дані історії замовлень.',
  });

const requiredString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (typeof candidate !== 'string' || candidate.trim().length === 0) {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const nullableString = (value: JsonRecord, key: string) => {
  const candidate = value[key];
  if (candidate === null) return null;
  if (typeof candidate !== 'string') {
    throw invalidResponse(`${key} is missing or invalid.`);
  }
  return candidate;
};

const readCompletedAt = (value: JsonRecord) => {
  const completedAt = requiredString(value, 'completedAt');
  if (Number.isNaN(Date.parse(completedAt))) {
    throw invalidResponse('completedAt is not a valid ISO date-time.');
  }
  return completedAt;
};

const readCompletedOrder = (value: unknown): CompletedResourceOrder => {
  if (!isRecord(value) || !isRecord(value.driver) || !isRecord(value.vehicle)) {
    throw invalidResponse('completed order is missing or invalid.');
  }

  return {
    completedAt: readCompletedAt(value),
    customerName: nullableString(value, 'customerName'),
    destinationAddress: requiredString(value, 'destinationAddress'),
    driver: {
      id: requiredString(value.driver, 'id'),
      name: requiredString(value.driver, 'fullName'),
    },
    id: requiredString(value, 'id'),
    orderNumber: requiredString(value, 'publicNumber'),
    pickupAddress: requiredString(value, 'pickupAddress'),
    vehicle: {
      id: requiredString(value.vehicle, 'id'),
      name: requiredString(value.vehicle, 'name'),
      registrationNumber: requiredString(value.vehicle, 'registrationNumber'),
    },
  };
};

const readPage = (input: unknown) => {
  if (!isRecord(input) || !Array.isArray(input.data) || !isRecord(input.meta)) {
    throw invalidResponse('history page is missing or invalid.');
  }

  const hasMore = input.meta.hasMore;
  if (typeof hasMore !== 'boolean') {
    throw invalidResponse('history page meta.hasMore is missing or invalid.');
  }
  requiredString(input.meta, 'requestId');

  const totalCount = input.meta.totalCount;
  if (
    totalCount !== undefined
    && (!Number.isSafeInteger(totalCount) || (totalCount as number) < input.data.length)
  ) {
    throw invalidResponse('history page meta.totalCount is invalid.');
  }

  const nextCursor = input.meta.nextCursor;
  if (nextCursor !== null && typeof nextCursor !== 'string') {
    throw invalidResponse('history page meta.nextCursor is invalid.');
  }
  if (hasMore && (!nextCursor || nextCursor.trim().length === 0)) {
    throw invalidResponse('history page meta.nextCursor is required when hasMore is true.');
  }
  if (!hasMore && nextCursor !== null) {
    throw invalidResponse('history page meta.nextCursor must be null when hasMore is false.');
  }

  return {
    hasMore,
    items: input.data.map(readCompletedOrder),
    nextCursor,
    totalCount: totalCount === undefined ? null : totalCount as number,
  };
};

/**
 * Reads immutable completion snapshots only. This endpoint keeps pagination
 * metadata beside `data`, so the adapter requests the complete API envelope.
 */
export class HttpResourceOrderHistoryService
  implements ResourceOrderHistoryService {
  readonly isAvailable = true;

  private readonly scope: ResourceHistoryScope;

  private readonly transport: ApiTransport;

  constructor(
    transport: ApiTransport,
    options: { scope?: ResourceHistoryScope } = {},
  ) {
    this.transport = transport;
    this.scope = options.scope ?? 'admin';
  }

  private driverPath(driverId: string) {
    const encodedId = encodeURIComponent(driverId);
    return this.scope === 'logist'
      ? `/api/v1/logist/resources/drivers/${encodedId}/completed-orders`
      : `/api/v1/users/${encodedId}/completed-orders`;
  }

  private async listPage(path: string, options: ResourceOrderHistoryPageOptions) {
    const response = await this.transport.request<unknown>({
      authenticated: true,
      method: 'GET',
      path,
      query: options.cursor
        ? { cursor: options.cursor, limit: options.limit }
        : { limit: options.limit },
      responseMode: 'envelope',
    });
    return readPage(response);
  }

  listCompletedOrdersPageForDriver(
    driverId: string,
    options: ResourceOrderHistoryPageOptions,
  ) {
    return this.listPage(this.driverPath(driverId), options);
  }

  listCompletedOrdersPageForVehicle(
    vehicleId: string,
    options: ResourceOrderHistoryPageOptions,
  ) {
    const encodedId = encodeURIComponent(vehicleId);
    return this.listPage(
      `/api/v1/vehicles/${encodedId}/completed-orders`,
      options,
    );
  }
}
