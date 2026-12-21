import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const make = require('../app.config.js');
const config = require('../app.json').expo;
const eas = require('../eas.json');
const keys = ['APP_VARIANT', 'EXPO_PUBLIC_API_MODE', 'EXPO_PUBLIC_API_BASE_URL', 'EXPO_PUBLIC_EXPO_PROJECT_ID', 'EAS_BUILD_PROFILE'];
function resolve(variant, overrides = {}) {
  const previous = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  try {
    for (const k of keys) delete process.env[k];
    Object.assign(process.env, eas.build[variant].env, overrides);
    return make({ config });
  } finally {
    for (const k of keys) {
      if (previous[k] === undefined) delete process.env[k];
      else process.env[k] = previous[k];
    }
  }
}
test('release profiles resolve with distinct application and EAS IDs', () => {
  const beta = resolve('beta'), production = resolve('production');
  assert.notEqual(beta.ios.bundleIdentifier, production.ios.bundleIdentifier);
  assert.notEqual(beta.extra.eas.projectId, production.extra.eas.projectId);
  assert.equal(production.name, 'RIP Fleet');
});
test('Production rejects missing, mock and unapproved API configuration', () => {
  for (const url of ['', 'http://localhost:3000', 'https://example.ngrok.dev', 'https://fleet-169-58-244-14.sslip.io/api/v1']) {
    assert.throws(() => resolve('production', { EXPO_PUBLIC_API_BASE_URL: url }));
  }
  for (const mode of ['', 'mock', 'shared_mock']) assert.throws(() => resolve('production', { EXPO_PUBLIC_API_MODE: mode }));
});
test('profiles reject cross-environment EAS IDs and mismatched build profiles', () => {
  assert.throws(() => resolve('production', { EXPO_PUBLIC_EXPO_PROJECT_ID: config.extra.eas.projectId }));
  assert.throws(() => resolve('beta', { EXPO_PUBLIC_EXPO_PROJECT_ID: eas.build.production.env.EXPO_PUBLIC_EXPO_PROJECT_ID }));
  assert.throws(() => resolve('beta', { EAS_BUILD_PROFILE: 'production' }));
});
test('Beta and local development reject Production backend', () => {
  for (const variant of ['beta', 'development']) assert.throws(() => resolve(variant, {
    EXPO_PUBLIC_API_BASE_URL: eas.build.production.env.EXPO_PUBLIC_API_BASE_URL + '/api/v1',
  }));
  assert.doesNotThrow(() => resolve('development'));
});
