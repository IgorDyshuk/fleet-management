import { useCallback, useState } from 'react';
import {
  filterAndSortOrders, formatDate, formatTime, getDispatcherAssignmentContext,
  getPrimarySynchronizedAttentionReason, getAttentionPresentation,
  isOrderOverdue, operationLabels, type OrderListItem,
} from './domain';
import { filters, type WorkspaceRoute, routeHash } from './workspaceRoute';
import type { DispatcherReadService } from './readOnlyOrders';
import { useResource } from './useResource';
import { DISPATCHER_POLL_INTERVAL_MS } from './polling';
import { Badge, Icon, OrderBadges, RoutePoint, StateCard } from './WorkspaceUI';

export function OrderList({ service, route, selectedId, navigate, refreshKey = 0 }: {
  service: DispatcherReadService; route: WorkspaceRoute; selectedId?: string; refreshKey?: number;
  navigate: (patch: Partial<WorkspaceRoute>, replace?: boolean) => void;
}) {
  const [revision, setRevision] = useState(0);
  const load = useCallback(async () => {
    const [orders, completed, cancelled] = await Promise.all([
      service.listOperationalOrders(),
      service.listTerminalOrdersPage({ status: 'completed', limit: 1 }).catch(() => null),
      service.listTerminalOrdersPage({ status: 'cancelled', limit: 1 }).catch(() => null),
    ]);
    return { orders, totalCount: completed && cancelled ? orders.length + completed.totalCount + cancelled.totalCount : null };
  }, [service]);
  const applyChanges = useCallback(async (current: { orders: OrderListItem[]; totalCount: number | null }, batch: import('@project-fleet/api-client').RealtimeBatch) => {
    const ids = [...new Set(batch.resources.filter((resource) => resource.kind === 'order').map((resource) => resource.id))];
    const changed = await Promise.all(ids.map((id) => service.getOrder(id)));
    const orders = new Map(current.orders.map((order) => [order.id, order]));
    let added = 0;
    for (const order of changed) {
      if (!orders.has(order.id) && order.status !== 'completed' && order.status !== 'cancelled') added++;
      if (order.status === 'completed' || order.status === 'cancelled') orders.delete(order.id);
      else orders.set(order.id, order);
    }
    return { orders: [...orders.values()], totalCount: current.totalCount === null ? null : current.totalCount + added };
  }, [service]);
  const result = useResource(`orders-${revision}-${refreshKey}`, load, DISPATCHER_POLL_INTERVAL_MS, route.page === 'orders', { apply: applyChanges });
  const retry = () => setRevision((value) => value + 1);
  const visible = filterAndSortOrders(result.data?.orders ?? [], route.filter, route.query);
  const archive = route.filter === 'completed' || route.filter === 'cancelled';
  const groups = [{ label: 'Активні', orders: visible }];
  return <section className="list-panel" aria-label="Список замовлень">
    <div className="list-tools">
      <div className="list-heading"><div><h2>Замовлення</h2><p>Усі замовлення</p></div></div>
      <div className="search-box"><Icon name="search" /><input aria-label="Пошук замовлень" placeholder="Номер, адреса або ім’я клієнта" value={route.query} onChange={(event) => navigate({ query: event.target.value, orderId: null }, true)} />{route.query && <button aria-label="Очистити пошук" onClick={() => navigate({ query: '', orderId: null }, true)}><Icon name="close" size={16} /></button>}</div>
      <div className="filter-list" role="group" aria-label="Фільтри статусу">{filters.map((filter) => <button key={filter.key} className={`filter-chip ${route.filter === filter.key ? 'active' : ''}`} aria-pressed={route.filter === filter.key} onClick={() => navigate({ filter: filter.key, orderId: null })}>{filter.label}</button>)}</div>
    </div>
    <div className={`order-scroll ${route.filter === 'all' ? 'grouped-orders' : ''}`} >
      {route.filter === 'all' && !route.query && result.status === 'success' && result.data.totalCount !== null && <p className="result-summary">{result.data.totalCount} замовлень загалом</p>}
      {result.refreshError != null && <p className="error-copy" role="status">Не вдалося оновити дані. Повторюємо автоматично…</p>}
      {!archive && result.status === 'loading' && <StateCard loading title="Завантажуємо замовлення…" />}
      {!archive && result.status === 'error' && <StateCard title="Не вдалося завантажити замовлення" text="Спробуйте повторити запит." retry={retry} />}
      {!archive && result.status === 'success' && groups.map((group) => <div key={group.label}>
        {route.filter === 'all' ? <div className="section-heading"><h3>{group.label} ({group.orders.length})</h3></div> : <p className="result-summary">Знайдено: {group.orders.length}</p>}
        {group.orders.length === 0 ? <StateCard title={route.query || route.filter !== 'all' ? 'Замовлень не знайдено' : 'Активних замовлень поки немає'} text="Спробуйте інший пошук або фільтр." /> : group.orders.map((order) => <OrderCard key={order.id} order={order} route={route} selected={selectedId === order.id} />)}
      </div>)}
      {(archive || route.filter === 'all') && <>
        {(route.filter === 'all' || route.filter === 'completed') && <ArchiveList key={`completed-${route.query}-${revision}`} status="completed" service={service} route={route} selectedId={selectedId} />}
        {(route.filter === 'all' || route.filter === 'cancelled') && <ArchiveList key={`cancelled-${route.query}-${revision}`} status="cancelled" service={service} route={route} selectedId={selectedId} />}
      </>}
    </div>
  </section>;
}
function ArchiveList({ status, service, route, selectedId }: {
  status: 'completed' | 'cancelled'; service: DispatcherReadService; route: WorkspaceRoute;
  selectedId?: string;
}) {
  const [revision, setRevision] = useState(0);
  const [extra, setExtra] = useState<OrderListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [pageError, setPageError] = useState(false);
  const preview = route.filter === 'all';
  const load = useCallback(() => service.listTerminalOrdersPage({ status, search: route.query, limit: 50 }), [service, status, route.query]);
  const result = useResource(`archive-${status}-${revision}`, load, DISPATCHER_POLL_INTERVAL_MS, route.page === 'orders');
  const [exhausted, setExhausted] = useState(false);
  const loadMore = async () => {
    if (pending || !result.data?.nextCursor || exhausted) return;
    setPending(true); setPageError(false);
    try {
      const page = await service.listTerminalOrdersPage({ status, search: route.query, limit: 50, cursor: cursor ?? result.data.nextCursor });
      setExtra((current) => [...current, ...page.items]);
      setCursor(page.nextCursor); setExhausted(!page.hasMore);
    } catch { setPageError(true); }
    finally { setPending(false); }
  };
  const orders = [...new Map([...(result.data?.items ?? []), ...extra].map((order) => [order.id, order])).values()];
  return <section className="archive-section" aria-label={status === 'completed' ? 'Завершені замовлення' : 'Скасовані замовлення'}>
    {preview ? <div className="section-heading"><h3>{status === 'completed' ? 'Завершені' : 'Скасовані'} ({result.data?.totalCount ?? '…'})</h3></div> : <p className="result-summary">Знайдено: {result.data?.totalCount ?? '…'}</p>}
    {result.refreshError != null && <p className="error-copy" role="status">Не вдалося оновити архів. Повторюємо автоматично…</p>}
    {result.status === 'loading' && <StateCard loading title="Завантажуємо архів…" />}
    {result.status === 'error' && <StateCard title="Не вдалося завантажити архів" retry={() => setRevision((value) => value + 1)} />}
    {result.status === 'success' && (orders.length ? orders.map((order) => <OrderCard key={order.id} order={order} route={route} selected={selectedId === order.id} />) : <p className="empty-archive">Замовлень не знайдено</p>)}
    {pageError && <p role="alert" className="error-copy">Не вдалося завантажити наступні записи. Спробуйте ще раз.</p>}
    {result.data?.hasMore && !exhausted && <button className="button secondary load-more" disabled={pending} onClick={() => void loadMore()}>{pending ? 'Завантажуємо…' : 'Завантажити ще'}</button>}
  </section>;
}
function OrderCard({ order, selected, route }: { order: OrderListItem; selected: boolean; route: WorkspaceRoute }) {
  const reason = getPrimarySynchronizedAttentionReason(order);
  const attention = reason ? getAttentionPresentation(reason) : null;
  const assignment = getDispatcherAssignmentContext(order);
  return <a className={`order-card ${selected ? 'selected' : ''}`} href={routeHash({ ...route, orderId: order.id, tab: 'details', page: 'orders' })} aria-current={selected ? 'true' : undefined}>
    <div className={`order-icon ${order.priority === 'urgent' ? 'urgent' : ''}`}><Icon name={order.status === 'completed' ? 'check' : order.status === 'cancelled' ? 'close' : order.priority === 'urgent' ? 'clock' : 'calendar'} /></div>
    <div className="order-card-main"><div className="order-card-top"><div className="order-card-identity"><strong>{order.orderNumber}</strong>
      <OrderBadges order={order} leading={attention ? <Badge tone="attention">{attention.shortLabel}</Badge> : undefined} />
      </div><div className={`order-schedule ${isOrderOverdue(order) ? 'overdue' : ''}`}><span>{formatDate(order.scheduledAt)}</span><b>{formatTime(order.scheduledAt)}</b>{isOrderOverdue(order) && <small>Прострочено</small>}</div></div>
      {assignment && <div className="assignment-context"><Icon name="car" size={15} /><span>{assignment}</span></div>}
      <div className="card-route"><RoutePoint address={order.pickupAddress} /><RoutePoint destination address={order.destinationAddress} /></div>
      <div className="operation-line"><Icon name="document" size={15} />{operationLabels[order.operationType]}</div>
    </div>
  </a>;
}
