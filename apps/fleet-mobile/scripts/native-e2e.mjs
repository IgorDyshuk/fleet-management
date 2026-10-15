import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Intentionally fixed, isolated test ports. Never reset a developer's 4010 or HTTP API.
const baseUrl = 'http://127.0.0.1:4011';
const mobileRoot = fileURLToPath(new URL('../', import.meta.url));
const device = process.argv[2];
if (!device) throw new Error('Usage: npm run test:native -- <device-id>');
const artifacts = resolve(process.env.NATIVE_E2E_ARTIFACTS ?? '/tmp/fleet-native-e2e', device);
await mkdir(artifacts, { recursive: true });

async function rpc(service, method, args = []) {
  const response = await fetch(`${baseUrl}/__mock/rpc`, {
    signal: AbortSignal.timeout(15_000),
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ service, method, args }),
  });
  const body = await response.json();
  assert.equal(response.ok, true, JSON.stringify(body));
  assert.equal(body.error, undefined, JSON.stringify(body));
  return body.result;
}

async function flow(name) {
  await new Promise((done, reject) => {
    const child = spawn(process.env.MAESTRO_BIN ?? 'maestro', [
      '--device', device, 'test', resolve(mobileRoot, '.maestro', `${name}.yaml`),
      '--test-output-dir', resolve(artifacts, name),
    ], {
      stdio: 'inherit', env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1',
        MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true' },
    });
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? done() : reject(new Error(`${name}: exit ${code}`)));
  });
}

const report = { device, startedAt: new Date().toISOString(), cases: [], passed: false };
try {
  // Replace an old passing report before any preflight can fail.
  await writeFile(resolve(artifacts, 'result.json'), JSON.stringify(report, null, 2));
  const healthResponse = await fetch(`${baseUrl}/__mock/health`, { signal: AbortSignal.timeout(15_000) });
  assert.equal(healthResponse.ok, true);
  const health = await healthResponse.json();
  assert.equal(health.mode, 'shared_mock');
  assert.equal(health.ok, true);
  const metroResponse = await fetch('http://127.0.0.1:8082/status', { signal: AbortSignal.timeout(15_000) });
  assert.equal(metroResponse.ok, true);
  assert.equal(await metroResponse.text(), 'packager-status:running');
  // One Maestro invocation preserves iOS foreground state between event phases.
  await flow('suite');
  assert.equal((await rpc('orders', 'getOrder', ['mock-order-1243'])).status, 'cancelled');
  report.cases.push('cancellation: native modal cancel/confirm, detail/back, server status');
  report.cases.push('resources: vehicle detail/back and separate pager scroll positions');
  report.cases.push('urgent acceptance and driver shift/trip restoration after logout/login');
  assert.equal((await rpc('orders', 'getOrder', ['mock-order-1239'])).status, 'cancelled');
  report.cases.push('external planned assignment/cancellation foreground banners');
  const recovered = await rpc('orders', 'getOrder', ['mock-order-1240']);
  assert.equal(recovered.status, 'waiting_logist');
  assert.equal(recovered.assignedVehicle, null);
  assert.equal(recovered.activeVehicleShift, null);
  const fleet = await rpc('fleet', 'getSnapshot');
  assert.equal(fleet.vehicles.find((vehicle) => vehicle.id === 'admin-vehicle-01').operationalStatus, 'repair');
  assert.equal(fleet.shifts.find((shift) => shift.id === 'shift-driver-42').status, 'completed');
  report.cases.push('account switch, urgent acceptance, departure and breakdown: native UI + recovery');
  await rpc('system', 'reset');
  report.passed = true;
} catch (error) {
  report.failure = error instanceof Error ? error.message : String(error);
  throw error;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(artifacts, 'result.json'), JSON.stringify(report, null, 2));
  // Failed state is intentionally left intact for diagnosis.
}
