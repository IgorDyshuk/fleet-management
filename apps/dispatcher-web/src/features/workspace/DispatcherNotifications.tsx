import { useContext, useEffect, useRef, useState } from 'react';
import { DispatcherNotificationObserver, InAppNotificationQueue, isSameNotificationIncident, notificationOrderId, type InAppNotification } from './notificationObserver';
import { startPolling, DISPATCHER_POLL_INTERVAL_MS } from './polling';
import type { DispatcherReadService } from './readOnlyOrders';
import { RealtimeContext } from './RealtimeContext';
import { Icon } from './WorkspaceUI';

export function DispatcherNotifications({ service, observer, openOrder }: {
  service: DispatcherReadService; observer: DispatcherNotificationObserver; openOrder: (id: string | null) => void;
}) {
  const realtime = useContext(RealtimeContext);
  const [queue] = useState(() => new InAppNotificationQueue());
  const [active, setActive] = useState<InAppNotification | null>(null);
  const [closing, setClosing] = useState(false);
  const destination = useRef<InAppNotification | null>(null);
  const openOrderRef = useRef(openOrder);
  useEffect(() => { openOrderRef.current = openOrder; }, [openOrder]);
  useEffect(() => {
    let mounted = true;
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
    const load = async () => {
        const orders = await service.listOperationalOrders();
        const ids = new Set(orders.map((order) => order.id));
        // Orders leaving the operational list may have completed or been cancelled.
        // Keep their terminal snapshots to avoid replaying them on the next poll.
        const missing = await Promise.all(observer.knownOrders().filter((order) => !ids.has(order.id)).map((order) =>
          order.status === 'completed' || order.status === 'cancelled' ? order : service.getOrder(order.id)));
        return [...orders, ...missing];
    };
    const accept = (orders: Awaited<ReturnType<typeof load>>) => {
      if (!mounted || document.visibilityState === 'hidden') return;
        for (const notification of observer.observe(orders)) receive(notification);
    };
    const polling = startPolling({
      load,
      onSuccess: (orders) => {
        for (const notification of observer.observe(orders)) {
          // A request may finish after visibilitychange cleared presentation.
          if (document.visibilityState === 'hidden') queue.remember(notification.id);
          else receive(notification);
        }
      },
      onError: () => { /* The poller retries with mobile backoff; no duplicate generic alert. */ },
      intervalMs: realtime ? 0 : DISPATCHER_POLL_INTERVAL_MS, visible: () => document.visibilityState !== 'hidden',
    });
    const unsubscribe = realtime?.subscribe(async (batch) => {
      if (document.visibilityState === 'hidden') return;
      if (batch.resync) { accept(await load()); return; }
      const ids = [...new Set(batch.resources.filter((resource) => resource.kind === 'order').map((resource) => resource.id))];
      if (!ids.length) return;
      const changed = await Promise.all(ids.map((id) => service.getOrder(id)));
      const next = new Map(observer.knownOrders().map((order) => [order.id, order]));
      for (const order of changed) next.set(order.id, order);
      accept([...next.values()]);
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
      else if (!realtime) polling.refresh();
    };
    document.addEventListener('visibilitychange', visibility);
    return () => { mounted = false; unsubscribe?.(); polling.stop(); document.removeEventListener('visibilitychange', visibility);
      for (const item of pending.values()) clearTimeout(item.timer);
      for (const timer of secondaryTimers) clearTimeout(timer);
    };
  }, [service, observer, queue, realtime]);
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
  return <>
    {active && <aside key={active.id} className="in-app-notification" data-tone={active.priority} data-closing={closing}
      role={active.priority === 'critical' ? 'alert' : 'status'} aria-live={active.priority === 'critical' ? 'assertive' : 'polite'} aria-atomic="true">
      <span className="notification-tone-icon" aria-hidden="true">{active.priority === 'normal' ? 'i' : '!'}</span>
      <button type="button" className="notification-copy notification-open" aria-label={active.target?.accessibilityLabel} disabled={!active.target}
        onClick={() => { destination.current = active; setClosing(true); }}><strong>{active.title}</strong><p>{active.message.replace(/(Борт|борт)\s+Борт\s/gu, '$1 ')}</p></button>
      <button type="button" className="notification-close" aria-label="Закрити повідомлення" onClick={() => { destination.current = null; setClosing(true); }}><Icon name="close" size={16} /></button>
    </aside>}
  </>;
}
