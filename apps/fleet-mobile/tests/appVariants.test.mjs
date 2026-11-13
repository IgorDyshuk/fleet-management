import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const configure = require('../app.config.js');
const { expo: config } = require('../app.json');

test('beta identity is isolated from development and uses store push entitlement', () => {
  const previous = process.env.APP_VARIANT;
  const originalConfig = structuredClone(config);
  try {
    process.env.APP_VARIANT = 'beta';
    const beta = configure({ config });
    assert.equal(beta.name, 'R.I.P Fleet Beta');
    assert.equal(beta.ios.bundleIdentifier, 'ua.dp.rip.fleet.beta');
    assert.equal(beta.android.package, 'ua.dp.rip.fleet.beta');
    assert.notEqual(beta.ios.bundleIdentifier, config.ios.bundleIdentifier);
    assert.notEqual(beta.android.package, config.android.package);
    assert.notEqual(beta.scheme, config.scheme);
    assert.equal(beta.ios.entitlements['aps-environment'], 'production');
    assert.deepEqual(beta.plugins, config.plugins);
    assert.deepEqual(config, originalConfig);
    assert.deepEqual(beta.ios.infoPlist, {
      ...config.ios.infoPlist,
      CFBundleDisplayName: 'RIP Beta',
    });
    assert.equal(config.ios.entitlements['aps-environment'], 'development');
    process.env.APP_VARIANT = 'development';
    assert.equal(configure({ config }), config);
    delete process.env.APP_VARIANT;
    assert.equal(configure({ config }), config);
    process.env.APP_VARIANT = 'typo';
    assert.throws(() => configure({ config }), /Unsupported APP_VARIANT/);
  } finally {
    if (previous === undefined) delete process.env.APP_VARIANT;
    else process.env.APP_VARIANT = previous;
  }
});
