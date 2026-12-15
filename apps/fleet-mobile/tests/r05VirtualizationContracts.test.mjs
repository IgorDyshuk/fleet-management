import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../../../${path}`, import.meta.url), 'utf8');

test('R05 target screens use virtualized vertical lists while keeping horizontal controls', async () => {
  const [queue, logist, users, vehicles, dispatcher] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistQueuePage.tsx'),
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/features/admin/AdminUsersScreen.tsx'),
    read('apps/fleet-mobile/src/features/admin/AdminVehiclesScreen.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
  ]);

  assert.match(queue, /<SectionList/);
  assert.match(logist, /function LogistWorkPage[\s\S]*?<SectionList/);
  assert.match(logist, /function LogistResourcesPage[\s\S]*?<SectionList[\s\S]*?<SectionList/);
  assert.match(users, /<FlatList/);
  assert.match(vehicles, /<SectionList/);
  assert.match(dispatcher, /function OrdersPage[\s\S]*?<SectionList/);
  assert.equal((users.match(/<FilterScrollView\s/g) ?? []).length, 1);
  assert.equal((vehicles.match(/<FilterScrollView\s/g) ?? []).length, 1);
  assert.match(users.slice(users.indexOf('function AdminPeopleFilters(')), /<FilterScrollView\s[\s\S]*?\bhorizontal\b/);
  assert.match(vehicles, /<FilterScrollView[\s\S]{0,180}horizontal/);
});

test('R05 keeps the one-second countdown local to mounted urgent cards', async () => {
  const logist = await read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx');
  const workPage = logist.slice(
    logist.indexOf('function LogistWorkPage()'),
    logist.indexOf('interface WorkListItem'),
  );
  const pendingCard = logist.slice(
    logist.indexOf('function PendingWorkCard'),
    logist.indexOf('function WorkOrderCard'),
  );

  assert.doesNotMatch(workPage, /setInterval|setNow/);
  assert.match(pendingCard, /setInterval\(\(\) => setNow\(Date\.now\(\)\), 1_000\)/);
  assert.match(pendingCard, /return \(\) => clearInterval\(interval\)/);
});

test('R05 terminal archives use ten-card previews and fifty-card paged filters', async () => {
  const [logist, dispatcher, provider] = await Promise.all([
    read('apps/fleet-mobile/src/features/logist/LogistScreen.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
    read('apps/fleet-mobile/src/state/OrdersProvider.tsx'),
  ]);

  for (const source of [logist, dispatcher]) {
    assert.match(source, /completedArchive\.items\.slice\(0, 10\)/);
    assert.match(source, /cancelledArchive\.items\.slice\(0, 10\)/);
    assert.match(source, /=== "completed" \? 50 : 10/);
    assert.match(source, /=== "cancelled" \? 50 : 10/);
    assert.match(source, /onEndReached/);
  }
  assert.match(provider, /new OrderArchiveStore\(service\)/);
  assert.doesNotMatch(provider, /archiveStore[\s\S]{0,120}setInterval/);
});
