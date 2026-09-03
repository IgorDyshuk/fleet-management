#!/usr/bin/env node

import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const defaultPayload = resolve(scriptDirectory, 'push-payloads/planned-assignment.apns');
const bundleIdentifier = 'com.igordyshuk.projectfleet';
const args = new Set(process.argv.slice(2));
const shouldTerminate = args.has('--terminate');
const shouldWatch = args.has('--watch');
const payloadArgument = process.argv.slice(2).find((argument) => !argument.startsWith('--'));
const payloadPath = resolve(process.cwd(), payloadArgument ?? defaultPayload);
const deliveredDevices = new Set();
const waitingDevices = new Set();

const runSimctl = async (...commandArgs) => execFileAsync('xcrun', ['simctl', ...commandArgs]);

const readBootedDevices = async () => {
  const { stdout } = await runSimctl('list', 'devices', 'booted', '--json');
  const result = JSON.parse(stdout);
  return Object.values(result.devices ?? {}).flatMap((devices) => devices ?? []);
};

const hasProjectFleetInstalled = async (udid) => {
  try {
    await runSimctl('get_app_container', udid, bundleIdentifier, 'app');
    return true;
  } catch {
    return false;
  }
};

const sendToDevice = async (device) => {
  if (deliveredDevices.has(device.udid)) return;
  if (!(await hasProjectFleetInstalled(device.udid))) {
    if (!waitingDevices.has(device.udid)) {
      console.log(`Ожидание Project Fleet на ${device.name} (${device.udid}).`);
      waitingDevices.add(device.udid);
    }
    return;
  }

  waitingDevices.delete(device.udid);
  if (shouldTerminate) {
    await runSimctl('terminate', device.udid, bundleIdentifier).catch(() => undefined);
  }
  await runSimctl('push', device.udid, bundleIdentifier, payloadPath);
  deliveredDevices.add(device.udid);
  console.log(`Push отправлен: ${device.name} (${device.udid}).`);
};

const sendToAllBootedDevices = async () => {
  const devices = await readBootedDevices();
  if (devices.length === 0) {
    console.log('Нет запущенных iOS Simulator.');
    return;
  }
  await Promise.all(devices.map(sendToDevice));
};

await access(payloadPath);
await sendToAllBootedDevices();

if (shouldWatch) {
  console.log('Наблюдение включено. Новые запущенные симуляторы получат push после установки Project Fleet.');
  while (true) {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 2_000));
    await sendToAllBootedDevices().catch((error) => {
      console.error(`Не удалось отправить push: ${error.message}`);
    });
  }
}
