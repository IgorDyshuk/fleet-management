import { createServer } from 'node:http';
import { AsyncLocalStorage } from 'node:async_hooks';

import { createMockScenario } from '../src/services/mock/createMockScenario.ts';
import { sharedMockOrderFixtures } from '../src/services/orders/mockOrderFixtures.ts';
import { MemorySessionStorage } from '../src/services/storage/memorySessionStorage.ts';

const host = process.env.SHARED_MOCK_HOST?.trim() || '0.0.0.0';
const port = Number(process.env.SHARED_MOCK_PORT || 4010);
const maxBodyBytes = 1_000_000;

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('SHARED_MOCK_PORT must be an integer between 1 and 65535.');
}

const actors = new AsyncLocalStorage();
const createScenario = () => createMockScenario(new MemorySessionStorage(), {
  orders: sharedMockOrderFixtures,
  getActorUserId: () => actors.getStore() ?? null,
});
let scenario = createScenario();

const allowedMethods = new Map([
  ['authAccess', new Set(['assertUserAccess'])],
  ['orders', new Set([
    'assignVehicle',
    'cancelOrder',
    'cancelPendingUrgentAssignment',
    'confirmAssignmentReview',
    'createOrder',
    'getOrder',
    'listOrderHistory',
    'listOperationalOrders',
    'listOrders',
    'listTerminalOrdersPage',
    'listOperationTypes',
    'reportInProgressProblem',
    'timeoutPendingUrgentAssignment',
    'updateOrder',
  ])],
  ['fleet', new Set([
    'acceptUrgentTrip',
    'advanceTrip',
    'endShift',
    'getSnapshot',
    'rejectUrgentTrip',
    'reportBreakdown',
    'reportUrgentTripVehicleProblem',
    'startShift',
  ])],
  ['adminOverview', new Set(['getOverview'])],
  ['adminUsers', new Set([
    'activateUser',
    'createUser',
    'deactivateUser',
    'deleteUser',
    'getUserById',
    'listLogistDrivers',
    'listUsers',
    'listUserSessions',
    'resetPassword',
    'revokeAllUserSessions',
    'revokeUserSession',
    'updateUserData',
    'updateUserRole',
  ])],
  ['adminVehicles', new Set([
    'archiveVehicle',
    'restoreVehicle',
    'activateVehicle',
    'assignDriver',
    'completeMaintenance',
    'createVehicle',
    'deactivateVehicle',
    'deleteVehicle',
    'getVehicle',
    'listVehicleLifecycleHistory',
    'listVehicleMaintenanceHistory',
    'listVehicleShiftHistory',
    'listVehicles',
    'startMaintenance',
    'updateVehicle',
  ])],
  ['mockScenario', new Set([
    'confirmUrgentAssignment',
    'rejectUrgentAssignment',
    'rejectUrgentAssignmentForVehicleBreakdown',
  ])],
]);

const jsonHeaders = {
  'access-control-allow-headers': 'content-type',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-origin': '*',
  'content-type': 'application/json; charset=utf-8',
};

const sendJson = (response, status, body) => {
  response.writeHead(status, jsonHeaders);
  response.end(JSON.stringify(body));
};

const readJson = (request) => new Promise((resolve, reject) => {
  let body = '';
  request.setEncoding('utf8');
  request.on('data', (chunk) => {
    body += chunk;
    if (Buffer.byteLength(body) > maxBodyBytes) {
      reject(new Error('Request body is too large.'));
      request.destroy();
    }
  });
  request.on('end', () => {
    try {
      resolve(body ? JSON.parse(body) : {});
    } catch {
      reject(new Error('Request body must contain valid JSON.'));
    }
  });
  request.on('error', reject);
});

const getService = (name) => ({
  authAccess: scenario.authService,
  adminOverview: scenario.adminOverviewService,
  adminUsers: scenario.adminUsersService,
  adminVehicles: scenario.adminVehiclesService,
  fleet: scenario.fleetService,
  mockScenario: scenario.mockScenario,
  orders: scenario.ordersService,
})[name];

const serializeError = (error) => ({
  code: typeof error?.code === 'string' ? error.code : 'SHARED_MOCK_ERROR',
  kind: typeof error?.kind === 'string' ? error.kind : 'unknown',
  message: error instanceof Error ? error.message : 'Shared mock request failed.',
  retryable: error?.retryable === true,
  status: typeof error?.status === 'number' ? error.status : 500,
});

const server = createServer(async (request, response) => {
  if (request.method === 'OPTIONS') {
    response.writeHead(204, jsonHeaders);
    response.end();
    return;
  }

  if (request.method === 'GET' && request.url === '/__mock/health') {
    sendJson(response, 200, { mode: 'shared_mock', ok: true });
    return;
  }

  if (request.method !== 'POST' || request.url !== '/__mock/rpc') {
    sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Route not found.' } });
    return;
  }

  try {
    const body = await readJson(request);
    const { args = [], method, service, actorUserId = null } = body;
    if (actorUserId) scenario.authService.assertUserAccess(actorUserId);

    if (service === 'system' && method === 'reset') {
      await scenario.authService.resetDemoScenario();
      scenario = createScenario();
      sendJson(response, 200, { result: null });
      return;
    }

    const target = getService(service);
    if (
      !target ||
      !allowedMethods.get(service)?.has(method) ||
      !Array.isArray(args) ||
      typeof target[method] !== 'function'
    ) {
      sendJson(response, 400, {
        error: {
          code: 'SHARED_MOCK_METHOD_NOT_ALLOWED',
          kind: 'validation',
          message: 'Unknown shared mock service or method.',
          status: 400,
        },
      });
      return;
    }

    const result = await actors.run(actorUserId, () => target[method](...args));
    if (actorUserId) scenario.authService.assertUserAccess(actorUserId);
    sendJson(response, 200, { result });
  } catch (error) {
    const serialized = serializeError(error);
    sendJson(response, serialized.status, { error: serialized });
  }
});

server.listen(port, host, () => {
  process.stdout.write(`Shared Fleet mock server: http://${host}:${port}\n`);
  process.stdout.write(`Health check: http://127.0.0.1:${port}/__mock/health\n`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
