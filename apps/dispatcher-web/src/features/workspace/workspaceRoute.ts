import type { DispatcherStatusFilter } from './domain';

export const filters: readonly { key: DispatcherStatusFilter; label: string }[] = [
  { key: 'all', label: 'Усі' },
  { key: 'waiting', label: 'Очікують' },
  { key: 'assigned', label: 'Призначені' },
  { key: 'in_progress', label: 'Виконуються' },
  { key: 'completed', label: 'Завершені' },
  { key: 'cancelled', label: 'Скасовані' },
];
export interface WorkspaceRoute {
  page: 'orders' | 'account';
  orderId: string | null;
  filter: DispatcherStatusFilter;
  query: string;
  tab: 'details' | 'history' | 'edit';
}
export function readRoute(hash: string): WorkspaceRoute {
  const [path, search = ''] = hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(search);
  const filter = params.get('filter');
  return {
    page: path === '/account' ? 'account' : 'orders',
    orderId: params.get('order') || null,
    filter: filters.find((item) => item.key === filter)?.key ?? 'all',
    query: params.get('q') ?? '',
    tab: params.get('tab') === 'edit' ? 'edit' : params.get('tab') === 'history' ? 'history' : 'details',
  };
}
export function routeHash(route: WorkspaceRoute): string {
  const params = new URLSearchParams();
  if (route.orderId) params.set('order', route.orderId);
  if (route.filter !== 'all') params.set('filter', route.filter);
  if (route.query) params.set('q', route.query);
  if (route.tab !== 'details') params.set('tab', route.tab);
  const search = params.toString();
  return `#/${route.page}${search ? `?${search}` : ''}`;
}
