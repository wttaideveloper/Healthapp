# Health Age macOS Direct Distribution Guide

This guide documents the configuration and Mac-side steps for separate Apple Silicon (`arm64`) and Intel (`x64`) DMG installers. It does not change the Windows installer, AppX packaging, iOS, Android, or App Store workflows. Configuration alone does not mean that an artifact has been built, signed, notarized, stapled, or tested.

## Prerequisites

- A Mac with a supported Node.js 22.12.0+ installation and npm.
- Xcode command-line tools.
- Access to the Health Age repository and its committed `package-lock.json`.
- The production value of `EXPO_PUBLIC_API_BASE_URL` supplied through the release shell or CI secret store. Do not commit it to an environment file for release use. The release guard permits only the verified production hostname `healthage.healthexporesources.com`, established from the committed EAS profiles. The API client supports either the host root or its `/api/v1` base path.
- A Developer ID Application certificate available to the Mac keychain or CI runner. Do not hardcode a certificate identity in this repository.
- Apple notarization credentials supplied securely. electron-builder 26.15.3 supports Apple API-key, Apple-ID/app-specific-password, or keychain-profile credentials; prefer the API-key approach.

## macOS icon

`build/icon.icns` was generated from the current 1024x1024 application artwork at `assets/healthAge_Icon.png`. If branding changes, regenerate the ICNS file on a Mac from approved 1024x1024 artwork:

```bash
mkdir -p /tmp/HealthAge.iconset
sips -z 16 16 assets/healthAge_Icon.png --out /tmp/HealthAge.iconset/icon_16x16.png
sips -z 32 32 assets/healthAge_Icon.png --out /tmp/HealthAge.iconset/icon_16x16@2x.png
sips -z 32 32 assets/healthAge_Icon.png --out /tmp/HealthAge.iconset/icon_32x32.png
sips -z 64 64 assets/healthAge_Icon.png --out /tmp/HealthAge.iconset/icon_32x32@2x.png
sips -z 128 128 assets/healthAge_Icon.png --out /tmp/HealthAge.iconset/icon_128x128.png
sips -z 256 256 assets/healthAge_Icon.png --out /tmp/HealthAge.iconset/icon_128x128@2x.png
sips -z 256 256 assets/healthAge_Icon.png --out /tmp/HealthAge.iconset/icon_256x256.png
sips -z 512 512 assets/healthAge_Icon.png --out /tmp/HealthAge.iconset/icon_256x256@2x.png
sips -z 512 512 assets/healthAge_Icon.png --out /tmp/HealthAge.iconset/icon_512x512.png
sips -z 1024 1024 assets/healthAge_Icon.png --out /tmp/HealthAge.iconset/icon_512x512@2x.png
iconutil -c icns /tmp/HealthAge.iconset -o build/icon.icns
```

## Build environment

The macOS scripts reject a missing, malformed, non-HTTPS, credential-bearing, local/development, arbitrary, or lookalike API hostname before creating the Expo web export. The guard compares the normalized hostname exactly against the approved production hostname above; it does not use substring or suffix matching. Set the verified production API URL only in the release environment:

```bash
export EXPO_PUBLIC_API_BASE_URL="<production API URL>"
```

The release build uses the web Stripe flow. It does not use the Mac Catalyst billing-mode setting or change existing StoreKit/RevenueCat behavior.

## Dependency installation

Run on the Mac from `Healthapp`:

```bash
npm ci
```

## Architecture-specific DMGs

> **For a release that installed apps should update to automatically, follow
> [MACOS_AUTO_UPDATE.md](MACOS_AUTO_UPDATE.md) instead** (`npm run dist:mac:release`). The commands
> below build a single DMG, which cannot be published as an update.

With the signing and notarization prerequisites in place, run one command per architecture:

```bash
npm run dist:mac:arm64
npm run dist:mac:x64
```

Each command validates the release API URL, creates a fresh Expo web export, and invokes electron-builder with the corresponding architecture and DMG target. Do not run them from Windows and do not claim success until the resulting DMG has been tested on matching hardware.

## Signing and notarization

`build.mac` enables hardened runtime, uses `build/entitlements.mac.plist` for the app and `build/entitlements.mac.inherit.plist` for helper processes, and enables electron-builder's built-in notarization integration. This configuration does not complete signing or notarization by itself.

