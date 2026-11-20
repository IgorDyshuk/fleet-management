/**
 * Temporary read-only bridge: reuse the current mobile domain without copying
 * business rules or importing React Native UI. Move these modules to shared
 * packages when the write/auth service composition is migrated.
 */
export type {
  OrderDetail, OrderListItem, OrderHistoryEntry, OrderHistoryPage,
  OrdersService, OrderAttentionReason,
} from '../../../../fleet-mobile/src/services/orders/ordersModel';
export {
  filterAndSortOrders, isOrderOverdue,
  type DispatcherStatusFilter,
} from '../../../../fleet-mobile/src/features/dispatcher/dispatcherOrdersModel';
export {
  colors,
} from '../../../../fleet-mobile/src/constants/theme';
export {
  classLabels, priorityLabels, operationLabels, dispatcherBadgeColors, statusLabels,
  getDispatcherStatusLabel, getDispatcherStatusTone,
  getDispatcherAssignmentContext, formatDate, formatTime, formatDateTime,
  formatExecutionInterval, formatMoney, formatPhone,
} from '../../../../fleet-mobile/src/features/dispatcher/orderPresentation';
export {
  getOrderHistoryEventTitle, getVisibleOrderHistoryChanges,
  presentOrderHistoryChange, getHistoryDateLabel, getOrderHistoryTone, sortOrderHistoryNewestFirst,
} from '../../../../fleet-mobile/src/features/dispatcher/dispatcherOrderHistoryModel';
export {
  getPrimarySynchronizedAttentionReason, getAttentionPresentation, getSynchronizedActiveAttentionReasons, getAttentionChangedFieldsText,
} from '../../../../fleet-mobile/src/features/logist/logistAttentionModel';

export { buildLogistAssignedBoardContext } from '../../../../fleet-mobile/src/features/logist/logistAssignedBoardContextModel';
