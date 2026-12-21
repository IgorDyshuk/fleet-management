// app.json remains the shared configuration and local development default.
module.exports = ({ config }) => {
  const variant = process.env.APP_VARIANT || 'development';
  if (!['development', 'beta', 'production'].includes(variant)) {
    throw new Error(`Unsupported APP_VARIANT: ${variant}`);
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
