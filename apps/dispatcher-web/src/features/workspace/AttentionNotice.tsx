import { getAttentionChangedFieldsText, getAttentionPresentation, type OrderAttentionReason } from './domain';
import { Icon } from './WorkspaceUI';

export function AttentionNotice({ reasons }: { reasons: readonly OrderAttentionReason[] }) {
  if (!reasons.length) return null;
  const items = reasons.map((reason) => ({ reason, presentation: getAttentionPresentation(reason) }));
  const special = items.findIndex(({ presentation }) => presentation.urgentDriverRejection || presentation.resourceUnavailable);
  const ordered = special < 0 ? items : [items[special], ...items.filter((_, index) => index !== special)];
  return <div className="attention-notice" role="note" aria-label="Потребує уваги">
    {special < 0 && <div className="attention-notice-heading"><Icon name="alertFilled" size={18} /><span>Потребує уваги</span></div>}
    {ordered.map(({ reason, presentation }, index) => {
      const rejection = presentation.urgentDriverRejection;
      const resource = presentation.resourceUnavailable;
      if (rejection || resource) return <div className="attention-special" key={`${reason.code}-${index}`}>
        <strong className="attention-special-title">{presentation.title}</strong>
        <p className="attention-special-description">{resource?.description ?? presentation.description}</p>
        <hr />
        <p className="attention-section-label">{resource ? resource.breakdownReason ? 'Недоступний борт на момент поломки' : 'Недоступний борт' : 'Попереднє призначення'}</p>
        <NoticeRow label="Борт" value={resource?.vehicle.name ?? rejection?.vehicle.name ?? 'Не вказано'} />
        {rejection && <NoticeRow label="Водій" value={rejection.driverName ?? 'Не вказано'} />}
        {resource?.driverName && <NoticeRow label="Водій зміни" value={resource.driverName} />}
        {rejection && <p className="attention-special-reason">Причина відмови: <b>{rejection.reason}</b></p>}
        {resource?.breakdownReason && <p className="attention-special-reason">Причина несправності: <b>{resource.breakdownReason}</b></p>}
        {index < ordered.length - 1 && <hr />}
      </div>;
      const vehicle = presentation.rejectedVehicle;
      const board = vehicle ? [vehicle.boardNumber, vehicle.model].filter(Boolean).join(' · ') || vehicle.plateNumber : null;
      return <div className="attention-notice-reason" key={`${reason.code}-${index}`}>
        {board && <div className="attention-identity">Борт: {board}</div>}
        {presentation.driverName && <div className="attention-identity">Відмовився: {presentation.driverName}</div>}
        <strong>{presentation.title}</strong>
        <p>{getAttentionChangedFieldsText(reason) ?? presentation.description}</p>
        {presentation.driverComment && <p className="attention-driver-comment">Коментар водія: {presentation.driverComment}</p>}
      </div>;
    })}
  </div>;
}
function NoticeRow({ label, value }: { label: string; value: string }) {
  return <div className="attention-assignment-row"><span>{label}</span><strong>{value}</strong></div>;
}
