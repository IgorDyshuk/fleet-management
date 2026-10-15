import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('native suite verifies the exact isolated backend before reset or order mutations', async () => {
  const [login, bootstrap, suite] = await Promise.all([
    readFile(new URL('../src/app/(auth)/login.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../.maestro/bootstrap.yaml', import.meta.url), 'utf8'),
    readFile(new URL('../.maestro/suite.yaml', import.meta.url), 'utf8'),
  ]);
  assert.ok(login.includes("config.apiMode === 'shared_mock' && config.apiBaseUrl === 'http://127.0.0.1:4011'"));
  assert.ok(login.includes("'native-e2e-isolated-backend'"));
  assert.ok(bootstrap.includes('id: native-e2e-isolated-backend'));
  assert.ok(suite.indexOf('bootstrap.yaml') < suite.indexOf('reset.js'));
  assert.ok(suite.indexOf('reset.js') < suite.indexOf('cancellation.yaml'));
});

test('native runner replaces a stale passing report when preflight fails, without contacting servers or devices', async () => {
  const artifacts = await mkdtemp(join(tmpdir(), 'fleet-native-runner-'));
  try {
    const device = 'preflight-unit-device';
    const reportFile = join(artifacts, device, 'result.json');
    await mkdir(join(artifacts, device));
    await writeFile(reportFile, JSON.stringify({ passed: true, stale: true }));
    const runner = new URL('../scripts/native-e2e.mjs', import.meta.url).href;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      process.argv[2] = ${JSON.stringify(device)};
      globalThis.fetch = async (_url, options) => {
        if (!options?.signal) throw new Error('Request must have a timeout');
        throw new Error('simulated preflight failure');
      };
      await import(${JSON.stringify(runner)});
    `], {
      env: { ...process.env, NATIVE_E2E_ARTIFACTS: artifacts },
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.error, undefined);
    assert.notEqual(result.status, 0);
    const report = JSON.parse(await readFile(reportFile, 'utf8'));
    assert.equal(report.passed, false);
    assert.equal(report.stale, undefined);
    assert.equal(report.failure, 'simulated preflight failure');
    assert.deepEqual(report.cases, []);
    assert.ok(report.startedAt && report.finishedAt);
  } finally {
    await rm(artifacts, { recursive: true, force: true });
  }
});
