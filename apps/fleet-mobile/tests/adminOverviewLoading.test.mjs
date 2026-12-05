import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/features/admin/useAdminOverview.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

// Exercise the hook's actual effects and callbacks without a native renderer.
function mount({ enabled, realtime = {}, pollingIntervalMs = 2000 }) {
  const effects = [];
  const invalidations = [];
  const subscriptions = [];
  const counts = { reads: 0, journals: 0, appStateListeners: 0 };
  const service = {
    pollingIntervalMs,
    getOverview: async () => { counts.reads++; return { recentEvents: [], attentionEvents: [] }; },
    subscribe: callback => { counts.journals++; subscriptions.push(callback); return () => {}; },
  };
  const dependencies = {
    react: {
      useCallback: fn => fn,
      useMemo: fn => fn(),
      useRef: current => ({ current }),
      useState: initial => [initial, () => {}],
      useEffect: fn => effects.push(fn),
    },
    'expo-router': { useFocusEffect: fn => effects.push(fn) },
    'react-native': { AppState: {
      currentState: 'active',
      addEventListener: () => { counts.appStateListeners++; return { remove() {} }; },
    } },
    '@/state/ReadViewActivity': { useDeferredViewRefresh: callback => callback },
    '@/state/AppServicesProvider': { useAppServices: () => ({ realtime }) },
    '@/state/useRealtimeInvalidation': { useRealtimeInvalidation: (_kinds, callback) => invalidations.push(callback) },
  };
  const exports = {};
  new Function('require', 'exports', compiled)(name => {
    assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
    return dependencies[name];
  }, exports);
  const hook = enabled === undefined
    ? exports.useAdminOverview(service)
    : exports.useAdminOverview(service, enabled);
  const cleanups = effects.map(effect => effect()).filter(fn => typeof fn === 'function');
  return { hook, counts, invalidations, subscriptions, cleanup: () => cleanups.forEach(fn => fn()) };
}

test('persisted history disables overview reads on mount, refresh, realtime and resync', async () => {
  const mounted = mount({ enabled: false, realtime: null });
  try {
    await mounted.hook.refresh();
    await mounted.hook.refreshInBackground();
    for (const invalidate of mounted.invalidations) {
      await invalidate();
      await invalidate();
    }
    assert.deepEqual(mounted.counts, { reads: 0, journals: 0, appStateListeners: 0 });
  } finally { mounted.cleanup(); }
});

test('existing overview consumers retain initial, manual, realtime and journal reads by default', async () => {
  const mounted = mount({});
  try {
    assert.equal(mounted.counts.reads, 1);
    await mounted.hook.refresh();
    await mounted.hook.refreshInBackground();
    for (const invalidate of mounted.invalidations) await invalidate();
    for (const subscriber of mounted.subscriptions) subscriber();
    assert.equal(mounted.counts.reads, 5);
    assert.equal(mounted.counts.journals, 1);
  } finally { mounted.cleanup(); }
});