Before a release, ensure the build environment contains one supported credential set for notarization and an available Developer ID Application signing certificate. Credentials, certificates, private keys, and signing identities must remain in the Keychain or CI secret store and must never be committed.

If the signing certificate or notarization credentials are unavailable, stop before release. An unsigned or unstapled public DMG is not an acceptable substitute.

## Verification on the Mac

Replace placeholders with the generated application and DMG paths:

```bash
codesign --verify --deep --strict --verbose=2 "<Health Age.app>"
spctl --assess --type execute --verbose "<Health Age.app>"
xcrun stapler validate "<Health Age.dmg>"
shasum -a 256 "<Health Age.dmg>"
```

Retain the SHA-256 checksum with the release notes. Actual signing, notarization, stapling, Gatekeeper verification, and one clean installation per architecture remain required Mac-side release steps.

## Functional release testing

On both Apple Silicon and Intel Macs:

1. Install the DMG to Applications, launch it from Finder, quit, and relaunch it.
2. Verify Gatekeeper acceptance after notarization and stapling.
3. Sign up, sign in, sign out, restore a session, and verify production API connectivity.
4. Complete a health assessment, create history, group/search reports, and verify local persistence.
5. Download a blank questionnaire and a blank report template (Print screens, both A4 and US Letter, with and without a logo/contact details set in Report Settings). Each must open a native Save dialog that starts in Downloads (or the folder last used in that session) with a `.pdf` name; after saving, a confirmation must show the file name and its folder with a **Show in Finder** button that reveals the file. Cancelling the dialog must show nothing, and nothing may be reported as saved before the file exists. Open each saved PDF in Preview. CSV exports are not covered by this flow and still use the plain browser download, so confirm separately where those land.
6. Test the report's **Save PDF** and **Share Report** buttons, both from a freshly generated report and from History → View. Save PDF must open a native Save dialog and write a PDF that opens in Preview with the full report (gradient header and coloured cards included); after saving, the confirmation must show the file name and folder, and **Show in Finder** must reveal the file; cancelling the dialog must show nothing. Share Report must open the macOS share sheet (try Mail, Messages and AirDrop) with the PDF attached. These actions run through the Electron preload/IPC bridge (`electron/preload.cjs`, `electron/reportPdf.cjs`), so test them in the packaged, signed app, not only in `npm run electron`.
7. Complete Stripe Checkout, return to the application, confirm entitlement refresh, open the Billing Portal, return, and test cancellation handling.
8. Test external legal/support links, offline behavior, macOS window close/reopen behavior, and uninstall/reinstall behavior.
9. Test scrolling at reduced window sizes. On the Home screen, drag the window through widths of roughly 1200, 1000, 880, 800 and 700 at heights of about 700 and 800 (the minimum is 390 x 700): the full page (headline, **Start Assessment**, hero image) must always be reachable by trackpad or wheel scrolling, with no clipped content and no second competing scroll area. Repeat on History, a report, the questionnaire and the Print screens, and confirm that resizing across the 900 px shell switch does not reset the screen you are on. Check Windows and a browser as well.
10. Test that data survives relaunches (the stable-origin fix in `electron/main.cjs`). Sign in, generate a report, confirm it is in History, quit completely (Cmd+Q), relaunch: you must still be signed in with the report in History. Repeat after signing out and back in to the same account (History must reappear), and after signing in as a *different* account (it must NOT show the first account's reports, and must not be offered them). Close the window with the red button and reopen from the Dock (it must load with the same data); launch a second copy (it must only bring the first window forward). Occupy port 28719 with another program and launch: the app must ask Retry / temporary session / Quit and must not open on an empty store by itself; a temporary session must say so in its title and save nothing.
11. **Legacy history recovery is DEFERRED in this release** (`RECOVERY_DEFERRED`): verify instead that it is really off. Launch on a profile that has `Health Age Storage Backups/` and/or `Health Age Recovered History/` from an earlier build: nothing in them may change or disappear, no new `local-storage-*` or `incomplete-*` folder may appear, no hidden window may exist (Task Manager / Activity Monitor), and History must show no recovery notices. (The old recovery test procedure only applies after the feature is re-enabled in a later phase.)
12. Test that the packaged desktop app boots and loads its own assets (the `/app` base-path mapping in `electron/staticPaths.cjs`): build with `npm run build:web`, launch the packaged app, and confirm the app renders rather than a blank window. In the DevTools Network tab every `/app/_expo/static/js/web/*.js` and `/app/assets/...` request must be 200 with the right content type (not `text/html`), and `http://127.0.0.1:28719/app` and `/app/` must load the app. A request such as `/../package.json` or `/app/../package.json` must not return a file.
13. Test window lifecycle with recovery running: launch an install that has unresolved recovery candidates, close the main window while the scan is running. On macOS the app must stay in the Dock and clicking the Dock icon must reopen a window; on Windows the app must exit (no hidden process left in Task Manager) and launching it again must open a window. With the app open, launch it a second time: the existing window must be focused; with the window closed but the process alive (macOS), a second launch must open one. There must never be more than one hidden recovery window.
14. Test per-account groups: with two accounts and a guest on one machine, create groups and add reports in each; each must see only its own groups and reports (including empty groups), a stale Group Details screen must clear the moment the account changes, deleting a group must never remove anything of another account's, and pre-existing unassigned reports and groups must be listed for nobody (a guest included) while staying in storage. On native, confirm the `groups.owner_id` column appears after first launch and existing groups were not deleted.
15. Test authentication states: sign in, then go offline (or block the API host) and relaunch: you must stay signed in, Account must show the "couldn't confirm your sign-in" notice, and reconnecting must clear it within a minute or via **Try again**. A 5xx/429 from `/auth/me` must behave the same. Revoke the token server-side (or use an expired one) and relaunch online: only then must you be signed out.
16. Test the guest-to-account transfer: signed out, create two reports and a group containing one; sign in to an account: the confirmation must appear (not at launch). Choose **Not now**: nothing moves and History shows the notice with **Review...**. Choose **Move**: the reports and the group appear in History under that account, the same group links are intact, and after signing out a guest sees none of them. Repeat with a second account: it must see none of the first account's reports. Force a failure (disk full / read-only storage) and confirm the guest data is unchanged and an error is shown.
17. Test central 401 handling: while signed in and online, revoke the session on the server (or edit the stored token) and trigger any authenticated action (Account > Refresh Access): the app must re-validate and sign you out, History and groups must still be there after signing back in, and navigation must be back at Home (Back must not reach a report of the signed-out account). A 403/5xx/offline must not sign you out. Put the app to sleep or minimise it for over 5 min and bring it back: it must re-validate quietly. Start offline as a Pro user, then go online: entitlement must refresh within a minute.
18. Test scrolling and keyboard: on a small phone (iPhone SE size) and a 390 x 700 desktop window, SignIn, SignUp (with validation errors showing), ForgotPassword, VerifyEmail and the native Print screen must scroll so every field and the primary button stay reachable, including with the keyboard open and with a long (translated / Arabic) notice.
19. Test the Electron security policy: from DevTools in a dev build or a crafted link, `window.open('file:///...')`, `javascript:` and custom protocols must do nothing; an `https://` link opens the default browser; navigating the window to another origin is blocked; the Network panel must show every `/app/...` response with a `Content-Security-Policy` header and no CSP violations in the console while using sign-in, history, PDF save, template download, logo upload, purchase and language switching. A request for a camera/microphone/location permission must be denied.
20. Test the groups migration on an upgraded install (a device with existing reports and groups from a build before `owner_id`): after first launch `health_reports_pre_group_owner.db` must exist next to `health_reports.db` and contain the same reports and groups; existing groups remain in the database but are listed for nobody; creating a group works; making the snapshot fail (no free space) must leave the schema untouched and show the Groups error with **Retry**, and free space plus **Retry** must complete the migration. A new install must not create a snapshot.

## Release handoff

For each architecture provide:

- DMG filename, version, architecture, and SHA-256 checksum.
- Release notes and known limitations.
- Confirmation of signing, notarization, stapling, Gatekeeper, and matching-hardware test results.

The public download page and artifact hosting are outside this phase and must be implemented in the correct website repository after it is identified.
