import { formatUkrainianPhone, parseUkrainianPhoneInput } from '../../../../fleet-mobile/src/components/ukrainianPhone.ts';

/** Same hybrid phone/service-login behavior as the mobile login screen. */
export function nextLoginValue(value: string): string | null {
  const parsed = parseUkrainianPhoneInput(value);
  const phoneCandidate = /^[+\d]/.test(value.trim());
  if (parsed.error === 'overflow' && phoneCandidate) return null;
  if (!parsed.error && phoneCandidate) return parsed.canonicalValue;
  if (parsed.error && /^\+38/.test(value.trim()) && /[A-Za-zА-Яа-я]/.test(value)) return value.trim().replace(/^\+38\s*/, '');
  return value;
}
export const loginDisplayValue = (value: string) => parseUkrainianPhoneInput(value).error ? value : formatUkrainianPhone(value);

export function loginErrorMessage(cause: unknown): string {
  const error = cause as { code?: string; kind?: string };
  if (error?.code === 'DISPATCHER_ONLY') return 'Цей кабінет доступний лише диспетчеру.';
  if (error?.code === 'USER_DELETED') return 'Обліковий запис видалено адміністратором.';
  if (error?.code === 'USER_INACTIVE') return 'Обліковий запис недоступний. Зверніться до адміністратора.';
  if (error?.code === 'INVALID_CREDENTIALS' || error?.kind === 'unauthorized' || error?.kind === 'forbidden') return 'Не вдалося увійти. Перевірте логін і пароль.';
  if (error?.kind === 'rate_limit') return 'Забагато спроб входу. Спробуйте трохи пізніше.';
  if (error?.kind === 'network') return 'Немає зв’язку із сервером. Перевірте інтернет і спробуйте ще раз.';
  if (error?.kind === 'timeout') return 'Сервер не відповідає. Спробуйте ще раз.';
  if (error?.kind === 'server') return 'Сервер тимчасово недоступний. Спробуйте пізніше.';
  if (error?.kind === 'invalid_response' || error?.code?.startsWith('SECURE_STORAGE_')) return 'Не вдалося безпечно завершити вхід. Спробуйте ще раз.';
  return 'Не вдалося виконати вхід. Спробуйте ще раз.';
}
