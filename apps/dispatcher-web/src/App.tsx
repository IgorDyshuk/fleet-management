import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getAuthUserDisplayName, type AuthSessionUser } from '@project-fleet/shared';
import { LoginPage } from './features/workspace/LoginPage';
import { createPreviewSession } from './features/workspace/previewSession';
import brandLogo from '../../fleet-mobile/assets/images/rip-brand.png';
import type { ApiMode } from './config/runtime';
import { colors } from './features/workspace/domain';
import { createDispatcherServices } from './features/workspace/readOnlyOrders';
import { readRoute, routeHash, type WorkspaceRoute } from './features/workspace/workspaceRoute';
import { OrderList } from './features/workspace/OrderList';
import { OrderDetails } from './features/workspace/OrderDetails';
import { DispatcherNotifications } from './features/workspace/DispatcherNotifications';
import { DispatcherNotificationObserver } from './features/workspace/notificationObserver';
import { AccountPage } from './features/workspace/AccountPage';
import { CreateOrderModal } from './features/workspace/CreateOrderModal';
import { Icon, StateCard, Theme } from './features/workspace/WorkspaceUI';

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};
const snapshot = () => window.location.hash;
const variables = Object.fromEntries(Object.entries(colors).map(([key, value]) => [`--fleet-${key}`, value]));

function App({ apiMode }: { apiMode: ApiMode }) {
  const session = useMemo(() => createPreviewSession(), []);
  const [user, setUser] = useState<AuthSessionUser | null>(null);
  if (apiMode !== 'mock') return <Theme variables={variables}><main className="configuration-screen"><StateCard title="HTTP-кабінет ще не підключено" text="Для локального перегляду запустіть застосунок у режимі VITE_API_MODE=mock." /></main></Theme>;
  if (!user) return <Theme variables={variables}><LoginPage session={session} onSignedIn={setUser} /></Theme>;
  return <Workspace user={user} onSignOut={() => {
    void session.signOut().then(() => {
      window.history.replaceState(null, '', '#/orders');
      setUser(null);
    });
  }} />;
}

function Workspace({ user, onSignOut }: { user: AuthSessionUser; onSignOut: () => void }) {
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
  const observer = useMemo(() => new DispatcherNotificationObserver(), []);
  const services = useMemo(() => {
    const services = createDispatcherServices({ id: user.id, name: getAuthUserDisplayName(user), role: 'dispatcher' });
    // Advance the notification baseline on our commands before polling sees them.
    const createOrder = services.create.createOrder;
    const updateOrder = services.edit.updateOrder;
    services.create.createOrder = async (input) => { const order = await createOrder(input); observer.acknowledge(order); return order; };
    services.edit.updateOrder = async (id, input) => { const order = await updateOrder(id, input); observer.acknowledge(order); return order; };
    return services;
  }, [user, observer]);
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
  return <Theme variables={variables}>
    <a href="#workspace-main" className="skip-link" onClick={(event) => { event.preventDefault(); document.getElementById('workspace-main')?.focus(); }}>Перейти до вмісту</a>
    <header className="app-header"><a className="brand" href={routeHash({ ...route, page: 'orders' })}><img className="header-brand-logo" src={brandLogo} alt="R.I.P IN EDEM" /><small>Кабінет диспетчера</small></a>
      <nav className="workspace-nav" aria-label="Головна навігація"><a href={routeHash({ ...route, page: 'orders' })} aria-current={route.page === 'orders' ? 'page' : undefined}><Icon name="orders" size={19} />Замовлення</a><a href={routeHash({ ...route, page: 'account' })} aria-current={route.page === 'account' ? 'page' : undefined}><Icon name="user" size={19} />Акаунт</a></nav>
    </header>
    <div className="preview-banner"><span className="preview-label">MOCK</span><p>Тестові дані · локальні зміни · не надсилаються на backend</p><DispatcherNotifications service={service} observer={observer} openOrder={(id) => navigate({ page: 'orders', orderId: id, tab: 'details', filter: 'all', query: '' })} /></div>
    <main id="workspace-main" className={`workspace-main ${route.orderId ? 'has-selection' : ''}`} tabIndex={-1}>
      <div className="workspace-pages" ref={pagesRef}>
      <div className="workspace-page orders-workspace-page" data-active={route.page === 'orders'} aria-hidden={route.page !== 'orders'} inert={route.page !== 'orders'}>
        <div className="workspace-title"><div><h1>Замовлення</h1></div><div className="create-action"><button className="button primary" onClick={() => setCreating(true)}><Icon name="plus" />Нове замовлення</button></div></div>
        <div className="workspace-columns"><OrderList refreshKey={createdRevision} service={service} route={route} selectedId={route.orderId ?? undefined} navigate={navigate} /><section className="detail-panel" aria-label="Вибране замовлення" aria-live="polite">{route.orderId ? <OrderDetails key={route.orderId} id={route.orderId} service={service} editService={services.edit} onSaved={() => setCreatedRevision((value) => value + 1)} route={route} close={() => navigate({ orderId: null, tab: 'details' })} /> : <div className="detail-placeholder"><span className="placeholder-symbol"><Icon name="document" size={38} /></span><h2>Оберіть замовлення</h2><p>Відкрийте картку зі списку, щоб переглянути бланк, призначення та історію змін.</p><div className="placeholder-features"><span><Icon name="document" size={16} />Деталі бланка</span><span><Icon name="car" size={16} />Стан виконання</span><span><Icon name="history" size={16} />Історія змін</span></div></div>}</section></div>
      </div>
      <div className="workspace-page account-workspace-page" data-active={route.page === 'account'} aria-hidden={route.page !== 'account'} inert={route.page !== 'account'}>
      <AccountPage user={user} onSignOut={onSignOut} />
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
