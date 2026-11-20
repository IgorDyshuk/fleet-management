import { useEffect, useRef, useState } from 'react';
import { DispatcherNotificationObserver, InAppNotificationQueue, isSameNotificationIncident, notificationOrderId, type InAppNotification } from './notificationObserver';
import { createNotificationExample, notificationExamples, type NotificationExample } from './notificationExamples';
import { createPreviewOrderFixtures } from './previewOrderFixtures';
import { startPolling, DISPATCHER_POLL_INTERVAL_MS } from './polling';
import type { DispatcherReadService } from './readOnlyOrders';
import { Icon } from './WorkspaceUI';

export function DispatcherNotifications({ service, observer, openOrder }: {
  service: DispatcherReadService; observer: DispatcherNotificationObserver; openOrder: (id: string | null) => void;
}) {
  const [queue] = useState(() => new InAppNotificationQueue());
  const [active, setActive] = useState<InAppNotification | null>(null);
  const [closing, setClosing] = useState(false);
  const [example, setExample] = useState<NotificationExample>('assigned');
  const destination = useRef<InAppNotification | null>(null);
  const openOrderRef = useRef(openOrder);
  useEffect(() => { openOrderRef.current = openOrder; }, [openOrder]);
  useEffect(() => {
    const pending = new Map<string, { notification: InAppNotification; timer: ReturnType<typeof setTimeout> }>();
    const delivered = new Map<string, { aggregation: NonNullable<InAppNotification['aggregation']>; at: number }>();
    const secondaryTimers = new Set<ReturnType<typeof setTimeout>>();
    const publish = (notification: InAppNotification) => {
      const previousId = queue.getActive()?.id;
      if (queue.publish(notification) && previousId !== queue.getActive()?.id) {
        destination.current = null; setClosing(false); setActive(queue.getActive());
      }
    };
    const receive = (notification: InAppNotification) => {
      const aggregation = notification.aggregation;
      if (!aggregation) {
        if (notification.presentationPriority === 'secondary') {
          const timer = setTimeout(() => { secondaryTimers.delete(timer); publish(notification); }, 4_000);
          secondaryTimers.add(timer);
        } else publish(notification);
        return;
      }
      const receipt = delivered.get(aggregation.key);
      if (receipt && Date.now() - receipt.at < 30_000 && isSameNotificationIncident(receipt.aggregation, aggregation)) return;
      const previous = pending.get(aggregation.key);
      if (previous && !isSameNotificationIncident(previous.notification.aggregation!, aggregation)) {
        clearTimeout(previous.timer); publish(previous.notification); pending.delete(aggregation.key);
      }
      const current = pending.get(aggregation.key);
      if (current) clearTimeout(current.timer);
      const selected = current && current.notification.aggregation!.affectedOrderCount > aggregation.affectedOrderCount
        ? current.notification : notification;
      pending.set(aggregation.key, { notification: selected, timer: setTimeout(() => {
        pending.delete(aggregation.key);
        delivered.set(aggregation.key, { aggregation: selected.aggregation!, at: Date.now() });
        publish(selected);
      }, 3_000) });
    };
    const polling = startPolling({
      load: async () => {
        const orders = await service.listOperationalOrders();
        const ids = new Set(orders.map((order) => order.id));
        // Orders leaving the operational list may have completed or been cancelled.
        // Keep their terminal snapshots to avoid replaying them on the next poll.
        const missing = await Promise.all(observer.knownOrders().filter((order) => !ids.has(order.id)).map((order) =>
          order.status === 'completed' || order.status === 'cancelled' ? order : service.getOrder(order.id)));
        return [...orders, ...missing];
      },
      onSuccess: (orders) => {
        for (const notification of observer.observe(orders)) {
          // A request may finish after visibilitychange cleared presentation.
          if (document.visibilityState === 'hidden') queue.remember(notification.id);
          else receive(notification);
        }
      },
      onError: () => { /* The poller retries with mobile backoff; no duplicate generic alert. */ },
      intervalMs: DISPATCHER_POLL_INTERVAL_MS, visible: () => document.visibilityState !== 'hidden',
    });
    const clearPresentation = () => {
      for (const item of pending.values()) { clearTimeout(item.timer); queue.remember(item.notification.id); }
      pending.clear();
      for (const timer of secondaryTimers) clearTimeout(timer);
      secondaryTimers.clear(); queue.clearPresentation(); destination.current = null;
      setActive(null); setClosing(false);
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') { polling.pause(); clearPresentation(); }
      else polling.refresh();
    };
    document.addEventListener('visibilitychange', visibility);
    return () => { polling.stop(); document.removeEventListener('visibilitychange', visibility);
      for (const item of pending.values()) clearTimeout(item.timer);
      for (const timer of secondaryTimers) clearTimeout(timer);
    };
  }, [service, observer, queue]);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setClosing(true), 8_000);
    return () => clearTimeout(timer);
  }, [active]);
  useEffect(() => {
    if (!closing || !active) return;
    const timer = setTimeout(() => {
      const target = destination.current;
      destination.current = null;
      queue.dismiss(active.id); setActive(queue.getActive()); setClosing(false);
      if (target) openOrderRef.current(notificationOrderId(target));
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180);
    return () => clearTimeout(timer);
  }, [closing, active, queue]);
  const preview = () => {
    const fixtures = createPreviewOrderFixtures();
    const source = fixtures.find((order) => order.status === 'waiting_logist' || order.status === 'created')!;
    const board = fixtures.find((order) => order.assignment && order.assignedVehicle && order.id !== source.id)!;
    queue.clearPresentation(); destination.current = null;
    for (const notification of createNotificationExample(example, source, board)) {
      queue.publish({ ...notification, id: `preview:${crypto.randomUUID()}` });
    }
    setClosing(false); setActive(queue.getActive());
  };
  return <>
    <div className="notification-preview-controls"><label className="sr-only" htmlFor="notification-example">Приклад сповіщення</label>
      <select id="notification-example" value={example} onChange={(event) => setExample(event.target.value as NotificationExample)}>
        {notificationExamples.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select><button type="button" className="notification-test-trigger" onClick={preview}><Icon name="bell" size={15} />Показати</button></div>
    {active && <aside key={active.id} className="in-app-notification" data-tone={active.priority} data-closing={closing}
      role={active.priority === 'critical' ? 'alert' : 'status'} aria-live={active.priority === 'critical' ? 'assertive' : 'polite'} aria-atomic="true">
      <span className="notification-tone-icon" aria-hidden="true">{active.priority === 'normal' ? 'i' : '!'}</span>
      <button type="button" className="notification-copy notification-open" aria-label={active.target?.accessibilityLabel} disabled={!active.target}
        onClick={() => { destination.current = active; setClosing(true); }}><strong>{active.title}</strong><p>{active.message.replace(/(Борт|борт)\s+Борт\s/gu, '$1 ')}</p></button>
      <button type="button" className="notification-close" aria-label="Закрити повідомлення" onClick={() => { destination.current = null; setClosing(true); }}><Icon name="close" size={16} /></button>
    </aside>}
  </>;
}
