# R.I.P Fleet Beta release configuration

Current distribution decisions and the full release sequence are maintained in
[mobile-release-plan.md](mobile-release-plan.md). Production uses an individual
customer-owned account and iOS Unlisted distribution; ABM/Miradore is superseded.

Confirmed identity: `R.I.P Fleet Beta`, iOS bundle ID and Android package
`ua.dp.rip.fleet.beta`. The future production identity is `ua.dp.rip.fleet`.
Production branching and release follow acceptance of Core MVP without GPS.

## Configuration

- The November 18, 2026 Beta update uses app version `0.2.0` and includes
  permanent worker deletion. The build number is incremented separately by EAS.
- `apps/fleet-mobile/app.json` holds shared settings and the existing local
  development identity.
- `apps/fleet-mobile/app.config.js` selects Beta with `APP_VARIANT=beta`.
- EAS profile `beta` selects store distribution, the EAS `preview` environment,
  HTTP API mode, and automatic remote build-number/versionCode increments.
- The Beta push entitlement is `production`: TestFlight uses the production
  APNs environment even though the application connects to a staging API.
- Expo project ownership and project ID have not been changed.

Run EAS commands from `apps/fleet-mobile`. Generated `ios/` and `android/`
directories are ignored by Git. Local native projects previously generated for
development do not automatically acquire the Beta identity; regenerate using
the selected variant before a local Beta native build. Verify that EAS uploads
exclude generated native directories so cloud builds generate them from config.

## Remaining prerequisites before build/upload

1. Register the explicit Beta App ID with Push Notifications in the customer's
   Apple team and create its App Store Connect record.
2. Configure signing, APNs credentials and the submission target for that record.
3. The current Beta uses the explicitly approved temporary API
   `https://3bdd-91-141-99-12.ngrok-free.app`, set in the Beta build profile
   for the November 18, 2026 update with permanent worker deletion.
   Keep the backend and tunnel running for testing. Replace this URL with the
   permanent server in a subsequent build and test an in-place TestFlight
   update. Local `.env.local` is not the cloud build's configuration.
4. For Android, register the Beta package in Firebase, supply the matching
   client config, and configure FCM V1 credentials in EAS.
5. Verify resolved config, build, then test actual device registration, delivery
   and navigation through TestFlight/Google Play testing.

The Beta App ID and App Store Connect record were created by the user.
The submission profile targets App Store Connect Apple ID `6834042677`.
No credentials or store records are created by this configuration.
The profile is preparatory, not evidence that the release prerequisites passed.

## Repeat Beta release

Verify the backend URL in `build.beta.env`, resolved Beta identity, tests and
the app version before building. EAS increments the remote build number.

```bash
npx --yes eas-cli@latest build --platform ios --profile beta --auto-submit-with-profile beta --non-interactive --no-wait
```

If submitting an existing build separately, explicitly select the Beta variant:
the submit profile does not set the build profile's `APP_VARIANT` for local
dynamic config resolution.

```bash
APP_VARIANT=beta npx --yes eas-cli@latest submit --platform ios --profile beta --id BUILD_ID --non-interactive --wait
```

Do not add `--what-to-test` unless the EAS plan supports changelog submission
(Enterprise at the November 18 release). Add testing notes in App Store Connect
instead. A failed submission schedule does not mean the build failed; reuse its
build ID rather than starting another build.
