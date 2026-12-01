import { useCallback, useEffect, useRef, useState } from 'react';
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
import { loadOperationalOrderList, sumOrderCounts, type ArchiveCounts, type ArchiveStatus } from './orderListSummary';
import { appendArchivePage, archiveNeedsRefresh, currentArchivePagination, patchOperationalOrders, readOrderChanges, type ArchivePagination } from './orderEventUpdates';

export function OrderList({ service, route, selectedId, navigate, refreshKey = 0 }: {
  service: DispatcherReadService; route: WorkspaceRoute; selectedId?: string; refreshKey?: number;
  navigate: (patch: Partial<WorkspaceRoute>, replace?: boolean) => void;
}) {
  const [revision, setRevision] = useState(0);
  const [archiveCounts, setArchiveCounts] = useState<{ service: DispatcherReadService; counts: ArchiveCounts }>({ service, counts: { completed: null, cancelled: null } });
  const onArchiveCount = useCallback((status: ArchiveStatus, count: number | null) => {
    setArchiveCounts(previous => {
      const counts = previous.service === service ? previous.counts : { completed: null, cancelled: null };
      if (previous.service === service && counts[status] === count) return previous;
      return { service, counts: { ...counts, [status]: count } };
    });
  }, [service]);
  const load = useCallback(() => loadOperationalOrderList(service), [service]);
  const applyChanges = useCallback(async (current: { orders: OrderListItem[] }, batch: import('@project-fleet/api-client').RealtimeBatch) => {
    return { orders: patchOperationalOrders(current.orders, await readOrderChanges(service, batch)) };
  }, [service]);
  const result = useResource(`orders-${revision}-${refreshKey}`, load, DISPATCHER_POLL_INTERVAL_MS, route.page === 'orders', { apply: applyChanges });
  const totalCount = sumOrderCounts(result.status === 'success' && result.refreshError == null ? result.data.orders.length : undefined,
    archiveCounts.service === service ? archiveCounts.counts : { completed: null, cancelled: null });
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
      {route.filter === 'all' && !route.query && totalCount !== null && <p className="result-summary">{totalCount} замовлень загалом</p>}
      {result.refreshError != null && <p className="error-copy" role="status">Не вдалося оновити дані. Повторюємо автоматично…</p>}
      {!archive && result.status === 'loading' && <StateCard loading title="Завантажуємо замовлення…" />}
      {!archive && result.status === 'error' && <StateCard title="Не вдалося завантажити замовлення" text="Спробуйте повторити запит." retry={retry} />}
      {!archive && result.status === 'success' && groups.map((group) => <div key={group.label}>
        {route.filter === 'all' ? <div className="section-heading"><h3>{group.label} ({group.orders.length})</h3></div> : <p className="result-summary">Знайдено: {group.orders.length}</p>}
        {group.orders.length === 0 ? <StateCard title={route.query || route.filter !== 'all' ? 'Замовлень не знайдено' : 'Активних замовлень поки немає'} text="Спробуйте інший пошук або фільтр." /> : group.orders.map((order) => <OrderCard key={order.id} order={order} route={route} selected={selectedId === order.id} />)}
      </div>)}
      {(archive || route.filter === 'all') && <>
        {(route.filter === 'all' || route.filter === 'completed') && <ArchiveList key={`completed-${route.query}-${revision}`} status="completed" service={service} route={route} selectedId={selectedId} onCount={onArchiveCount} />}
        {(route.filter === 'all' || route.filter === 'cancelled') && <ArchiveList key={`cancelled-${route.query}-${revision}`} status="cancelled" service={service} route={route} selectedId={selectedId} onCount={onArchiveCount} />}
      </>}
    </div>
  </section>;
}
function ArchiveList({ status, service, route, selectedId, onCount }: {
  status: ArchiveStatus; service: DispatcherReadService; route: WorkspaceRoute;
  selectedId?: string;
  onCount: (status: ArchiveStatus, count: number | null) => void;
}) {
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  const pendingPage = useRef(false);
  const [pagination, setPagination] = useState<ArchivePagination | null>(null);
  const [pending, setPending] = useState(false);
  const [pageErrorGeneration, setPageErrorGeneration] = useState<number | null>(null);
  const preview = route.filter === 'all';
  const load = useCallback(async () => {
    const currentGeneration = ++generation.current;
    const page = await service.listTerminalOrdersPage({ status, search: route.query, limit: 50 });
    return { ...page, generation: currentGeneration };
  }, [service, status, route.query]);
  const loadedExtra = useRef<ArchivePagination | null>(null);
  const applyChanges = useCallback(async (current: Awaited<ReturnType<typeof load>>, batch: import('@project-fleet/api-client').RealtimeBatch) => {
    const changes = await readOrderChanges(service, batch);
    const extraItems = currentArchivePagination(current.generation, loadedExtra.current)?.items ?? [];
    return archiveNeedsRefresh(status, [...current.items, ...extraItems], changes) ? load() : current;
  }, [service, status, load]);
  const result = useResource(`archive-${status}-${revision}`, load, DISPATCHER_POLL_INTERVAL_MS, route.page === 'orders', { apply: applyChanges });
  const count = !route.query && result.status === 'success' && result.refreshError == null ? result.data.totalCount : null;
  useEffect(() => {
    onCount(status, count);
    return () => onCount(status, null);
  }, [onCount, status, count]);
  const extra = currentArchivePagination(result.data?.generation, pagination);
  useEffect(() => { loadedExtra.current = pagination; }, [pagination]);
  const nextCursor = extra ? extra.nextCursor : result.data?.nextCursor;
  const hasMore = extra ? extra.hasMore : result.data?.hasMore;
  const loadMore = async () => {
    if (pendingPage.current || !result.data || !nextCursor || !hasMore) return;
    const currentGeneration = result.data.generation;
    if (generation.current !== currentGeneration) return;
    pendingPage.current = true;
    setPending(true); setPageErrorGeneration(null);
    try {
      const page = await service.listTerminalOrdersPage({ status, search: route.query, limit: 50, cursor: nextCursor });
      const activeGeneration = generation.current;
      if (activeGeneration !== currentGeneration) return;
      setPagination(current => appendArchivePage(current, page, currentGeneration, activeGeneration));
    } catch { if (generation.current === currentGeneration) setPageErrorGeneration(currentGeneration); }
    finally { pendingPage.current = false; setPending(false); }
  };
  const orders = [...new Map([...(result.data?.items ?? []), ...(extra?.items ?? [])].map((order) => [order.id, order])).values()];
  return <section className="archive-section" aria-label={status === 'completed' ? 'Завершені замовлення' : 'Скасовані замовлення'}>
    {preview ? <div className="section-heading"><h3>{status === 'completed' ? 'Завершені' : 'Скасовані'} ({result.data?.totalCount ?? '…'})</h3></div> : <p className="result-summary">Знайдено: {result.data?.totalCount ?? '…'}</p>}
    {result.refreshError != null && <p className="error-copy" role="status">Не вдалося оновити архів. Повторюємо автоматично…</p>}
    {result.status === 'loading' && <StateCard loading title="Завантажуємо архів…" />}
    {result.status === 'error' && <StateCard title="Не вдалося завантажити архів" retry={() => setRevision((value) => value + 1)} />}
    {result.status === 'success' && (orders.length ? orders.map((order) => <OrderCard key={order.id} order={order} route={route} selected={selectedId === order.id} />) : <p className="empty-archive">Замовлень не знайдено</p>)}
    {pageErrorGeneration !== null && pageErrorGeneration === result.data?.generation && <p role="alert" className="error-copy">Не вдалося завантажити наступні записи. Спробуйте ще раз.</p>}
    {hasMore && <button className="button secondary load-more" disabled={pending} onClick={() => void loadMore()}>{pending ? 'Завантажуємо…' : 'Завантажити ще'}</button>}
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
