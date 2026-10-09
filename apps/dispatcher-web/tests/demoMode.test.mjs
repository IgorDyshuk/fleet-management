import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('dispatcher web exposes its local demo boundary in composition, UI and docs', async () => {
  const [app, header, main, services, readme, envExample] = await Promise.all([
    read('src/App.tsx'),
    read('src/components/layout/AppHeader.tsx'),
    read('src/main.tsx'),
    read('src/services/createAppServices.ts'),
    read('README.md'),
    read('.env.example'),
  ]);

  assert.ok(main.includes('const runtimeConfig = readRuntimeConfig()'));
  assert.ok(main.includes('createAppServices(runtimeConfig)'));
  assert.ok(main.includes('<App apiMode={runtimeConfig.apiMode} />'));
  assert.ok(app.includes('const [orders, setOrders] = useState<Order[]>(ordersSeed)'));
  assert.ok(app.includes('apiMode={apiMode}'));
  assert.ok(header.includes('Локальна демоверсія'));
  assert.ok(header.includes('не надсилаються на backend'));
  assert.ok(header.includes('HTTP підключено тільки для авторизації та користувачів.'));
  assert.equal(services.includes('OrdersService'), false);
  assert.ok(readme.includes('`VITE_API_MODE=http`'));
  assert.ok(readme.includes('нельзя использовать как production-рабочее место'));
  assert.ok(envExample.includes('always remain an in-memory local demo'));
});
