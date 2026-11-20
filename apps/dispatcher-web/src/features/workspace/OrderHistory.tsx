import { useCallback, useState } from 'react';
import {
  dispatcherBadgeColors, formatTime, getHistoryDateLabel,
  getOrderHistoryEventTitle, getVisibleOrderHistoryChanges, presentOrderHistoryChange,
  getOrderHistoryTone, sortOrderHistoryNewestFirst,
  type OrderDetail, type OrderHistoryEntry,
} from './domain';
import type { DispatcherReadService } from './readOnlyOrders';
import { useResource } from './useResource';
import { DISPATCHER_POLL_INTERVAL_MS } from './polling';
import { PREVIEW_HISTORY_ORDER_ID } from './previewHistoryFixtures';
import { Badge, Icon, StateCard } from './WorkspaceUI';

export function OrderHistory({ order, service, active }: {
  order: OrderDetail; service: DispatcherReadService; active: boolean;
}) {
  const id = order.id;
  const [revision, setRevision] = useState(0);
  const load = useCallback(() => service.listOrderHistoryPage(id, { limit: 50 }), [service, id]);
  const result = useResource(`history-${id}-${revision}`, load, DISPATCHER_POLL_INTERVAL_MS, active);
  const [extra, setExtra] = useState<OrderHistoryEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [exhausted, setExhausted] = useState(false);
  const [pending, setPending] = useState(false);
  const [pageError, setPageError] = useState(false);
  const loadMore = async () => {
    if (pending || !result.data?.nextCursor || exhausted) return;
    setPending(true);
    setPageError(false);
    try {
      const page = await service.listOrderHistoryPage(id, { limit: 50, cursor: nextCursor ?? result.data.nextCursor });
      setExtra((items) => [...items, ...page.items]);
      setNextCursor(page.nextCursor);
      setExhausted(!page.hasMore);
    } catch { setPageError(true); }
    finally { setPending(false); }
  };
  // New polling responses take precedence over previously loaded older pages.
  const entries = sortOrderHistoryNewestFirst([
    ...new Map([...extra, ...(result.data?.items ?? [])].map((entry) => [entry.id, entry])).values(),
  ]);
  const vehicleLabels = Object.fromEntries(
    [order.assignedVehicle, order.completion?.vehicle].filter((vehicle) => vehicle != null)
      .map((vehicle) => [vehicle.id, {
        primary: vehicle.plateNumber || vehicle.boardNumber, secondary: vehicle.model,
      }]),
  );
  const hasMore = Boolean(result.data?.hasMore && !exhausted);
  return <section className="history-screen" aria-label="Історія змін замовлення">
    <section className="history-surface" aria-label="Події замовлення">
      <div className="history-info"><Icon name="shieldCheck" size={17} /><p>Усі зміни зберігаються в системі</p></div>
      {id === PREVIEW_HISTORY_ORDER_ID && <p className="history-demo-note">Демонстраційні приклади можливих подій для перевірки вигляду. Вони показують різні сценарії, а не послідовність виконання одного рейсу.</p>}
      {result.refreshError != null && <p className="error-copy" role="status">Не вдалося оновити історію. Повторюємо автоматично…</p>}
      {result.status === 'loading' && <StateCard loading title="Завантажуємо історію змін…" />}
      {result.status === 'error' && <StateCard title="Не вдалося завантажити історію змін" retry={() => setRevision((value) => value + 1)} />}
      {result.status === 'success' && entries.length === 0 && <StateCard title="Історія змін порожня" />}
      <ol className="history-timeline">
        {entries.map((entry) => {
          const palette = dispatcherBadgeColors[getOrderHistoryTone(entry)];
          const changes = getVisibleOrderHistoryChanges(entry)
            .map((change) => presentOrderHistoryChange(change, { vehicleLabels }))
            .filter((change) => change !== null);
          return <li className="timeline-event" key={entry.id}>
            <span className="timeline-dot" style={{ backgroundColor: palette.foreground }} aria-hidden="true" />
            <div className="timeline-date"><span>{getHistoryDateLabel(entry.occurredAt)}</span><time dateTime={entry.occurredAt}>{formatTime(entry.occurredAt)}</time></div>
            <article className="history-event-card">
              <div className="history-event-header">
                <span className="history-event-icon" style={{ backgroundColor: palette.background, color: palette.foreground }}><Icon name={entry.type === 'created' ? 'documentPlus' : 'edit'} size={17} /></span>
                <div className="history-event-copy"><h3>{getOrderHistoryEventTitle(entry)}</h3><p>{entry.actor.name}</p></div>
                {entry.versionAfter === (order.version ?? 1) && <Badge tone="info">Поточна версія</Badge>}
              </div>
              {entry.type === 'created' && <p className="history-creation">Початкові дані замовлення</p>}
              {changes.map((change, index) => <div className="history-change-block" key={`${entry.id}-${index}`}>
                <p className="history-change-label">Змінено поле «{change.label}»</p>
                <div className="history-change-values">
                  <div><span className="history-value-label">Було</span><strong>{change.before}</strong>{change.beforeSecondary && <small>{change.beforeSecondary}</small>}</div>
                  <Icon name="changeArrow" size={20} />
                  <div><span className="history-value-label">Стало</span><strong>{change.after}</strong>{change.afterSecondary && <small>{change.afterSecondary}</small>}</div>
                </div>
              </div>)}
            </article>
          </li>;
        })}
      </ol>
      {pageError && <p role="alert" className="error-copy">Не вдалося завантажити наступні зміни. Спробуйте ще раз.</p>}
      {hasMore && <button className="button secondary load-more" disabled={pending} onClick={() => void loadMore()}>{pending ? 'Завантажуємо наступні зміни…' : 'Завантажити ще'}</button>}
      {result.status === 'success' && entries.length > 0 && !hasMore && <p className="history-footer">Усі зміни замовлення збережено в історії.</p>}
    </section>
  </section>;
}
