import assert from 'node:assert/strict';
import test from 'node:test';
import { createPreviewSession } from '../src/features/workspace/previewSession.ts';
import { nextLoginValue, loginDisplayValue, loginErrorMessage } from '../src/features/workspace/loginModel.ts';

test('hybrid login preserves service names, formats phone and rejects overflow', () => {
  assert.equal(loginDisplayValue(''), '+38');
  assert.equal(nextLoginValue('0671112204'), '+380671112204');
  assert.equal(loginDisplayValue('+380671112204'), '+38 (067) 111 22 04');
  assert.equal(nextLoginValue('admin.fleet'), 'admin.fleet');
  assert.equal(nextLoginValue('+38 admin.fleet'), 'admin.fleet');
  assert.equal(nextLoginValue('+3806711122045'), null);
});

test('preview sign-in validates mobile credentials and logout clears the session', async () => {
  const session = createPreviewSession();
  assert.equal(await session.restore(), null);
  await assert.rejects(session.signIn('+380671112204', 'wrong'), { code: 'INVALID_CREDENTIALS' });
  assert.equal(await session.restore(), null);
  const user = await session.signIn('+38 (067) 111 22 04', 'DispatcherDemo2026!');
  assert.equal(user.role, 'dispatcher');
  assert.equal(user.firstName, 'Марія');
  assert.equal('accessToken' in user, false);
  assert.equal((await session.restore()).id, user.id);
  await session.signOut();
  assert.equal(await session.restore(), null);
  assert.equal(await createPreviewSession().restore(), null);
});

test('other mobile roles cannot open the dispatcher preview', async () => {
  const session = createPreviewSession();
  await assert.rejects(session.signIn('+380671112201', 'LogistDemo2026!'), { code: 'DISPATCHER_ONLY' });
  assert.equal(await session.restore(), null);
});

test('login errors have user-readable copy without raw error details', () => {
  assert.match(loginErrorMessage({ code: 'INVALID_CREDENTIALS' }), /Перевірте логін і пароль/);
  assert.match(loginErrorMessage({ code: 'DISPATCHER_ONLY' }), /лише диспетчеру/);
  assert.match(loginErrorMessage({ kind: 'network' }), /Немає зв’язку/);
});
