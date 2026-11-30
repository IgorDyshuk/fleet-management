import { useCallback, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type InputHTMLAttributes, type ReactNode } from 'react';
import {
  createEmptyForm, getFormErrors, toCreateOrderPayload, toForm, type Form, type FormErrors,
} from '../../../../fleet-mobile/src/features/dispatcher/dispatcherOrderFormModel';
import { UkrainianPhoneInput } from './UkrainianPhoneInput';
import { classLabels, priorityLabels, dispatcherBadgeColors, type OrderDetail } from './domain';
import type { DispatcherCreateService, DispatcherEditService } from './readOnlyOrders';
import { isOrderVersionConflict, saveEditedOrder } from './editOrderSubmission';
import { createOrderSubmission } from './createOrderSubmission';
import { useResource } from './useResource';
import { Modal } from './Modal';
import { Icon } from './WorkspaceUI';

type OrderFormProps = {
  service: DispatcherCreateService; onClose: () => void; onCreated: (order: OrderDetail) => void;
};
export function CreateOrderModal(props: OrderFormProps) { return <OrderForm {...props} />; }
export function OrderEditForm({ service, order, onClose, onSaved }: {
  service: DispatcherEditService; order: OrderDetail; onClose: () => void; onSaved: (order: OrderDetail) => void;
}) {
  return <OrderForm service={service} initialOrder={order} onClose={onClose} onCreated={onSaved} />;
}
function OrderForm({ service, onClose, onCreated, initialOrder }: {
  service: DispatcherCreateService | DispatcherEditService; onClose: () => void;
  onCreated: (order: OrderDetail) => void; initialOrder?: OrderDetail;
}) {
  const editing = Boolean(initialOrder);
  const [baseline, setBaseline] = useState(initialOrder);
  const [form, setForm] = useState(() => initialOrder ? toForm(initialOrder) : createEmptyForm());
  const [versionConflict, setVersionConflict] = useState(false);
  const leaving = useRef(false);
  const pendingNavigation = useRef<(() => void) | null>(null);
  const [errors, setErrors] = useState<FormErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<'create' | 'discard' | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [closing, setClosing] = useState(false);
  const [confirmationClosing, setConfirmationClosing] = useState(false);
  const afterClose = useRef<() => void>(() => {});
  const finishClose = useCallback(() => afterClose.current(), []);
  const leave = (action: () => void) => {
    leaving.current = true;
    afterClose.current = action;
    setClosing(true);
  };
  const dismissConfirmation = () => setConfirmationClosing(true);
  const finishConfirmationClose = useCallback(() => {
    setConfirmation(null);
    setConfirmationClosing(false);
  }, []);
  const [directoryRevision, setDirectoryRevision] = useState(0);
  const load = useCallback(() => service.listOperationTypes(), [service]);
  const directory = useResource(`operations-${directoryRevision}`, load, 0, true, { kind: 'operation_type' });
  const submitOrder = useMemo(() => 'createOrder' in service ? createOrderSubmission(service) : null, [service]);
  const formRef = useRef<HTMLFormElement>(null);
  const [initial] = useState(() => JSON.stringify(form));
  const dirty = JSON.stringify(form) !== initial;
  useEffect(() => {
    if (!dirty && !busy) return;
    const guard = (event: BeforeUnloadEvent) => { if (leaving.current) return; event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty, busy]);

  useEffect(() => {
    if (!editing || (!dirty && !busy)) return;
    const currentHash = window.location.hash;
    const guardNavigation = (event: Event) => {
      if (leaving.current || window.location.hash === currentHash) return;
      const nextHash = window.location.hash;
      event.stopImmediatePropagation();
      window.history.replaceState(null, '', currentHash);
      if (inFlight.current) return;
      pendingNavigation.current = () => { window.location.hash = nextHash; };
      setConfirmation('discard');
    };
    window.addEventListener('hashchange', guardNavigation, true);
    return () => window.removeEventListener('hashchange', guardNavigation, true);
  }, [editing, dirty, busy]);

  const update = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setError(null);
    setVersionConflict(false);
  };
  const close = () => { if (inFlight.current || closing) return; pendingNavigation.current = null; if (editing && !dirty) { leaving.current = true; onClose(); } else setConfirmation('discard'); };
  const requestCreate = () => {
    if (busy || closing || versionConflict) return;
    const nextErrors = getFormErrors(form, !editing);
    if (directory.status !== 'success' || !directory.data.some((option) => option.code === form.operationType)) {
      nextErrors.operationType = 'Оберіть доступний тип операції.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setError('Перевірте поля, позначені червоним.');
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setError(null);
    setConfirmation('create');
  };
  const confirmCreate = async () => {
    if (inFlight.current || closing) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const order = baseline && 'updateOrder' in service
        ? await saveEditedOrder(service, baseline, form)
        : await submitOrder!(toCreateOrderPayload(form));
      leave(() => onCreated(order));
    } catch (cause) {
      if (editing && isOrderVersionConflict(cause)) {
        setVersionConflict(true);
        setError('Замовлення отримало нову версію. Оновіть версію та повторіть збереження — ваші зміни залишаться у формі.');
      } else setError(cause instanceof Error ? cause.message : 'Не вдалося зберегти замовлення. Спробуйте ще раз.');
      dismissConfirmation();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const refreshVersion = async () => {
    if (!baseline || !('getOrder' in service) || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      setBaseline(await service.getOrder(baseline.id));
      setVersionConflict(false);
      setError(null);
    } catch { setError('Не вдалося оновити версію замовлення. Спробуйте ще раз.'); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const [day, month, year] = form.scheduledDate.split('.');
  const dateValue = day && month && year ? `20${year}-${month}-${day}` : '';
  return <>
    <FormShell editing={editing} title="Нове замовлення" subtitle="Заповніть дані для передачі замовлення логісту." onRequestClose={close} busy={busy} closing={closing} onClosed={finishClose}>
      <form ref={formRef} noValidate aria-label={editing ? 'Редагування замовлення' : 'Нове замовлення'} onSubmit={(event) => { event.preventDefault(); requestCreate(); }}>
        <fieldset className="order-form-fields" disabled={busy || closing}><div className="order-form-body">
          <div className="order-form-columns">
            <div className="order-form-column">
              <FormSection title="Основне" icon="document">
                <Choices label="Терміновість" options={['urgent', 'planned']} value={form.priority} labels={priorityLabels} onChange={(value) => update('priority', value)} />
                <Choices label="Клас обслуговування" options={['standard', 'vip']} value={form.serviceClass} labels={classLabels} onChange={(value) => update('serviceClass', value)} />
                <div className="form-pair">
                  <Field label="Дата виконання" type="date" min="2000-01-01" max="2099-12-31" value={dateValue} error={errors.scheduledDate} onChange={(event) => { const [y, m, d] = event.target.value.split('-'); update('scheduledDate', y && m && d ? `${d}.${m}.${y.slice(-2)}` : ''); }} />
                  <Field label="Час подачі" type="time" value={form.scheduledTime} error={errors.scheduledTime} onChange={(event) => update('scheduledTime', event.target.value)} />
                </div>
              </FormSection>
              <FormSection title="Клієнт" icon="user">
                <Field label="Ім’я замовника" placeholder="Введіть ім’я" autoComplete="off" value={form.customerName} error={errors.customerName} onChange={(event) => update('customerName', event.target.value)} />
                <UkrainianPhoneInput value={form.customerPhone} error={errors.customerPhone} onChange={(value) => update('customerPhone', value)} />
              </FormSection>
              <FormSection title="Маршрут" icon="route">
                <Field label="Адреса подачі" placeholder="Введіть адресу подачі" autoComplete="off" value={form.pickupAddress} error={errors.pickupAddress} onChange={(event) => update('pickupAddress', event.target.value)} />
                <Field label="Адреса доставки" placeholder="Введіть адресу доставки" autoComplete="off" value={form.destinationAddress} error={errors.destinationAddress} onChange={(event) => update('destinationAddress', event.target.value)} />
              </FormSection>
            </div>
            <div className="order-form-column">
              <FormSection title="Деталі" icon="orders">
                <OperationField value={form.operationType ?? ''} error={errors.operationType} loading={directory.status === 'loading'} options={directory.data ?? []} onChange={(value) => update('operationType', value as Form['operationType'])} />
                {directory.status === 'error' && <div className="form-directory-error" role="alert"><p>Не вдалося завантажити типи операцій.</p><button type="button" className="text-button" onClick={() => setDirectoryRevision((value) => value + 1)}>Спробувати ще раз</button></div>}
                {directory.status === 'success' && directory.data.length === 0 && <p className="error-copy">Немає доступних типів операцій.</p>}
                <Field label="Вага покійного, кг" required={!editing} inputMode="decimal" placeholder="Наприклад, 85" value={form.weight} error={errors.weight} onChange={(event) => update('weight', event.target.value)} />
                <Field label="Ціна для клієнта, грн" inputMode="decimal" placeholder="Введіть ціну" value={form.clientPrice} error={errors.clientPrice} onChange={(event) => update('clientPrice', event.target.value)} />
                <CommentField value={form.comment} onChange={(value) => update('comment', value)} />
              </FormSection>
            </div>
          </div>
          {error && <p className="form-error-banner" role="alert">{error}</p>}
          {versionConflict && <button type="button" className="button secondary" onClick={() => void refreshVersion()} disabled={busy}>Оновити версію</button>}
        </div>
        </fieldset><footer className="modal-footer"><button type="button" className="button secondary" disabled={busy} onClick={close}>Скасувати</button><button type="submit" className="button primary" disabled={busy || closing || versionConflict || (editing && !dirty) || directory.status !== 'success' || directory.data.length === 0}>{busy ? editing ? 'Зберігаємо…' : 'Створюємо…' : editing ? 'Зберегти зміни' : 'Створити замовлення'}</button></footer>
      </form>
    </FormShell>
    {confirmation && <Modal compact title={confirmation === 'create' ? editing ? 'Зберегти зміни?' : 'Створити замовлення?' : 'Вийти без збереження?'} onRequestClose={() => { if (!inFlight.current) dismissConfirmation(); }} busy={busy} closing={closing || confirmationClosing} onClosed={closing ? editing ? finishClose : undefined : finishConfirmationClose}>
      <div className="confirmation-body"><p>{confirmation === 'create' ? editing ? 'Оновлені дані замовлення буде збережено.' : 'Замовлення буде передано логісту для подальшої обробки.' : 'Усі внесені зміни буде втрачено.'}</p></div>
      <footer className="modal-footer"><button type="button" className="button secondary" disabled={busy} onClick={dismissConfirmation}>{confirmation === 'create' ? 'Продовжити заповнення' : 'Залишитися'}</button><button type="button" className={`button ${confirmation === 'create' ? 'primary' : 'danger'}`} disabled={busy} onClick={() => { if (confirmation === 'create') void confirmCreate(); else leave(pendingNavigation.current ?? onClose); }}>{busy ? editing ? 'Зберігаємо…' : 'Створюємо…' : confirmation === 'create' ? editing ? 'Зберегти зміни' : 'Створити замовлення' : 'Вийти'}</button></footer>
    </Modal>}
  </>;
}

function FormShell({ editing, children, ...props }: ComponentProps<typeof Modal> & { editing: boolean }) {
  return editing ? <div className="inline-order-form">{children}</div> : <Modal {...props}>{children}</Modal>;
}

function FormSection({ title, icon, children }: { title: string; icon: 'document' | 'route' | 'user' | 'orders'; children: ReactNode }) {
  return <section className="form-section"><h3><Icon name={icon} size={18} />{title}</h3>{children}</section>;
}
function Field({ label, error, required = true, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) {
  const id = useId();
  return <div className="form-field"><label htmlFor={id}>{label}{required && <span className="required-mark"> *</span>}</label><input {...props} id={id} required={required} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} />{error && <p id={`${id}-error`} className="field-error">{error}</p>}</div>;
}
function Choices<T extends string>({ label, options, value, labels, onChange }: { label: string; options: T[]; value: T; labels: Record<T, string>; onChange: (value: T) => void }) {
  const id = useId();
  const getPalette = (option: string) => dispatcherBadgeColors[option === 'urgent' ? 'danger' : option === 'planned' ? 'info' : option === 'vip' ? 'vip' : 'standard'];
  const selectedPalette = getPalette(value);
  const indicatorStyle = {
    '--choice-count': options.length,
    '--choice-index': Math.max(options.indexOf(value), 0),
    backgroundColor: selectedPalette.background,
  } as CSSProperties;
  return <fieldset className="choice-field"><legend>{label}<span className="required-mark"> *</span></legend><div className="choice-control"><span className="choice-indicator" aria-hidden="true" style={indicatorStyle} />{options.map((option) => {
    const palette = getPalette(option);
    const icon = option === 'urgent' ? 'clock' : option === 'planned' ? 'calendar' : option === 'vip' ? 'crown' : 'user';
    return <label key={option} data-selected={value === option}><input type="radio" name={id} value={option} checked={value === option} onChange={() => onChange(option)} /><span style={value === option ? { color: palette.foreground } : undefined}><Icon name={icon} size={19} /><span>{labels[option]}</span></span></label>;
  })}</div></fieldset>;
}
function OperationField({ value, error, loading, options, onChange }: { value: string; error?: string; loading: boolean; options: { code: string; name: string }[]; onChange: (value: string) => void }) {
  const id = useId();
  return <div className="form-field"><label htmlFor={id}>Тип операції<span className="required-mark"> *</span></label><select id={id} value={value} disabled={loading || !options.length} required aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} onChange={(event) => onChange(event.target.value)}><option value="">{loading ? 'Завантаження…' : 'Оберіть тип операції'}</option>{options.map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}</select>{error && <p id={`${id}-error`} className="field-error">{error}</p>}</div>;
}
function CommentField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  return <div className="form-field"><label htmlFor={id}>Коментар</label><textarea id={id} value={value} rows={5} placeholder="Поверх, ліфт, умови винесення…" onChange={(event) => onChange(event.target.value)} /></div>;
}
