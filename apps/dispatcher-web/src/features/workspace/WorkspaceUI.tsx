import type { CSSProperties, ReactNode } from 'react';
import {
  dispatcherBadgeColors, getDispatcherStatusLabel, getDispatcherStatusTone,
  classLabels, priorityLabels, type OrderListItem,
} from './domain';

const paths = {
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  orders: 'M8 6h12M8 12h12M8 18h12M3 6h.01M3 12h.01M3 18h.01',
  crown: 'M3 7 7 11l5-7 5 7 4-4-3 12H6ZM6 22h12',
  personFilled: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 7 0 0 1 16 0v2Z',
  logout: 'M13 4H4v16h9M10 12h12m-4-4 4 4-4 4',
  user: 'M20 21v-2a7 7 0 0 0-14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  clock: 'M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2',
  search: 'm21 21-4.5-4.5M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M20 7v5h-5M20 12a8 8 0 1 0-2 6M20 7l-4-3',
  history: 'M3 4v5h5M3 9a9 9 0 1 1 0 7M12 7v5l3 2',
  car: 'm5 6-2 6v7h3v-3h12v3h3v-7l-2-6ZM3 12h18M7 13v1M17 13v1',
  arrow: 'm9 5 7 7-7 7',
  back: 'm15 5-7 7 7 7',
  check: 'm5 12 4 4L19 6',
  close: 'm6 6 12 12M18 6 6 18',
  alertFilled: 'M10.3 3.8a2 2 0 0 1 3.4 0l8 14A2 2 0 0 1 20 21H4a2 2 0 0 1-1.7-3.2ZM11 8v6h2V8ZM13 17a1 1 0 1 0-2 0 1 1 0 0 0 2 0',
  alert: 'M12 8v5M12 17h.01M12 3 2 21h20Z',
  document: 'M14 2H4v20h16V8ZM14 2v6h6M8 13h8M8 17h6',
  edit: 'm16 3 5 5-12 12H4v-5ZM13 6l5 5',
  phone: 'M7 3H3c0 10 8 18 18 18v-4l-5-2-2 2a15 15 0 0 1-7-7l2-2Z',
  mail: 'M3 5h18v14H3ZM3 5l9 8 9-8',
  // Outlined web counterparts of the symbols used by mobile InfoRow.
  tag: 'M3 3h7l11 11-7 7L3 10ZM7 7h.01',
  scalemass: 'M9 7a3 3 0 1 1 6 0M7 8h10l3 13H4Z',
  banknote: 'M2 5h20v14H2ZM5 8h14v8H5ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  buildingColumns: 'M2 8 12 2l10 6ZM3 21h18M5 18V11M10 18V11M14 18V11M19 18V11',
  message: 'M21 11a9 8 0 0 1-9 8 12 12 0 0 1-4-.7L3 21l1.5-5A8 8 0 0 1 3 11a9 8 0 0 1 18 0',
  shieldCheck: 'M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6ZM8 12l3 3 5-6',
  documentPlus: 'M14 2H4v20h16V8ZM14 2v6h6M8 14h8M12 10v8',
  changeArrow: 'M4 12h16m-6-6 6 6-6 6',
  route: 'M7 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M21 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0M5 8v2c0 3 14 1 14 6',
  personCircle: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0M5 19v-1a7 5 0 0 1 14 0v1',
} as const;
export function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={(name === 'alertFilled' || name === 'personFilled') ? 'currentColor' : 'none'} fillRule="evenodd" stroke="currentColor" strokeWidth={(name === 'alertFilled' || name === 'personFilled') ? 0 : 1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
export function Badge({ children, tone = 'neutral' }: {
  children: ReactNode; tone?: keyof typeof dispatcherBadgeColors;
}) {
  const palette = dispatcherBadgeColors[tone];
  return <span className="badge" style={{ backgroundColor: palette.background, color: palette.foreground }}>{children}</span>;
}
export function OrderBadges({ order, leading }: { order: OrderListItem; leading?: ReactNode }) {
  return <div className="badges">
    {leading}
    <Badge tone={order.priority === 'urgent' ? 'danger' : 'info'}>{priorityLabels[order.priority]}</Badge>
    <Badge tone={order.serviceClass === 'vip' ? 'vip' : 'standard'}>{classLabels[order.serviceClass]}</Badge>
    <Badge tone={getDispatcherStatusTone(order.status)}>{getDispatcherStatusLabel(order)}</Badge>
  </div>;
}
export function StateCard({ title, text, loading, retry }: {
  title: string; text?: string; loading?: boolean; retry?: () => void;
}) {
  return <div className="state-card" role={retry ? 'alert' : 'status'}>
    <span className={`state-icon ${loading ? 'spinning' : ''}`}><Icon name={loading ? 'refresh' : retry ? 'alert' : 'orders'} size={26} /></span>
    <h3>{title}</h3>{text && <p>{text}</p>}
    {retry && <button className="button secondary" onClick={retry}>Спробувати ще раз</button>}
  </div>;
}
export function InfoCard({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return <section className={`info-card ${className}`}><h3>{title}</h3>{children}</section>;
}
export function InfoRow({ label, value, icon }: {
  label: string; value: ReactNode; icon?: keyof typeof paths;
}) {
  return <div className={`info-row ${icon ? 'has-icon' : ''}`}>
    {icon && <span className="info-row-icon"><Icon name={icon} size={17} /></span>}
    <dl className="info-row-content">
      <dt>{label}</dt>
      <dd>{value ?? 'Не вказано'}</dd>
    </dl>
  </div>;
}
export function RoutePoint({ destination, address, label }: { destination?: boolean; address: string; label?: string }) {
  return <div className={`route-point ${destination ? 'destination' : ''}`}><span className="route-dot" /><div>{label && <span className="field-label">{label}</span>}<span>{address}</span></div></div>;
}
export function Theme({ children, variables }: { children: ReactNode; variables: Record<string, string> }) {
  return <div className="dispatcher-app" style={variables as CSSProperties}>{children}</div>;
}
