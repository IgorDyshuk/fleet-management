// app.json remains the shared configuration and local development default.
module.exports = ({ config }) => {
  const variant = process.env.APP_VARIANT || 'development';
  if (!['development', 'beta'].includes(variant)) {
    throw new Error(`Unsupported APP_VARIANT: ${variant}`);
  }
  if (variant === 'development') return config;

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
    },
  };
};
