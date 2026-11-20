import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ApiMode } from './config/runtime';
import { colors } from './features/workspace/domain';
import { createDispatcherServices } from './features/workspace/readOnlyOrders';
import { readRoute, routeHash, type WorkspaceRoute } from './features/workspace/workspaceRoute';
import { OrderList } from './features/workspace/OrderList';
import { OrderDetails } from './features/workspace/OrderDetails';
import { CreateOrderModal } from './features/workspace/CreateOrderModal';
import { Icon, InfoCard, InfoRow, StateCard, Theme } from './features/workspace/WorkspaceUI';

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};
const snapshot = () => window.location.hash;
const variables = Object.fromEntries(Object.entries(colors).map(([key, value]) => [`--fleet-${key}`, value]));

function App({ apiMode }: { apiMode: ApiMode }) {
  const hash = useSyncExternalStore(subscribe, snapshot);
  const route = readRoute(hash);
  const pagesRef = useRef<HTMLDivElement>(null);
  // A workspace switch moves its entire mounted subtree as one page. Settle
  // nested detail/history transitions before paint, rather than running two
  // horizontal transitions on the same content at once.
  useLayoutEffect(() => {
    const pages = pagesRef.current;
    if (!pages) return;
    pages.dataset.switching = 'true';
    const timer = window.setTimeout(() => { delete pages.dataset.switching; }, 360);
    return () => window.clearTimeout(timer);
  }, [route.page]);
  const services = useMemo(() => createDispatcherServices(), []);
  const service = services.read;
  const [creating, setCreating] = useState(false);
  const [createdRevision, setCreatedRevision] = useState(0);
  const navigate = (patch: Partial<WorkspaceRoute>, replace = false) => {
    const nextHash = routeHash({ ...route, ...patch });
    if (replace) {
      window.history.replaceState(null, '', nextHash);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } else {
      window.history.pushState(null, '', nextHash);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    }
  };
  // This stage deliberately has no authentication/HTTP composition. Never
  // silently show local orders as if they belonged to a server session.
  if (apiMode !== 'mock') return <Theme variables={variables}><main className="configuration-screen"><StateCard title="HTTP-кабінет ще не підключено" text="Для локального перегляду запустіть застосунок у режимі VITE_API_MODE=mock. У цьому етапі доступний лише перегляд тестових даних." /></main></Theme>;
  return <Theme variables={variables}>
    <a href="#workspace-main" className="skip-link" onClick={(event) => { event.preventDefault(); document.getElementById('workspace-main')?.focus(); }}>Перейти до вмісту</a>
    <header className="app-header"><a className="brand" href={routeHash({ ...route, page: 'orders' })}><span className="brand-symbol"><Icon name="orders" size={25} /></span><span>Project Fleet<small>Кабінет диспетчера</small></span></a>
      <nav className="workspace-nav" aria-label="Головна навігація"><a href={routeHash({ ...route, page: 'orders' })} aria-current={route.page === 'orders' ? 'page' : undefined}><Icon name="orders" size={19} />Замовлення</a><a href={routeHash({ ...route, page: 'account' })} aria-current={route.page === 'account' ? 'page' : undefined}><Icon name="user" size={19} />Акаунт</a></nav>
    </header>
    <div className="preview-banner"><span className="preview-label">MOCK</span><p>Тестові дані · локальні зміни · не надсилаються на backend</p></div>
    <main id="workspace-main" className={`workspace-main ${route.orderId ? 'has-selection' : ''}`} tabIndex={-1}>
      <div className="workspace-pages" ref={pagesRef}>
      <div className="workspace-page orders-workspace-page" data-active={route.page === 'orders'} aria-hidden={route.page !== 'orders'} inert={route.page !== 'orders'}>
        <div className="workspace-title"><div><h1>Замовлення</h1></div><div className="create-action"><button className="button primary" onClick={() => setCreating(true)}><Icon name="plus" />Нове замовлення</button></div></div>
        <div className="workspace-columns"><OrderList refreshKey={createdRevision} service={service} route={route} selectedId={route.orderId ?? undefined} navigate={navigate} /><section className="detail-panel" aria-label="Вибране замовлення" aria-live="polite">{route.orderId ? <OrderDetails key={route.orderId} id={route.orderId} service={service} editService={services.edit} onSaved={() => setCreatedRevision((value) => value + 1)} route={route} close={() => navigate({ orderId: null, tab: 'details' })} /> : <div className="detail-placeholder"><span className="placeholder-symbol"><Icon name="document" size={38} /></span><h2>Оберіть замовлення</h2><p>Відкрийте картку зі списку, щоб переглянути бланк, призначення та історію змін.</p><div className="placeholder-features"><span><Icon name="document" size={16} />Деталі бланка</span><span><Icon name="car" size={16} />Стан виконання</span><span><Icon name="history" size={16} />Історія змін</span></div></div>}</section></div>
      </div>
      <div className="workspace-page account-workspace-page" data-active={route.page === 'account'} aria-hidden={route.page !== 'account'} inert={route.page !== 'account'}>
      <div className="account-page"><div className="workspace-title"><div><h1>Акаунт</h1><p>Особиста інформація диспетчера</p></div></div><div className="account-profile"><span className="account-avatar"><Icon name="user" size={30} /></span><h2>Демонстраційний акаунт</h2><p>Диспетчер</p></div><InfoCard title="Контактні дані"><div className="info-list"><InfoRow label="Телефон" value="Не підключено" /><InfoRow label="Електронна пошта" value="Не підключено" /></div></InfoCard><p className="account-note">Це локальний перегляд без авторизації. Особисті дані та керування сесією з’являться після підключення входу.</p></div>
      </div>
      </div>
    </main>
    {creating && <CreateOrderModal service={services.create} onClose={() => setCreating(false)} onCreated={(order) => {
      setCreating(false);
      setCreatedRevision((value) => value + 1);
      navigate({ page: 'orders', orderId: order.id, tab: 'details', filter: 'all', query: '' });
    }} />}
  </Theme>;
}
export default App;
