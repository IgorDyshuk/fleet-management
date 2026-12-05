import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/features/admin/useAdminUsers.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
} }).outputText;
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

function harness() {
  const slots = [], timers = new Map(), calls = [], writes = [];
  let cursor = 0, serial = 0, pending = [], invalidation;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const memo = (factory, deps) => {
    const index = cursor++;
    if (!slots[index] || !same(slots[index].deps, deps)) slots[index] = { deps, value: factory() };
    return slots[index].value;
  };
  const effect = (fn, deps) => {
    const index = cursor++;
    const old = slots[index];
    if (!old || !same(old.deps, deps)) {
      old?.cleanup?.();
      const entry = slots[index] = { deps };
      pending.push(() => { entry.cleanup = fn(); });
    }
  };
  const react = {
    useRef: value => memo(() => ({ current: value }), []),
    useState: value => {
      const state = memo(() => ({ value }), []);
      return [state.value, next => { state.value = typeof next === 'function' ? next(state.value) : next; writes.push(state.value); }];
    },
    useCallback: (fn, deps) => memo(() => fn, deps),
    useMemo: memo, useEffect: effect, useLayoutEffect: effect,
  };
  const service = { listUsers: query => new Promise((resolve, reject) => calls.push({ query, resolve, reject })) };
  const exports = {};
  new Function('require', 'exports', 'setTimeout', 'clearTimeout', compiled)(name => {
    if (name === 'react') return react;
    if (name === '@/state/useRealtimeInvalidation') return { useRealtimeInvalidation: (_k, cb) => { invalidation = cb; } };
    throw Error(name);
  }, exports, fn => { const id = ++serial; timers.set(id, fn); return id; }, id => timers.delete(id));
  return {
    calls, writes, timers,
    render(query, role = 'all', delay = 300, reload = 0) {
      cursor = 0; pending = [];
      const result = exports.useAdminUsers(service, { query, role, status: 'active' }, reload, undefined, delay);
      pending.forEach(fn => fn());
      return result;
    },
    tick() { const work = [...timers.values()]; timers.clear(); work.forEach(fn => fn()); },
    invalidate() { return invalidation(); },
    unmount() { slots.forEach(slot => slot.cleanup?.()); },
  };
}

test('typing coalesces searches; clearing and role changes read immediately', () => {
  const h = harness();
  h.render('');
  h.render('Т'); h.render('Те'); h.render('Тест');
  assert.equal(h.calls.length, 1);
  assert.equal(h.timers.size, 1);
  h.tick();
  assert.deepEqual(h.calls.map(c => c.query.query), ['', 'Тест']);
  h.render('Тест 2');
  h.render('Тест 2', 'driver');
  assert.equal(h.calls.at(-1).query.role, 'driver');
  assert.equal(h.timers.size, 0);
  h.render('', 'driver');
  assert.equal(h.calls.at(-1).query.query, '');
  h.unmount();
});

test('manual refresh and realtime bypass the delay without leaving a duplicate scheduled search', () => {
  const h = harness(); h.render('');
  const result = h.render('Тест');
  void result.refresh();
  assert.equal(h.calls.length, 2);
  assert.equal(h.timers.size, 0);
  h.render('Тест 2'); void h.invalidate(); h.tick();
  assert.equal(h.calls.length, 3);
  assert.equal(h.calls.at(-1).query.query, 'Тест 2');
  h.unmount();
});

test('old responses and errors cannot overwrite a new search or update an unmounted screen', async () => {
  const h = harness(); h.render(''); h.render('Новий');
  h.calls[0].resolve([{ id: 'old' }]); await flush();
  assert.equal(h.writes.some(w => w.status === 'success'), false);
  h.tick(); void h.invalidate();
  h.calls[2].resolve([{ id: 'new' }]); await flush();
  h.calls[1].reject(Error('stale error')); await flush();
  assert.deepEqual(h.writes.at(-1).users, [{ id: 'new' }]);
  void h.invalidate(); h.unmount();
  const count = h.writes.length;
  h.calls[3].resolve([]); await flush();
  assert.equal(h.writes.length, count);
});

test('default shared-hook consumers remain immediate and unmount cancels delayed searches', () => {
  const h = harness(); h.render('', 'all', 0); h.render('Т', 'all', 0);
  assert.equal(h.calls.length, 2);
  h.render('Те'); h.unmount(); h.tick();
  assert.equal(h.calls.length, 2);
});
