# Health Age

**Health Age** is a cross-platform (iOS, Android, Web, Windows Desktop) Expo React Native app for **health-age assessments** and personalized report generation.

Users complete a step-by-step health questionnaire → the app calculates their **Health Age** vs **Actual Age** + **Potential Age** using a bundled Excel lookup table → generates a personalized PDF report with lifestyle recommendations, medical sources, and disclaimers.

Built by **Wisdom Tooth Technologies**.

---

## Core Features

| Feature | Description |
|---------|-------------|
| **Health Assessment Wizard** | 8-step flow collecting name, age, gender, height, weight, waist circumference, blood pressure, blood glucose — with unit toggles (metric/imperial) |
| **Lifestyle Questionnaire** | Follow-up questions on diet, exercise, sleep, smoking, alcohol, etc. for habit scoring |
| **Health Age Calculation** | Looks up `Health_Age_Table.xlsx` using age + habit score to derive health age delta |
| **Report Generation** | Displays Health Age, Potential Age, BMI, BP/glucose status, personalized recommendations, medical sources — with PDF export/share |
| **Report History** | List, view, search, filter, and delete past reports with pagination |
| **Report Groups** | Organize reports into groups with CSV export |
| **Premium (Pro)** | History, grouping, CSV export, blank questionnaire/report printing, report settings — gated behind subscription |
| **Multi-language** | 13 languages (English, Hindi, Spanish, Japanese, French, Chinese, Korean, Russian, Portuguese, German, Vietnamese, Malagasy, Danish, Tamil) |
| **Auth** | Email/password sign-up/sign-in with email verification via backend API |

---

## Screens / Flow

```
Splash → Language Selection → Intro (3 screens) → Sign In / Sign Up
                                                      ↓
                                              Drawer Navigator
                                           ┌──────────────────┐
                                           │ HomeScreen        │
                                           │ healthAgeTest     │ ← 8-step wizard
                                           │ QuestionsScreen   │ ← Lifestyle scoring
                                           │ InterestScreen    │ ← Score calculation
                                           │ ReportScreen      │ ← PDF view/export
                                           │ HistoryScreen     │ ← Report list/groups
                                           │ PurchaseScreen    │ ← Subscription
                                           │ ReportSettings    │
                                           │ PrintScreen       │
                                           │ AboutAppScreen    │
                                           └──────────────────┘
```

| Screen | Purpose |
|--------|---------|
| `healthAgeTest.tsx` | Vital signs collection wizard (8 steps) |
| `QuestionsScreen.tsx` | Lifestyle habits questionnaire |
| `InterestScreen.tsx` | Calculates total habit score from answers |
| `ReportScreen.tsx` | Health Age report display + PDF generation/sharing |
| `HistoryScreen.tsx` | Report list, groups, filtering, delete, CSV export |
| `HomeScreen.tsx` | Landing/home dashboard |
| `PurchaseScreen.tsx` | RevenueCat (native) / Stripe (web) subscription purchase |
| `ReportSettings.tsx` | Premium gated report preferences |
| `PrintScreen.tsx` | Blank questionnaire / report printing |
| `GroupDetailsScreen.tsx` | Reports within a group |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Framework** | Expo SDK 53, React Native 0.79 |
| **Language** | TypeScript |
| **Navigation** | React Navigation (Drawer + Stack + Bottom Tabs) |
| **Storage** | SQLite (`expo-sqlite`) on native; AsyncStorage on web |
| **Auth** | Custom auth service with JWT + AsyncStorage persistence |
| **i18n** | `i18next` + `react-i18next` (23 selectable languages, including 4 right-to-left) |
| **Payments** | RevenueCat (iOS/Android/Mac App Store IAP) + Stripe (Web; optional non-store Mac via `EXPO_PUBLIC_MAC_CATALYST_BILLING_MODE=stripe`) |
| **PDF** | `expo-print` + `expo-sharing` (iOS/Android; `react-native-html-to-pdf` fallback); Electron `webContents.printToPDF` via IPC (desktop); browser print dialog (plain web) |
| **Excel** | `xlsx` + `expo-file-system` for loading `Health_Age_Table.xlsx` |
| **Desktop** | Electron + electron-builder for Windows NSIS/AppX packaging |

