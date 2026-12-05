import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { DeferredViewRefresh } from '../src/state/DeferredViewRefresh.ts';

const source = await readFile(new URL('../src/state/ReadViewActivity.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;

test('hidden events coalesce and visible views continue refreshing immediately', async () => {
  const gate = new DeferredViewRefresh(); let reads = 0;
  const read = () => { reads++; };
  await gate.invalidate(read); await gate.invalidate(read); await gate.invalidate(read);
  assert.equal(reads, 0);
  gate.setActive(true); await gate.flush(read); await gate.flush(read);
  assert.equal(reads, 1);
  await gate.invalidate(read);
  assert.equal(reads, 2);
  gate.setActive(false); gate.setActive(true); await gate.flush(read);
  assert.equal(reads, 2);
});

test('failed catch-up retains invalidation for retry', async () => {
  const gate = new DeferredViewRefresh();
  await gate.invalidate(() => {}); gate.setActive(true);
  await assert.rejects(gate.flush(() => { throw Error('offline'); }));
  let reads = 0; await gate.flush(() => { reads++; });
  assert.equal(reads, 1);
});

test('visibility hook defers hidden reads, catches up on activation, and uses the latest callback', async () => {
  const refs = []; let cursor = 0, active = false, cleanup, reads = [];
  const exports = {};
  const react = {
    createContext: value => value, useContext: () => active,
    useRef: value => { const i = cursor++; return refs[i] ??= { current: value }; },
    useEffect: fn => fn(), useCallback: fn => fn,
  };
  new Function('require', 'exports', compiled)(name => {
    if (name === 'react') return react;
    if (name === 'expo-router') return { useFocusEffect: fn => { cleanup = fn(); } };
    if (name === './DeferredViewRefresh') return { DeferredViewRefresh };
    throw Error(name);
  }, exports);
  const render = (visible, label) => {
    cleanup?.(); active = visible; cursor = 0;
    return exports.useDeferredViewRefresh(() => { reads.push(label); });
  };
  const invalidate = render(false, 'old');
  await invalidate(); await invalidate(); assert.deepEqual(reads, []);
  render(true, 'new'); assert.deepEqual(reads, ['new']);
  await invalidate(); assert.deepEqual(reads, ['new', 'new']);
  cleanup(); await invalidate(); assert.equal(reads.length, 2);
  render(true, 'returned'); assert.equal(reads.at(-1), 'returned');
});
