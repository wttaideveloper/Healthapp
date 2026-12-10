// Run with: node --test src/components/utils/webDialogs.test.ts
//
// Regression: in the Windows desktop app, text boxes stopped taking clicks and typing after any window.alert /
// window.confirm (an Electron focus bug). The app must use the desktop message boxes there, and nothing else in the app
// may call the page's dialogs directly.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

import { showWebAlert, showWebConfirm } from "./webDialogs.ts";

type Calls = string[];

/** A stand-in `window` that records which dialogs were used. */
const useWindow = (bridge?: { confirm?: () => Promise<boolean> }) => {
  const calls: Calls = [];
  (globalThis as any).window = {
    alert: (message: string) => calls.push(`page alert: ${message}`),
    confirm: (message: string) => (calls.push(`page confirm: ${message}`), true),
    ...(bridge
      ? {
          healthAgeDesktop: {
            dialog: {
              alert: async (message: string) => void calls.push(`desktop alert: ${message}`),
              confirm: async (message: string) => {
                calls.push(`desktop confirm: ${message}`);
                return bridge.confirm ? bridge.confirm() : true;
              },
            },
          },
        }
      : {}),
  };
  return calls;
};

test.afterEach(() => {
  delete (globalThis as any).window;
});

test("Windows desktop app: the page's own alert and confirm are never opened", async () => {
  const calls = useWindow({});
  showWebAlert("Signed out");
  assert.equal(await showWebConfirm("Sign in required"), true);
  assert.deepEqual(calls, ["desktop alert: Signed out", "desktop confirm: Sign in required"]);
});

test("Windows desktop app: Cancel, or a box that could not be shown, is 'no'", async (t) => {
  t.mock.method(console, "warn", () => undefined);
  useWindow({ confirm: async () => false });
  assert.equal(await showWebConfirm("Delete?"), false);

  const calls = useWindow({ confirm: async () => { throw new Error("ipc failed"); } });
  assert.equal(await showWebConfirm("Delete?"), false);
  assert.deepEqual(calls, ["desktop confirm: Delete?"], "and it does not fall back to the dialog that breaks typing");
});

test("browser (and desktop apps without the bridge): unchanged, the page's dialogs are used", async () => {
  const calls = useWindow();
  showWebAlert("Saved");
  assert.equal(await showWebConfirm("Delete?"), true);
  assert.deepEqual(calls, ["page alert: Saved", "page confirm: Delete?"]);
});

test("without a window nothing happens and a confirmation is 'no'", async () => {
  assert.doesNotThrow(() => showWebAlert("x"));
  assert.equal(await showWebConfirm("x"), false);
});

test("no other code that can run on desktop calls alert / confirm / prompt itself", () => {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const allowed = new Set([
    "components/utils/webDialogs.ts",
    // iOS/Android only: web and desktop load FilterScreen.web.tsx instead.
    "screens/FilterScreen.tsx",
    // Not imported anywhere.
    "components/downloadAsPdf.ts",
  ]);
  assert.ok(existsSync(join(src, "screens/FilterScreen.web.tsx")));

  const offenders = (readdirSync(src, { recursive: true }) as string[])
    .map((file) => relative(src, join(src, file)).replaceAll("\\", "/"))
    .filter((file) => /\.(ts|tsx|js)$/.test(file) && !/\.test\.ts$/.test(file) && !allowed.has(file))
    .filter((file) => {
      const code = readFileSync(join(src, file), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/.*$/gm, "$1");
      return /\bwindow\s*\.\s*(alert|confirm|prompt)\b|(?<![.\w$])(alert|confirm|prompt)\(/.test(code);
    });

  assert.deepEqual(offenders, [], "use notify() or confirmDialog() from components/utils/notify");
});