---

## Monetization / Premium Gates

- **Free**: Complete health assessment, view report, PDF export/share
- **Pro (subscription)**: Report history, grouping, CSV export, print questionnaire/report, report settings

### Subscription Architecture

- **SubscriptionProvider** (`subScriptionContext.tsx`) merges entitlements from:
  - Backend API (`/entitlements/me`) — primary source
  - RevenueCat (native) — fallback for signed-out users
- Cached in AsyncStorage for fast UI startup
- Debug override in dev: `AsyncStorage.setItem('debug_subscription_override', 'true')`

---

## Key Utilities

| File | Purpose |
|------|---------|
| `readExcel.ts` | Loads `Health_Age_Table.xlsx`; exports `calculateHealthAge(age, habitScore)` and `calculatePotentialHealthAge(age, habitScore)` |
| `BmiCalculation.ts` | BMI calculation + category classification with metric/imperial support |
| `reportService.ts` / `.web.ts` | CRUD for reports and groups (SQLite native / AsyncStorage web) |
| `purchase.ts` | RevenueCat configuration, get/cache purchases, Stripe checkout/portal, backend sync |
| `authService.ts` | Sign-in, sign-up, email verification, profile fetch |
| `database.ts` / `.web.ts` | Database initialization and helpers |
| `medicalSources.ts` | Citation URLs for health recommendations |
| `bloodPressure.ts` | Blood pressure classification utilities |
| `i18n.ts` | i18next configuration |

---

## Prerequisites

- Node.js 22.12.0+
- npm
- Xcode (iOS builds)
- Android Studio (Android builds)
- Windows 10/11 (Windows desktop packaging)

---

## Setup

```bash
npm install
cp .env.example .env   # Add API keys for backend/subscriptions
```

---

## Running Locally

```bash
npm run start        # Expo dev server
npm run android      # Android device/emulator
npm run ios          # iOS simulator
npm run web          # Web (port 8081)
```

### Electron Desktop Preview

Terminal 1:
```bash
npm run web
```

Terminal 2 (macOS/Linux):
```bash
ELECTRON_START_URL=http://localhost:8081 npm run electron
```

Windows PowerShell:
```powershell
$env:ELECTRON_START_URL="http://localhost:8081"; npm run electron
```

Production preview:
```bash
npm run electron:preview
```

---

## Building

```bash
npm run build:web           # Production web → dist/
npm run dist:win:dir        # Windows unpacked dir
npm run dist:win            # Windows NSIS installer
npm run dist:win:arm64      # Windows ARM64 installer
npm run dist:win:store      # Windows AppX (Microsoft Store)
```

---

## Environment Variables

```
EXPO_PUBLIC_API_BASE_URL=                          # Backend API root
EXPO_PUBLIC_ENTITLEMENT_STATUS_PATH=               # e.g. /entitlements/me
EXPO_PUBLIC_STRIPE_CHECKOUT_PATH=                  # e.g. /stripe/checkout
EXPO_PUBLIC_STRIPE_PORTAL_PATH=                    # e.g. /stripe/portal
EXPO_PUBLIC_REVENUECAT_IOS_API_KEY=                # RevenueCat iOS key
EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY=            # RevenueCat Android key
EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID=             # Entitlement identifier
EXPO_PUBLIC_REVENUECAT_OFFERING_ID=                # Offering identifier
EXPO_PUBLIC_REVENUECAT_PACKAGE_ID=                 # Package identifier
EXPO_PUBLIC_REVENUECAT_PRODUCT_IDS=                # Comma-separated product IDs
EXPO_PUBLIC_REVENUECAT_SYNC_PATH=                  # Backend sync endpoint
EXPO_PUBLIC_MAC_CATALYST_BILLING_MODE=iap           # REQUIRED: iap for Mac App Store; stripe only for non-store Mac
EXPO_PUBLIC_MAC_STRIPE_SUCCESS_URL=                # Mac Stripe return URLs (mode=stripe only)
EXPO_PUBLIC_MAC_STRIPE_CANCEL_URL=
EXPO_PUBLIC_MAC_STRIPE_PORTAL_RETURN_URL=
```

