import { ApiError } from '@project-fleet/api-client';
import { MockAuthService } from '../../../../fleet-mobile/src/services/auth/mockAuthService.ts';
import { MemorySessionStorage } from '../../services/session/MemorySessionStorage.ts';
import { normalizeUkrainianPhone, parseUkrainianPhoneInput } from '../../../../fleet-mobile/src/components/ukrainianPhone.ts';

/** Local preview only. No HTTP transport or persistent credentials. */
export function createPreviewSession() {
  const service = new MockAuthService(new MemorySessionStorage());
  return {
    async signIn(login: string, password: string) {
      const parsed = parseUkrainianPhoneInput(login);
      const result = await service.login({
        login: parsed.isValid ? normalizeUkrainianPhone(login)! : login.trim(), password,
        device: { installationId: 'dispatcher-web-preview', platform: 'web', appVersion: '0.1.0', buildNumber: 'preview' },
      });
      if (result.status !== 'authenticated' || result.user.role !== 'dispatcher') {
        await service.clearLocalSession();
        throw new ApiError({ kind: 'forbidden', code: 'DISPATCHER_ONLY', message: 'Цей кабінет доступний лише диспетчеру.' });
      }
      return result.user;
    },
    signOut: () => service.clearLocalSession(),
    restore: () => service.restoreSession(),
  };
}
