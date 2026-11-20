import { getAuthUserDisplayName, type AuthSessionUser } from '@project-fleet/shared';
import { useState } from 'react';
import { Modal } from './Modal';
import { Icon, InfoCard, InfoRow } from './WorkspaceUI';
import { formatPhone } from './domain';

export function AccountPage({ user, onSignOut }: { user: AuthSessionUser; onSignOut: () => void }) {
  const [signingOut, setSigningOut] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeConfirmation = () => setClosing(true);
  return <div className="account-page">
    <div className="workspace-title"><div><h1>Акаунт</h1><p>Особиста інформація диспетчера</p></div></div>
    <section className="account-profile" aria-label="Профіль диспетчера">
      <span className="account-avatar"><Icon name="personFilled" size={25} /></span>
      <div className="account-profile-copy"><h2>{getAuthUserDisplayName(user)}</h2><p>Диспетчер</p></div>
    </section>
    <InfoCard title="Контактні дані" className="account-contacts">
      <div className="info-list"><InfoRow icon="phone" label="Телефон" value={formatPhone('phone' in user ? user.phone : null)} /><InfoRow icon="mail" label="Електронна пошта" value={('email' in user ? user.email : null) ?? 'Не вказано'} /></div>
    </InfoCard>
    <div className="account-actions-spacer" />
    <button type="button" className="account-sign-out" onClick={() => setConfirmingSignOut(true)}>
      <span className="account-sign-out-icon"><Icon name="logout" size={21} /></span>
      <span className="account-sign-out-copy"><strong>Вийти з акаунта</strong><span>Завершити поточну сесію диспетчера.</span></span>
      <Icon name="arrow" size={22} />
    </button>
    {confirmingSignOut && <Modal compact className="sign-out-confirmation" title="Вийти з акаунта?" onRequestClose={closeConfirmation} closing={closing} onClosed={() => { setConfirmingSignOut(false); setClosing(false); if (signingOut) onSignOut(); }}>
      <div className="confirmation-body"><p>Для продовження роботи потрібно буде увійти знову.</p></div>
      <footer className="modal-footer">
        <button type="button" className="button danger" disabled={closing} onClick={() => { setSigningOut(true); closeConfirmation(); }}>Вийти</button>
        <button type="button" className="button secondary" disabled={closing} onClick={closeConfirmation}>Скасувати</button>
      </footer>
    </Modal>}
  </div>;
}
