# Health Age: macOS automatic updates

> **Status: not production-ready yet.** The code is written and tested on Windows. No signed macOS
> build has been made, hosted, downloaded, installed or updated. Do not publish an update until
> every check in [section 3](#3-test-on-a-mac-before-the-first-release) passes on an Apple Silicon
> Mac and on an Intel Mac.

This covers the directly distributed DMG/ZIP build for macOS only. Windows (Microsoft Store and
installer), iOS and Android update exactly as before. Signing prerequisites and general release
checks are in [MACOS_BUILD_GUIDE.md](MACOS_BUILD_GUIDE.md).

## 1. How it works

What the person sees:

1. About 10 seconds after launch (and every 6 hours while open) the app looks for an update.
2. A notice shows the current and the new version, with **Update Now** and **Later**.
3. **Update Now** downloads in the background with a percentage. The app stays usable, and the
   download can be cancelled.
4. When it is ready, **Install and Restart** closes the app, installs and reopens it.

Nothing downloads without **Update Now**, and nothing restarts without **Install and Restart**.
**About** has the same controls plus **Check for Updates**, **Retry** and the existing
**Download Latest Version** link.

The pieces:

```
About screen / notice / required-update screen
        │  DesktopUpdatePanel.tsx, desktopUpdater.ts
        ▼
window.healthAgeDesktop.updater          electron/preload.cjs (macOS only)
        │  getState, check, download, cancel, install: no arguments
        ▼
electron/updaterIpc.cjs                  checks the sender, owns timers and log
        ▼
electron/updaterService.cjs              one state machine, one operation at a time
        ▼
electron-updater ──HTTPS──► https://healthage.healthexporesources.com/download/updates/mac/
        ▼
macOS (Squirrel.Mac)                     verifies the code signature, replaces the app, restarts
```

Security:

- Only the app's own page in the main window can call the updater, and it cannot say what to
  download, from where, or what to run.
- The update address is fixed in the app. Every request the updater makes outside that folder is
  cancelled, redirects included.
- `latest-mac.yml` is validated before use, the download is checked against its SHA-512, and macOS
  refuses an update that is not signed by the same developer as the installed app.
- `contextIsolation` stays on and `nodeIntegration` stays off.

The existing server-side announcement (Admin → App Updates) still works. When the updater has an
update, its notice replaces the announcement's. If an announcement arrives before the feed has the
version, **Update Now** opens the download page as before.

### What the release team needs to know about version 1.0.5

1.0.5 has no updater. **Those users must download and install the next DMG by hand, once.** The
first update that installs itself is the one after that (for example 1.0.6 by hand, then 1.0.7
automatically).

## 2. Packaging requirements

### Signing and notarization

Mandatory. macOS will not install an update into an unsigned app, and the build now stops if it
cannot sign (`forceCodeSigning`).

The release team must supply:

- An Apple Developer Program membership.
- A **Developer ID Application** certificate and its private key. **Use the same Apple team for
  every release.** A copy signed by one team cannot update to a build signed by another.
- Notarization credentials (one of the sets below).

Hardened runtime and the entitlements in `build/` are already configured and unchanged.

### Environment variables

Set these in the release shell or CI secret store. Never commit them.

| Variable | Needed for |
|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | Always. The production API (`https://healthage.healthexporesources.com`). |
| `CSC_LINK`, `CSC_KEY_PASSWORD` | Signing from a `.p12` file (CI). Not needed if the certificate is in the Mac's keychain. |
| `APPLE_API_KEY` (path to the `.p8`), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` | Notarization, preferred. |
| or `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarization, alternative. |
| or `APPLE_KEYCHAIN_PROFILE` (optionally `APPLE_KEYCHAIN`) | Notarization, alternative. |

The installed app needs no environment variables.

If notarization credentials are missing, electron-builder only prints
`skipped macOS notarization` and carries on. `npm run release:mac:feed` catches this.

### Build commands

On a Mac, from `Healthapp`:

```bash
npm ci

# A release: both architectures, DMG + ZIP + latest-mac.yml, into release-mac/
npm run dist:mac:release

# Check it and collect the files to upload into release-mac/update-feed/
npm run release:mac:feed
```

`release-mac/` then contains:

| File | Use |
|---|---|
| `Health Age-<version>-arm64.dmg`, `Health Age-<version>-x64.dmg` | The download page (same names as today). |
| `Health-Age-<version>-arm64.zip`, `…-x64.zip` and their `.blockmap` | Automatic updates. |
| `latest-mac.yml` | Tells installed apps what the newest version is. |
| `update-feed/` | Exactly what to upload to the update folder. |

Build both architectures in **one** run. Two separate runs each overwrite `latest-mac.yml` with one
architecture. `npm run dist:mac:arm64` and `dist:mac:x64` still make a single DMG, but that output
cannot be published as an update.

`release:mac:feed` refuses to continue unless both ZIPs match their checksums, both apps are
Developer ID signed and notarized, both point at the production update address, and the version
matches `package.json`.

## 3. Test on a Mac before the first release

These test builds are named **Health Age Update Test**, have their own app id and data folder, and
update only from a server on the same Mac. They need the Developer ID certificate but not
notarization, so build them on the Mac you are testing on (macOS blocks an un-notarized app that
came from somewhere else). Nothing here publishes anything.

```bash
export EXPO_PUBLIC_API_BASE_URL="<API the test app should use>"
npm run dist:mac:update-test -- 1.0.90     # the copy to install
npm run dist:mac:update-test -- 1.0.91     # the update it should find
```

1. **Quit the real Health Age.** Both apps use local port 28719.
2. Open `release-mac-test/1.0.90/Health Age Update Test-1.0.90-<arch>.dmg` and drag the app to
   Applications.
3. Before updating, put some data in it: sign in, create a report, change the language.
4. Serve the newer build, slowed down so progress is visible:

   ```bash
   node scripts/serve-update-feed.cjs release-mac-test/1.0.91 --throttle 2000
   ```

5. Open the app and work through the table.

| # | Scenario | How | Expected |
|---|---|---|---|
| 1 | No update | Serve `release-mac-test/1.0.90`, then About → Check for Updates | Says this is the latest version |
| 2 | Server unavailable | Stop the server, Check for Updates | A connection error; the app keeps working |
| 3 | Invalid metadata | `mkdir /tmp/bad-feed && echo "not valid" > /tmp/bad-feed/latest-mac.yml`, serve `/tmp/bad-feed`, Check for Updates | An error; nothing downloads |
| 4 | Update available | Serve 1.0.91, relaunch the app | Notice after about 10 s showing 1.0.90 and 1.0.91 |
| 5 | Progress and cancel | Update Now, then Cancel download | Percentage rises; cancelling stops it and offers the update again |
| 6 | Interrupted download | Update Now, stop the server halfway; restart it, Retry | An error with Retry; Retry completes |
| 7 | Correct architecture | Watch the server's log during a download | Apple Silicon fetches `…-arm64.zip`, Intel fetches `…-x64.zip` |
| 8 | Install and restart | Install and Restart | The app closes and reopens by itself |
| 9 | Version after update | About | 1.0.91 |
| 10 | Data preserved | Look at what you made in step 3 | Still signed in, report and language intact |
| 11 | Launch after update | Quit (Cmd+Q) and open again | Opens normally, no update offered |
| 12 | Run from the disk image | Quit the installed copy, serve 1.0.91, open the 1.0.90 app straight from the DMG, Update Now | Explains the app must be moved to Applications |

**Run the whole table on an Apple Silicon Mac and on an Intel Mac.** The update log is in
`~/Library/Logs/Health Age Update Test/updater.log`.

### What has already been tested (on Windows)

- `npm test`: the updater's state machine, address and metadata checks, IPC sender check, preload
  bridge, release-folder checks and UI state logic.
- The real `electron-updater` macOS code against a local server, with the platform faked: no update,
  update found, progress, cancel, retry, interrupted download, wrong checksum, invalid metadata,
  missing file, server down, files or redirects pointing elsewhere, and choice of arm64 or x64.
- The real app window with that updater: the notice, About and the required-update screen.
- A packaged Windows build starts and has no updater.

**Not tested at all:** a macOS build, signing, notarization, the actual install and restart (a failed
install was only simulated), Apple Silicon hardware, and data after a real update.

## 4. Production deployment

### Hosting

```
https://healthage.healthexporesources.com/download/
├── the existing download page and DMGs            (unchanged)
└── updates/mac/                                   (new)
    ├── latest-mac.yml                             replaced at each release
    ├── Health-Age-1.0.6-arm64.zip
    ├── Health-Age-1.0.6-arm64.zip.blockmap
    ├── Health-Age-1.0.6-x64.zip
    ├── Health-Age-1.0.6-x64.zip.blockmap
    └── earlier versions' zips and blockmaps       (keep them)
```

The server must:

- Serve these over HTTPS **directly from this folder**. A redirect to a CDN or another path is
  blocked by the app.
- Support range requests (the current server does).
- Send `Cache-Control: no-cache` for `latest-mac.yml`, so a new release (or a rollback) is seen at
  once.
- Keep `updates/` when the website is redeployed.

No backend, database or API change is needed.

### Releasing

1. Section 3 has passed on both kinds of Mac.
2. Raise the version (it must be higher than anything already published):

   ```bash
   npm version 1.0.6 --no-git-tag-version
   ```

3. Set the environment variables, then `npm ci`, `npm test`, `npm run dist:mac:release`.
4. `npm run release:mac:feed`. Stop if it reports anything.
5. Install each DMG from `release-mac/` on a matching Mac and run the release checks in
   [MACOS_BUILD_GUIDE.md](MACOS_BUILD_GUIDE.md).
6. Save a copy of the `latest-mac.yml` that is live now (there is none the first time). It is your
   rollback.
7. Upload the contents of `release-mac/update-feed/`: ZIPs and blockmaps first, **`latest-mac.yml`
   last**. Installed apps see the update the moment that file arrives.
8. Check it:

   ```bash
   curl -sS https://healthage.healthexporesources.com/download/updates/mac/latest-mac.yml
   curl -sSI https://healthage.healthexporesources.com/download/updates/mac/Health-Age-1.0.6-arm64.zip
   ```

9. Add the new DMGs to the download page the way you do today. Do not delete earlier releases.
10. Only now, if you want an announcement as well, publish it in Admin → App Updates.

Do not change the app's `appId` (`com.wtt.healthage`), its name, or port 28719. Users' data is tied
to them.

## 5. Rollback

1. **Stop offering the bad version:** upload the `latest-mac.yml` you saved in step 6. For the first
   release, delete `latest-mac.yml`. A copy that has already downloaded the update can still install
   it until it is restarted.
2. **Copies already updated stay on it.** The app never downgrades. Fix the problem and release it
   with a **higher** version number.
3. Never upload different files under a version number that was already published.
4. One person who needs the old version now can download its DMG and replace the app in
   Applications. Their data stays.
5. Point the download page back at the previous DMGs.

## 6. When an update fails

The app shows a plain message, and **Download Latest Version** always works as a way out. Details are
in `~/Library/Logs/healthage/updater.log`.

| Log says | Likely cause |
|---|---|
| `(network)` | No connection, or the download was cut off |
| `(server)` | `latest-mac.yml` or a ZIP is missing or the server returned an error |
| `(invalid-metadata)` | `latest-mac.yml` is wrong, or points outside the update folder |
| `(checksum)` | A ZIP was changed or half-uploaded after `latest-mac.yml` was written |
| `(signature)` | The new build is not signed by the same Apple team as the installed one |
| `(location)` | The app is running from the disk image or Downloads; move it to Applications |
| `(disk-space)` | The Mac is out of space |
| `blocked a request outside the official update folder` | The server redirected somewhere else |