---

## Important Project Files

```
App.tsx                                    # App bootstrap, providers, navigation
src/navigation/
├── AppNavigator.tsx                       # Root stack (Splash, Auth, Onboarding, Drawer)
├── DrawerNavigator.tsx                    # Drawer (native) / WebStack (web desktop)
└── BottomTabNavigator.tsx                 # Bottom tabs
src/screens/                               # All screen components
src/components/
├── CustomDrawer.tsx                       # Drawer content
├── CustomInput.tsx, Button.tsx, modal.tsx # Shared UI
└── utils/
    ├── database.ts / database.web.ts      # SQLite / AsyncStorage persistence
    ├── reportService.ts / .web.ts         # Report CRUD
    ├── readExcel.ts                       # Health Age table loading + calculation
    ├── BmiCalculation.ts                  # BMI logic
    ├── purchase.ts                        # RevenueCat + Stripe
    ├── authService.ts                     # Backend auth API
    ├── api.ts                             # HTTP client
    ├── i18n.ts                            # i18next config
    └── medicalSources.ts                  # Citation links
assets/files/
├── Health_Age_Table.xlsx                  # Core calculation data (MUST be bundled)
├── Reports/{lang}.pdf                     # Report PDF assets per language
└── Questionnaires/{lang}.pdf              # Blank questionnaire PDFs
electron/main.cjs                          # Electron shell for packaged web assets
```

---

## Architecture Notes

