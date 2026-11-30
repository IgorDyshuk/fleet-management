import { createSharedMockScenarioClient } from '../../../fleet-mobile/src/services/mock/sharedMockClient.ts';
import { ApiError } from '@project-fleet/api-client';
import { getAuthUserDisplayName } from '@project-fleet/shared';
import type { RuntimeConfig } from '../config/runtime.ts';
import { createPreviewSession } from '../features/workspace/previewSession.ts';
import { createDispatcherServices } from '../features/workspace/readOnlyOrders.ts';
import { createDispatcherBackend, type DispatcherBackend } from './createDispatcherBackend.ts';

/** Select the entire service graph before auth: mock mode never creates HTTP services. */
export function createDispatcherRuntime(config: RuntimeConfig): DispatcherBackend {
  if (config.apiMode === 'http') return createDispatcherBackend(config);
  const preview = createPreviewSession();
  let actorId: string | null = null;
  const shared = config.apiMode === 'shared_mock' && config.apiBaseUrl
    ? createSharedMockScenarioClient({ baseUrl: config.apiBaseUrl, timeoutMs: config.apiTimeoutMs, getActorUserId: () => actorId })
    : null;
  const makeServices = (actor?: Parameters<typeof createDispatcherServices>[0]) => shared
    ? { read: shared.ordersService, create: shared.ordersService, edit: shared.ordersService }
    : createDispatcherServices(actor);
  let services = makeServices();
  return {
    session: {
      async signIn(login, password) {
        const user = await preview.signIn(login, password);
        actorId = user.id;
        if (shared) await shared.assertUserAccess(user.id);
        services = makeServices({ id: user.id, name: getAuthUserDisplayName(user), role: 'dispatcher' });
        return { status: 'authenticated', user };
      },
      restore: () => preview.restore(),
      checkAccess: async () => {
        const user = await preview.restore();
        if (!user) throw new ApiError({ kind: 'unauthorized', code: 'SESSION_UNAVAILABLE', message: 'Увійдіть знову.' });
        return user;
      },
      signOut: async () => { await preview.signOut(); actorId = null; services = makeServices(); },
      cancelFirstLogin: async () => {},
      completeFirstLogin: async () => { throw new ApiError({ kind: 'configuration', code: 'FIRST_LOGIN_UNAVAILABLE', message: 'Для цього облікового запису зміна пароля не потрібна.' }); },
      subscribeInvalidation: () => () => {},
    },
    orders: {
      listOperationalOrders: (options) => services.read.listOperationalOrders(options),
      listTerminalOrdersPage: (options) => services.read.listTerminalOrdersPage(options),
      getOrder: (id) => services.read.getOrder(id),
      listOrderHistoryPage: (id, options) => services.read.listOrderHistoryPage(id, options),
      listOperationTypes: () => services.create.listOperationTypes(),
      createOrder: (input) => services.create.createOrder(input),
      updateOrder: (id, input) => services.edit.updateOrder(id, input),
    },
  };
}
