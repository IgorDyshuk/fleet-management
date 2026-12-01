import { useCallback, useState } from 'react';
import {
  formatDate, formatDateTime, formatExecutionInterval, formatMoney, formatPhone,
  operationLabels, getSynchronizedActiveAttentionReasons,
  buildLogistAssignedBoardContext,
} from './domain';
import type { DispatcherReadService, DispatcherEditService } from './readOnlyOrders';
import { routeHash, type WorkspaceRoute } from './workspaceRoute';
import { useResource } from './useResource';
import { DISPATCHER_POLL_INTERVAL_MS } from './polling';
import { AttentionNotice } from './AttentionNotice';
import { OrderEditForm } from './CreateOrderModal';
import { OrderHistory } from './OrderHistory';
import { Icon, InfoCard, InfoRow, OrderBadges, RoutePoint, StateCard } from './WorkspaceUI';
import { readChangedOrder } from './orderEventUpdates';

export function OrderDetails({ id, service, editService, route, close, onSaved }: {
  id: string; service: DispatcherReadService; editService: DispatcherEditService; route: WorkspaceRoute; close: () => void; onSaved: () => void;
}) {
  const [revision, setRevision] = useState(0);
  const load = useCallback(() => service.getOrder(id), [service, id]);
  const applyChanges = useCallback(async (current: Awaited<ReturnType<typeof load>>, batch: import('@project-fleet/api-client').RealtimeBatch) => {
    const changed = await readChangedOrder(service, batch, id);
    return changed.version !== undefined && current.version !== undefined && changed.version < current.version ? current : changed;
  }, [service, id]);
  const result = useResource(`detail-${id}-${revision}`, load, DISPATCHER_POLL_INTERVAL_MS, route.page === 'orders', { id, apply: applyChanges });
  if (result.status === 'loading') return <div className="detail-body"><StateCard loading title="Завантажуємо замовлення…" /></div>;
  if (result.status === 'error') {
    const notFound = (result.error as { code?: string })?.code === 'ORDER_NOT_FOUND';
    return <div className="detail-body"><StateCard title={notFound ? 'Замовлення не знайдено' : 'Не вдалося завантажити замовлення'} text={notFound ? 'Перевірте посилання або оберіть інше замовлення.' : 'Спробуйте повторити запит.'} retry={notFound ? undefined : () => setRevision((value) => value + 1)} /><button className="button secondary" onClick={close}>До списку замовлень</button></div>;
  }
  const order = result.data;
  const attentionReasons = getSynchronizedActiveAttentionReasons(order);
  const assignedBoard = buildLogistAssignedBoardContext(order);
  const isCompleted = order.status === 'completed';
  return <>
    <header className="detail-heading"><div className="detail-heading-line"><span className="eyebrow">Замовлення</span><button className="icon-button mobile-back" aria-label="Повернутися до списку" onClick={close}><Icon name="back" /></button></div>
      <div className="detail-title"><h2>{order.orderNumber}</h2></div>
      <OrderBadges order={order} /><p className="created-line">Створено {formatDateTime(order.createdAt)}{order.dispatcherName && ` · Диспетчер: ${order.dispatcherName}`}</p>
      <nav className="detail-tabs" aria-label="Розділи замовлення"><a href={routeHash({ ...route, orderId: id, tab: 'details' })} aria-current={route.tab === 'details' ? 'page' : undefined}><Icon name="document" size={17} />Деталі</a><a href={routeHash({ ...route, orderId: id, tab: 'history' })} aria-current={route.tab === 'history' ? 'page' : undefined}><Icon name="history" size={17} />Історія змін</a><a href={routeHash({ ...route, orderId: id, tab: 'edit' })} aria-current={route.tab === 'edit' ? 'page' : undefined}><Icon name="edit" size={17} />Редагування</a></nav>
    </header>
    <div className="detail-body">
      {result.refreshError != null && <p className="error-copy" role="status">Не вдалося оновити замовлення. Повторюємо автоматично…</p>}
      <div className="order-pages" data-tab={route.tab}>
      <div className="order-page details-page" data-active={route.tab === 'details'} aria-hidden={route.tab !== 'details'} inert={route.tab !== 'details'}>
        <AttentionNotice reasons={attentionReasons} />
        <div className="detail-grid">
          <InfoCard title="Інформація про замовлення"><div className="info-list"><InfoRow icon="calendar" label="Дата виконання" value={formatDate(order.scheduledAt)} /><InfoRow icon="clock" label="Час виконання" value={formatExecutionInterval(order.scheduledAt, order.scheduledEndAt)} /><InfoRow icon="tag" label="Тип операції" value={operationLabels[order.operationType]} /></div></InfoCard>
          <InfoCard title="Клієнт"><div className="info-list"><InfoRow icon="user" label="Ім’я замовника" value={order.customerName} /><InfoRow icon="phone" label="Телефон" value={order.customerPhone ? <a href={`tel:${order.customerPhone}`}>{formatPhone(order.customerPhone)}</a> : null} /></div></InfoCard>
          <InfoCard title="Маршрут" className="full-width"><div className="detail-route"><RoutePoint label="Адреса подачі" address={order.pickupAddress} /><RoutePoint destination label="Адреса доставки" address={order.destinationAddress} /></div></InfoCard>
          <InfoCard title="Деталі замовлення"><div className="info-list"><InfoRow icon="scalemass" label="Вага покійного, кг" value={order.deceasedWeightKg == null ? null : `${order.deceasedWeightKg} кг`} /><InfoRow icon="banknote" label="Ціна для клієнта, грн" value={formatMoney(order.clientPriceMinor)} />{order.financialPlan && <><InfoRow icon="banknote" label="Планова виплата виконавцю, грн" value={formatMoney(order.financialPlan.plannedExecutorPaymentMinor)} /><InfoRow icon="buildingColumns" label="Залишок компанії, грн" value={formatMoney(order.financialPlan.companyRemainderMinor)} /></>}<InfoRow icon="message" label="Коментар" value={<span className="order-comment">{order.dispatcherComment || 'Не вказано'}</span>} /></div></InfoCard>
          <InfoCard title={isCompleted ? 'Виконання замовлення' : 'Призначення та виконання'}>
            <div className="info-list">
              {assignedBoard ? <>
                <InfoRow icon="car" label={isCompleted ? 'Борт виконання' : 'Призначений борт'} value={<span>{assignedBoard.boardName}<span className="board-identity">{assignedBoard.boardIdentity}</span></span>} />
                <InfoRow icon="personCircle" label={isCompleted ? 'Виконавець' : 'Поточний водій'} value={assignedBoard.driverName} />
                <InfoRow icon="route" label="Етап виконання" value={assignedBoard.executionStage} />
              </> : <InfoRow icon="car" label="Призначений борт" value="Борт не призначено" />}
            </div>
          </InfoCard>
        </div>
      </div>
    <div className="order-page history-page" data-active={route.tab === 'history'} aria-hidden={route.tab !== 'history'} inert={route.tab !== 'history'}>
        <OrderHistory key={`${id}-${revision}`} order={order} service={service} active={route.page === 'orders' && route.tab === 'history'} />
      </div>
      <div className="order-page edit-page" data-active={route.tab === 'edit'} aria-hidden={route.tab !== 'edit'} inert={route.tab !== 'edit'}>
        {route.page === 'orders' && route.tab === 'edit' && <OrderEditForm key={id} service={editService} order={order} onClose={() => { window.location.hash = routeHash({ ...route, tab: 'details' }); }} onSaved={() => {
          setRevision((value) => value + 1);
          onSaved();
          window.location.hash = routeHash({ ...route, tab: 'details' });
        }} />}
      </div>
      </div>
    </div>
  </>;
}