- **Platform-specific code**: `.web.ts` files provide browser-compatible implementations of database and report storage (AsyncStorage) vs native SQLite
- **Auth flow**: `AuthProvider` hydrates from AsyncStorage on startup; verifies token via `/me` endpoint; supports sign-up with email verification
- **Subscription flow**: `SubscriptionProvider` caches in AsyncStorage, syncs RevenueCat purchases to backend, handles account switching
- **Health Age calculation**: Reads `Health_Age_Table.xlsx` via `xlsx`, finds the age row, looks up the column matching user's habit score, returns `age + delta`
- **Web desktop navbar** (`DrawerNavigator.tsx:WebNavigator`): When `Platform.OS === 'web' && width >= 900`, a custom top navbar replaces the drawer layout
- **PDF** (Report screen "Save PDF" / "Share Report", also reached from History): `src/components/utils/reportPdf.ts` (iOS/Android) generates with `expo-print` (fallback `react-native-html-to-pdf`), validates the file, and opens the OS share sheet (on iOS this is also how users "Save to Files"). `reportPdf.web.ts` calls the Electron preload bridge (`electron/preload.cjs` → `electron/reportPdf.cjs`), which renders with `printToPDF`, validates the PDF, and shows a native Save dialog or the macOS share sheet; in a plain browser it opens the print dialog. Blank questionnaire / blank report template downloads on desktop go through the same Save dialog via `webPdfDownload.ts` (`pdfDownload` bridge); after any desktop save, a native confirmation shows the file name and folder with a "Show in Finder" button. Report data is never sent to a server
- **Languages**: the language pickers (`LanguageScreen`, `ChangesLanguage`, the web drawer menu) all read `src/components/utils/languages.ts`, so they cannot drift apart. Translations live in `src/components/i18n.ts` (one bundle per language plus a `validationMessages` entry for form errors). Right-to-left languages (Arabic, Persian, Urdu, Hebrew) are listed in `RTL_LANGUAGES` (`utils/rtl.ts`), which also sets `lang`/`dir` on the generated report PDF (`ReportScreen`). Medical-source titles and descriptions are translated via the `Rs_MedicalSourceNTitle/Desc` keys (English text is the `defaultValue`, so a language without them shows English). **Phase 4**: all 25 bundles define the history/recovery/group/report-save/authentication/guest-transfer/Save-dialog strings (41 keys, inserted after `createGroup` in each bundle). They are machine-written and need native review before release, Papiamentu (`pap`) and Malagasy (`mg`) in particular. Not translated: the medical-source titles and descriptions outside tr/he/ar/ur/pa/te/fa, and the main-process startup dialogs (port busy / unusable profile), which run before the language is known.
- **Printable templates** (`PrintScreen.tsx` / `PrintScreen.web.tsx`): per-language blank questionnaire and blank report PDFs live in `assets/files/{Questionnaires,Reports}/{A4_SIZE,US_LETTER}`, and each language's preview image is a page-1 render of its A4 PDF (`Questionnaire_xx.png`, `Report_xx.png`). A language with no PDF (Arabic today) is deliberately absent from those tables: the screen then shows `printableUnavailableNotice` and serves the English PDF under an English file name, instead of silently pretending. To add Arabic printables, drop the four PDFs and two previews in those folders, add the `ar` entries to the tables in both Print screens, and delete the notice condition.
- **Scrolling (web / Electron)**: the exported page sets `body { overflow: hidden }`, so every screen must own its vertical scrolling with a `ScrollView`/`FlatList`; nothing scrolls the document. React Navigation's web `CardSheet` leaves a headerless card unbounded when a stack fills the window, which makes any ScrollView inside it grow to its content and never overflow, so each stack passes `cardStyle: WEB_BOUNDED_CARD_STYLE` (`utils/layout.ts`; `undefined` on native). Rules for screens: put the scroller directly in a `flex: 1` (+ `minHeight: 0`) slot, keep fixed bars (bottom nav, buttons) outside it, use `flexGrow` rather than `flex: 1` for children inside a scroll content container, and never branch to a layout that has no scroller (the wide `HomeScreen` layout used to). The wide-layout threshold (760 × 560, `layout.ts`) and the desktop-shell breakpoints (900 in / 860 out, `shellBreakpoints.ts`) are deliberately different, so a screen can see its wide layout inside the mobile shell. **Phase 4**: the native `PrintScreen` and the SignIn / SignUp / ForgotPassword / VerifyEmail screens now scroll (`ScrollView`, `flexGrow` content containers, `keyboardShouldPersistTaps="handled"`), including the hero pane and the card column of the desktop-web layout. Intro screens already size from the window height; CheckoutResult is a short centred card and was left unchanged.
- **Report history (persistence and ownership)**: native stores reports in SQLite (`health_reports.db`), web/Electron in AsyncStorage (`web_reports`, i.e. `localStorage`). Neither logout nor login touches report data (`signOut` only removes `auth_state`). Each new report **and each new group** is stored with an owner: the signed-in account's id, or `guest`. History, group views, counts and CSV exports read only the current owner's reports and groups (`utils/historyStorage.ts`, applied in both `reportService` files). **Unassigned data is visible to nobody.** Reports saved before accounts were tracked carry the placeholder owner `user`/`web` (or none), and groups created before groups had owners have no owner; nothing in them says whose they are, and "who was signed in when this version first ran" is only a guess. They are therefore never shown to any account **or to a signed-out guest** (a guest would otherwise read another person's health records on a shared device), never merged into an account, never rewritten and never deleted: they stay on the device untouched, and History only says how many there are. **No code path assigns them to an account; the earlier first-launch confirmation was removed for that reason.** Establishing ownership reliably is a separate decision for the client (see the hand-off notes). Reports saved while signed out stay with the guest and are never merged into an account. **Groups**: native adds a nullable `groups.owner_id` (additive, idempotent `ALTER TABLE ... ADD COLUMN` in `database.ts`, run when the app opens its database on a device; existing groups keep `owner_id` NULL and are not assigned); the web store adds an `owner_id` field to each group. Group reads and writes check the owner of the group AND of every report involved, inside the storage queue/transaction at the moment of the write; deleting a group never removes links to someone else's reports (it is refused instead). If the owner column cannot be created, group operations fail closed rather than falling back to shared groups. Saving is awaited before leaving the Interest screen and a failure is shown. Web reads never turn an error into an empty list, never write, and never drop unreadable records (an unparseable value is copied to `<key>_unreadable_<n>_<hash>` and reported); all web mutations run through one queue. History and Group Details drop the previous account's data the moment the account changes and ignore any read that was started for a previous account or superseded by a newer one; a failed Group Details read shows an error, never the earlier list. **Electron serves the app from a fixed port (`PREFERRED_PORT` in `electron/main.cjs`) because `localStorage` is keyed by origin including the port: do not change that number or go back to a random port. If the port or the profile is unusable the app asks (Retry / temporary in-memory session / Quit) instead of silently starting on an empty store.** **Guest -> account transfer** (`utils/guestTransfer.ts`, `GuestHistoryTransferPrompt`, History notice): when someone signs in on a device that holds reports they created as a guest, they are asked whether to move them into the account (the prompt appears on a sign-in, not at app launch; "Not now" leaves a notice in History). Nothing moves without confirmation, and only records owned by the device's `guest` owner are ever offered; unassigned legacy records are never part of it. A move changes the owner of existing rows in place (ids do not change, so nothing is duplicated and no account report can be overwritten; `report_groups` links are keyed by id and are preserved), in one SQLite transaction on native and with write ordering plus restore on the web store. A guest group moves with its reports; if a guest group links to a report whose owner cannot be verified the whole transfer is refused. On any failure everything stays as it was and a message says so. The storage layer re-checks that the account asking is the signed-in one at the moment of the write. **Groups migration safety** (`database.ts`): before `groups.owner_id` is added to an existing database that holds data, a snapshot is made with SQLite's online backup API (`backupDatabaseAsync`, which reads the WAL consistently; a plain file copy would miss pages that live only in the `-wal` file) into `health_reports_pre_group_owner.db`, verified by row counts and marked complete, and never deleted or overwritten once complete; if the snapshot cannot be made the schema is not touched. An empty database (every new user) is not snapshotted. A failed migration is retried by later group operations (at most every 5 s), and while it is unavailable the Groups UI shows an error with a retry instead of looking empty. SQL identifiers `groups` are quoted. `initDatabase` now publishes the connection only after the tables exist, so a failed first attempt can be retried.
- **Desktop history recovery (earlier versions) - DEFERRED for this release**: **it is switched off by `RECOVERY_DEFERRED` in `electron/historyRecovery.cjs`: no `Local Storage` backup is made (such a copy contains session tokens and health records and was only taken to support recovery), no discovery or scan runs, no hidden window is ever created, and the IPC channels answer "disabled" so the app shows no recovery UI. Nothing that already exists is deleted: earlier backups (`Health Age Storage Backups/`), staged sources and `Health Age Recovered History/` are left exactly as they are, and pruning only ever ran as part of creating a new backup. The fixed origin (`127.0.0.1:28719`) and all normal persistent storage are unaffected. The rest of this entry describes the code that is kept, disabled, for a later phase; re-enable it only after discovery has been verified against a real old profile and a retention/encryption policy for backups and staged data and the ownership rules have been settled.**  those versions used a random port per launch, so each launch's `localStorage` (history and session) sits in the profile's `Local Storage/leveldb` folder under an origin nothing can reach any more. Electron 36 has no API to list or read other origins' storage; the only supported read is to load a page from that origin. `electron/historyRecovery.cjs` therefore: (1) **backs up** `Local Storage` into `Health Age Storage Backups/` before any page loads. The copy is made in an `incomplete-*` temporary folder, verified file by file (sizes, and the original unchanged while copying), given a `BACKUP-COMPLETE.json` marker, and only then renamed into place, so an interrupted copy can never be taken for a complete one (an abandoned or failed copy is discarded). The **first complete backup is pinned** (`pinned-backups.json`) and is never pruned or un-pinned automatically; later daily backups keep the newest 10. (2) **Discovers** candidate old origins by reading the backup, read-only, for the text `http://127.0.0.1:<port>`. **This is a heuristic that has not been verified against a real client profile**: LevelDB prefix-compresses keys and may compress blocks, so it can miss origins, and an empty result is never evidence that nothing exists. (3) **Reads** each candidate through Chromium with a throw-away loopback server and **one** hidden window (reused for every port, created only when there is something to read, destroyed when the scan ends or the app window closes), `getItem` only. Each key is reported as present, missing or *failed to read*: a failed read (page timeout, blocked storage, busy port) is recorded as a failure and **retried on every later run**; only a successful read that finds nothing is recorded as empty. (4) **Stages** what it read verbatim as `Health Age Recovered History/source-<id>.json` (content-addressed, never overwritten, never deleted by the app; progress in `scan-state.json`, saved after every port, so it is safe to interrupt). (5) **Quarantines by default**: a staged source is offered **only** to the account whose session was found inside that same old storage (the only ownership evidence there is, and not proof), and only after a **native confirmation dialog raised by the desktop main process** (the page cannot skip it); a source with no such evidence is offered to nobody, not even a guest. Importing adds copies owned by that account, skips records that name a different owner, and de-duplicates by report id. History shows counts and progress only (never contents): how many recovered reports cannot be linked to the account, and an explicit "incomplete" notice with **Check again** when locations could not be read or files were skipped. `recovery-diagnostics.txt` lists what was found (counts only). **The scan never keeps the app from opening or closing**: the reader window is destroyed when the main window closes or the app quits, the macOS Dock icon and a second launch recreate the main window when none exists, and a scan only runs when there are unresolved candidates. **Manual procedure if nothing is offered:** quit the app; copy the whole `Local Storage` folder (and the two folders above) somewhere safe without deleting anything; relaunch the new version and leave it open a few minutes; check History for the notices and the diagnostics file; if it found nothing, keep the copies and have engineering extract from them (the supported route is to read the old origin through Chromium).
- **Electron static server (base path)**: `app.json` sets `experiments.baseUrl` to `/app`, so the exported `dist/index.html` asks for `/app/_expo/...` and `/app/favicon.ico` and the app's asset URLs start with `/app/assets/...`, while the files are directly in `dist/` (`dist/_expo/...`, no `dist/app/`). `electron/staticPaths.cjs` strips the `/app` prefix (only a whole leading segment) before mapping a request onto `dist/`, so `/app`, `/app/` and `/app/<asset>` resolve and `/`, `/index.html` still work. The mapping decodes first, resolves, and rejects anything outside `dist/` (a trailing separator is part of the check). Only extension-less app routes fall back to `index.html`; a missing file with an extension is a real 404 (answering it with HTML is what hid this problem: the browser received HTML for the script). The page is still loaded at `/`, so the origin (and its stored data) is unchanged. If `baseUrl` ever changes, change `APP_BASE_PATH` in `staticPaths.cjs` with it. **Security policy** (`electron/security.cjs`, applied in `main.cjs`): external links open only for `https:` and `mailto:` (https without credentials); the app window may only show its own origin, so navigations, redirects and frame navigations elsewhere are blocked (a clicked web link is offered to the browser); `will-attach-webview` is blocked; every permission request is denied except `clipboard-sanitized-write` for the app's origin (default and temporary sessions); every static-server response carries a Content-Security-Policy (`script-src 'self'`, `style-src 'self' 'unsafe-inline'` for react-native-web, `img-src 'self' data: blob: https:`, `connect-src` for same-origin/https/loopback, `object-src 'none'`, `frame-ancestors 'none'`), `nosniff`, no framing, no referrer, same-origin resource policy and a restrictive Permissions-Policy. If a future dependency needs inline scripts, eval or another origin the CSP must be widened deliberately. Generated PDFs are validated structurally (header, `startxref <offset> %%EOF` with the offset inside the file) in the desktop app and on native; every bundled template satisfies it. Share files (macOS) are removed only when older than 2 h and not created by the running app within 6 h, only if they are our own UUID folders and not symlinks, at startup and every 30 min.
- **Authentication state (client)**: the stored session is kept apart from whether the server has confirmed it. `useAuth()` exposes `authStatus` (`signed-out` / `checking` / `verified` / `unverified`), `isSessionVerified`, `authCheckFailure` and `retryAuthValidation()`; `isAuthenticated` still means "a session is stored on this device". At launch the session is validated with `GET /auth/me` (`utils/authValidation.ts` holds the rule). **Only 401 ends a session** (the backend's `authenticate` hook throws exactly 401 for a missing/expired/invalid token or a disabled account). 403 is an authorization answer that `/auth/me` never returns for a bad token, so it does not log anyone out; network errors, timeouts, 408, 429, 5xx, a 200 that is not a user (captive portal / proxy page) and any other response keep the stored session and mark it **unverified**, never verified. Account shows a notice with **Try again**; an unverified session is re-checked on app foreground and every 60 s. This grants nothing: the token is still checked by the server on every request. There is no refresh-token flow (access tokens last 30 days by default on the backend). **Phase 4**: any authenticated API request answered with 401 calls `setUnauthorizedHandler` (`utils/api.ts`, never for `/auth/me` itself or for requests without a token); the provider ignores it unless the rejected token is the current session's, then re-validates with `/auth/me`, which clears the session only on its own 401. Clearing the session removes `auth_state` only: reports, groups and all other local data stay. The current session is tracked in a synchronous ref and every timer, retry and request compares its token with it first, so a stale check can never restore a signed-out session or touch a newer sign-in. A verified session is re-validated on foreground (at most every 5 min) and every 30 min; an unverified one every 60 s and on foreground. A token whose own `exp` has passed is reported as `expired` when the check is inconclusive (the server's answer still decides; a wrong device clock cannot end a session). When a session recovers from unverified to verified, entitlement is refreshed. `AccountChangeNavigationReset` resets navigation to the home route when the account ends or changes, so old route parameters (a report open on a previous account) cannot be reached with Back.
- **Contact line on printables**: `pdfBranding.ts` draws it with Helvetica when it can; text needing other characters (Turkish ş/ğ/İ, Arabic, Hebrew, Indic, CJK) is rendered by the platform's own text engine (`contactLineCanvas.ts` on web/Electron, `contactLineNative.ts` via `expo-print` on iOS/Android) and embedded, so characters are not dropped.
- **App update notice**: `UpdateNotice` (mounted once in `App.tsx`) is a card at the bottom of the window, not a modal, shown only when the check found an update: current and latest version, release notes, **Update Now** and **Later**. Later (or a successful Update Now) hides that notice until the app is started again; a newer version, or the same version becoming required, shows a new one. A required update is worded firmly but can be postponed the same way: nothing is ever blocked. Update Now (`utils/appUpdateActions.ts`) never downloads or installs anything: it re-checks that the link is plain https and opens it with `Linking.openURL` (store page, or the macOS download page); on the web app it reloads the page; without a usable link it says to update from the store or website the app came from. About → **App version** (`components/AppUpdateSection.tsx`) shows the installed version, any known update, and **Check for Updates** (`checkNow()`: up to date / update available / unable to check right now). Strings are the `appUpdate*` keys in every bundle (machine-written translation; needs native review).
- **App update check**: `UpdateCheckProvider` (`src/context/updateCheckContext.tsx`, mounted in `App.tsx`) asks `GET /api/v1/app-version/:platform` at startup and when the app returns to the foreground (at most every 6 h after an answer, 5 min after a failure, never two requests at once) and exposes the result through `useUpdateCheck()`. It shows nothing and blocks nothing. Installed version: iOS/Android read the binary with `expo-application` (`utils/appVersion.ts`; a binary built before that dependency was added just reports "unavailable"); the desktop app gets version and channel from the main process (`electron/appInfo.cjs` via the `healthAgeDesktop.app` bridge: Microsoft Store when `process.windowsStore`, otherwise `windows-direct`; DMG on macOS; nothing when unpackaged); a browser uses `app.json`'s version (`utils/appVersion.web.ts`). Mac Catalyst and desktop shells without the bridge report "unavailable" rather than guess a destination. Comparison is numeric `MAJOR.MINOR.PATCH` (`utils/appVersionCompare.ts`); validation and timing rules are in `utils/updateCheckCore.ts`. It fails open: missing versions, invalid values, a minimum above the latest, offline or server errors never report an update or a mandatory update.

---

## Useful Checks

```bash
npx tsc --noEmit            # TypeScript check
npx expo-doctor             # Expo diagnostics
```

---

## Documentation

- `REVENUECAT_SETUP.md` — RevenueCat configuration guide
- `WINDOWS_BUILD_GUIDE.md` — Microsoft Store packaging and signing
