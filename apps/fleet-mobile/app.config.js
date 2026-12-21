// app.json remains the shared configuration and local development default.
module.exports = ({ config }) => {
  const variant = process.env.APP_VARIANT || 'development';
  if (!['development', 'beta', 'production'].includes(variant)) {
    throw new Error(`Unsupported APP_VARIANT: ${variant}`);
  }
  const productionProjectId = '0ea487c0-ce8c-452b-ae29-255c2415c757';
  const productionApi = 'https://fleet-169-58-244-14.sslip.io';
  const profile = process.env.EAS_BUILD_PROFILE;
  if (profile && ['development', 'beta', 'production'].includes(profile) && profile !== variant) {
    throw new Error('EAS build profile does not match APP_VARIANT');
  }
  const expectedProjectId = variant === 'production' ? productionProjectId : config.extra?.eas?.projectId;
  const suppliedProjectId = process.env.EXPO_PUBLIC_EXPO_PROJECT_ID?.trim();
  if (suppliedProjectId && suppliedProjectId !== expectedProjectId) {
    throw new Error('EXPO_PUBLIC_EXPO_PROJECT_ID does not match APP_VARIANT');
  }
  const api = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, '');
  if (variant === 'production') {
    if (process.env.EXPO_PUBLIC_API_MODE !== 'http' || api !== productionApi) {
      throw new Error('Production requires HTTP mode and the approved Production API root');
    }
  } else if (api) {
    let url;
    try { url = new URL(api); } catch { throw new Error('Invalid API URL'); }
    if (url.hostname === new URL(productionApi).hostname) {
      throw new Error('Development and Beta must not use the Production backend');
    }
  }
  if (variant === 'development') return config;

  if (variant === 'production') {
    return {
      ...config,
      name: 'RIP Fleet',
      slug: 'rip-fleet-production',
      scheme: 'ripfleet',
      extra: {
        ...config.extra,
        eas: {
          ...config.extra?.eas,
          projectId: '0ea487c0-ce8c-452b-ae29-255c2415c757',
        },
      },
      ios: {
        ...config.ios,
        bundleIdentifier: 'ua.dp.rip.fleet',
        entitlements: {
          ...config.ios?.entitlements,
          'aps-environment': 'production',
        },
      },
      android: {
        ...config.android,
        package: 'ua.dp.rip.fleet',
        googleServicesFile: './google-services.production.json',
      },
    };
  }

  return {
    ...config,
    name: 'R.I.P Fleet Beta',
    scheme: 'ripfleet-beta',
    ios: {
      ...config.ios,
      bundleIdentifier: 'ua.dp.rip.fleet.beta',
      infoPlist: {
        ...config.ios?.infoPlist,
        CFBundleDisplayName: 'RIP Beta',
      },
      entitlements: {
        ...config.ios?.entitlements,
        'aps-environment': 'production',
      },
    },
    android: {
      ...config.android,
      package: 'ua.dp.rip.fleet.beta',
      googleServicesFile: './google-services.beta.json',
    },
  };
};
