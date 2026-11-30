import { useEffect, useRef, useState } from 'react';
import type { AuthSessionUser } from '@project-fleet/shared';
import logo from '../../../../fleet-mobile/assets/images/rip-brand.png';
import { validateNewPassword } from '../../../../fleet-mobile/src/features/auth/passwordPolicy.ts';
import type { DispatcherSession } from '../../services/createDispatcherBackend';
import { loginErrorMessage } from './loginModel';

export function FirstLoginPage({ session, challenge, onSignedIn, onCancel }: {
  session: DispatcherSession; challenge: { login: string; expiresAt: string };
  onSignedIn: (user: AuthSessionUser) => void; onCancel: () => void;
}) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [visible, setVisible] = useState(false);
  const [confirmationVisible, setConfirmationVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1_000); return () => clearInterval(timer); }, []);
  const expired = Date.parse(challenge.expiresAt) <= now;
  const validation = validateNewPassword(password, confirmation);
  const valid = validation.isValid;
  const submit = async () => {
    if (!valid || expired || blocked || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try { const user = await session.completeFirstLogin(password); setPassword(''); setConfirmation(''); onSignedIn(user); }
    catch (error) {
      const code = (error as { code?: string })?.code;
      if (code && ['PASSWORD_CHANGE_TOKEN_EXPIRED', 'PASSWORD_CHANGE_TOKEN_INVALID', 'FIRST_LOGIN_REAUTHENTICATION_REQUIRED', 'USER_DELETED', 'USER_INACTIVE'].includes(code)) setBlocked(true);
      setError(loginErrorMessage(error));
    }
    finally { inFlight.current = false; setBusy(false); }
  };
  return <main className="login-page"><div className="login-content">
    <header className="login-brand"><img src={logo} alt="R.I.P IN EDEM" width="160" height="82" /><h1>Створіть постійний пароль для першого входу</h1></header>
    <form className="login-card" aria-label="Перший вхід" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="first-login-user"><span>Користувач</span><strong>{challenge.login}</strong></div>
      <div className="login-field"><label htmlFor="new-password">Новий пароль</label><div className="login-input-frame"><input id="new-password" type={visible ? 'text' : 'password'} autoComplete="new-password" placeholder="Не менше 8 символів" minLength={8} maxLength={128} required disabled={busy || expired || blocked} value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" className="login-password-toggle" aria-pressed={visible} onClick={() => setVisible((value) => !value)}>{visible ? 'Сховати' : 'Показати'}</button></div></div>
      <div className="login-field"><label htmlFor="confirm-password">Підтвердження пароля</label><div className="login-input-frame"><input id="confirm-password" placeholder="Повторіть новий пароль" type={confirmationVisible ? 'text' : 'password'} autoComplete="new-password" maxLength={128} required disabled={busy || expired || blocked} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /><button type="button" className="login-password-toggle" disabled={busy} aria-label={confirmationVisible ? 'Приховати підтвердження пароля' : 'Показати підтвердження пароля'} aria-pressed={confirmationVisible} onClick={() => setConfirmationVisible((value) => !value)}>{confirmationVisible ? 'Сховати' : 'Показати'}</button></div></div>
      <div className="first-login-requirements"><strong>Вимоги до пароля</strong>
        {[
          [validation.hasMinimumLength, 'Щонайменше 8 символів'],
          [validation.hasMaximumLength, 'Не більше 128 символів'],
          [validation.passwordsMatch, 'Паролі збігаються'],
        ].map(([complete, label]) => <div key={String(label)} className={`first-login-requirement ${complete ? 'is-complete' : ''}`}><span aria-hidden="true">{complete ? '✓' : '○'}</span><span className="sr-only">{complete ? 'Виконано: ' : 'Не виконано: '}</span>{label}</div>)}
      </div>
      {(error || expired) && <p className="login-error" role="alert">{expired ? 'Час першого входу минув. Увійдіть знову.' : error}</p>}
      {!expired && !blocked && <button className="login-submit" disabled={!valid || expired || blocked || busy}>{busy ? 'Зберігаємо…' : 'Зберегти пароль'}</button>}
      <button type="button" className="first-login-back" disabled={busy} onClick={() => { void session.cancelFirstLogin().then(onCancel).catch((error: unknown) => setError(loginErrorMessage(error))); }}>Повернутися до входу</button>
      <p className="login-help">До завершення цього кроку робочі екрани застосунку недоступні.</p>
    </form>
  </div></main>;
}
