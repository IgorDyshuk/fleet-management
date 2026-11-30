import { useRef, useState } from 'react';
import type { AuthSessionUser } from '@project-fleet/shared';
import logo from '../../../../fleet-mobile/assets/images/rip-brand.png';
import { loginDisplayValue, loginErrorMessage, nextLoginValue } from './loginModel';
import type { DispatcherSession } from '../../services/createDispatcherBackend';
import { FirstLoginPage } from './FirstLoginPage';

export function LoginPage({ session, onSignedIn, sessionNotice, showDemoFill = false }: {
  showDemoFill?: boolean;
  session: DispatcherSession; onSignedIn: (user: AuthSessionUser) => void; sessionNotice?: string | null;
}) {
  const [challenge, setChallenge] = useState<{ login: string; expiresAt: string } | null>(null);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const canSubmit = login.trim().length > 0 && password.length > 0 && !busy;
  const submit = async () => {
    if (!canSubmit || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await session.signIn(login, password);
      setPassword('');
      if (result.status === 'authenticated') onSignedIn(result.user);
      else setChallenge({ login: result.login, expiresAt: result.expiresAt });
    }
    catch (cause) { setError(loginErrorMessage(cause)); }
    finally { inFlight.current = false; setBusy(false); }
  };
  if (challenge) return <FirstLoginPage session={session} challenge={challenge} onSignedIn={onSignedIn} onCancel={() => { setChallenge(null); setError(null); }} />;
  return <main className="login-page">
    <div className="login-content">
      <header className="login-brand"><img src={logo} alt="R.I.P IN EDEM" width="160" height="82" /><h1>Увійдіть до робочого кабінету</h1></header>
      <form className="login-card" noValidate onSubmit={(event) => { event.preventDefault(); void submit(); }} aria-label="Вхід до кабінету диспетчера" aria-busy={busy}>
        <div className="login-field"><label htmlFor="login-username">Телефон або службовий логін</label><div className={`login-input-frame ${error ? 'has-error' : ''}`}>
          <input id="login-username" name="username" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required disabled={busy} value={loginDisplayValue(login)} aria-invalid={Boolean(error)} aria-describedby={error ? 'login-error' : undefined} onChange={(event) => { const value = nextLoginValue(event.target.value); if (value !== null) { setLogin(value); setError(null); } }} />
        </div></div>
        <div className="login-field"><label htmlFor="login-password">Пароль</label><div className={`login-input-frame ${error ? 'has-error' : ''}`}>
          <input id="login-password" name="password" type={passwordVisible ? 'text' : 'password'} autoComplete="current-password" required disabled={busy} placeholder="Введіть пароль" value={password} aria-invalid={Boolean(error)} aria-describedby={error ? 'login-error' : undefined} onChange={(event) => { setPassword(event.target.value); setError(null); }} />
          <button type="button" className="login-password-toggle" disabled={busy} aria-label={passwordVisible ? 'Приховати пароль' : 'Показати пароль'} aria-pressed={passwordVisible} onClick={() => setPasswordVisible((value) => !value)}>{passwordVisible ? 'Сховати' : 'Показати'}</button>
        </div></div>
        {(error || sessionNotice) && <p id="login-error" className="login-error" role="alert">{error || sessionNotice}</p>}
        {showDemoFill && <button type="button" className="button button-secondary" disabled={busy} onClick={() => {
          setLogin('+380671112204');
          setPassword('DispatcherDemo2026!');
          setError(null);
        }}>Заповнити демо-дані</button>}
        <button type="submit" className="login-submit" disabled={!canSubmit}>{busy ? 'Вхід…' : 'Увійти'}</button>
        <p className="login-help">Немає самостійної реєстрації. Обліковий запис створює, а пароль скидає адміністратор.</p>
      </form>
    </div>
  </main>;
}
