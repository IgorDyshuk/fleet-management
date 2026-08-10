import type { Href } from 'expo-router';

export type ManagementWorkspaceRole = 'admin' | 'dispatcher' | 'logist';

export type LogistOrderReturnTarget = 'queue' | 'work';

export const getWorkspaceRootHref = (
  role: ManagementWorkspaceRole,
  tab?: LogistOrderReturnTarget,
) => (role === 'logist' && tab === 'work'
  ? '/(app)/logist?tab=work'
  : `/(app)/${role}`) as Href;

export const getOrderDetailHref = (
  role: ManagementWorkspaceRole,
  orderId: string,
  returnTarget?: LogistOrderReturnTarget,
) => (role === 'logist' && returnTarget
  ? `/(app)/logist/orders/${orderId}?returnTo=${returnTarget}`
  : `/(app)/${role}/orders/${orderId}`) as Href;

export const getOrderHistoryBackHref = (
  role: ManagementWorkspaceRole,
  orderId: string,
) => `/(app)/${role}/orders/${orderId}` as Href;

export const getDispatcherOrderEditFallbackHref = (orderId?: string) => orderId
  ? getOrderDetailHref('dispatcher', orderId)
  : getWorkspaceRootHref('dispatcher');

export const getLogistWizardFallbackHref = (
  step: 'conditions' | 'confirmation' | 'vehicles',
  orderId: string,
) => (step === 'conditions'
  ? getOrderDetailHref('logist', orderId)
  : step === 'vehicles'
    ? `/(app)/logist/orders/${orderId}/conditions`
    : `/(app)/logist/orders/${orderId}/vehicles`) as Href;

export const getLogistOrderReturnTarget = (
  value?: string | string[],
): LogistOrderReturnTarget | null => {
  const target = Array.isArray(value) ? value[0] : value;
  return target === 'queue' || target === 'work' ? target : null;
};
