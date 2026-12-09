// Run with: node --test src/components/utils/screenText.test.ts
// Static check: words a person reads on a screen come from the translations, not from the code.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ts from "typescript";

const root = fileURLToPath(new URL("../../..", import.meta.url));

const sources = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx$/.test(entry.name) ? [full] : [];
  });

/** Product and plan names are the same in every language. */
const PRODUCT_NAMES = new Set([
  "Health Age Pro", "Health Age", "Health Expo Resources", "HealthAge", "PRO", "Pro",
  // The company wordmark in the printable header is set on two lines ("Health Expo" over "RESOURCES"): a logotype, not prose.
  "Health Expo", "RESOURCES",
]);

/** Props whose string value a person reads or hears. */
const READ_PROPS = new Set(["placeholder", "accessibilityLabel", "accessibilityHint", "aria-label", "label"]);

const hasWords = (text: string): boolean => /[A-Za-z]{3,}/.test(text);
/** A translation key (Hs_Cancel, dailyLimit, validation.title) rather than prose. */
const looksLikeKey = (text: string): boolean => /^[A-Za-z0-9_.]+$/.test(text);
/** An example address in a text box is not a word of the interface. */
const isExampleAddress = (text: string): boolean => text.includes("@");

export function englishOnScreen(file: string, text: string): Array<{ where: string; what: string }> {
  const found: Array<{ where: string; what: string }> = [];
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const note = (node: ts.Node, what: string) =>
    found.push({ where: `${path.relative(root, file).replace(/\\/g, "/")}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`, what });
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) {
      const words = node.text.replace(/\s+/g, " ").trim();
      if (words && hasWords(words) && !PRODUCT_NAMES.has(words)) note(node, `text "${words.slice(0, 60)}"`);
    }
    if (ts.isJsxAttribute(node) && READ_PROPS.has(node.name.getText()) && node.initializer && ts.isStringLiteral(node.initializer)) {
      const value = node.initializer.text;
      if (hasWords(value) && !looksLikeKey(value) && !isExampleAddress(value) && !PRODUCT_NAMES.has(value)) {
        note(node, `${node.name.getText()}="${value.slice(0, 60)}"`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

/**
 * English still written into a screen. Each needs a translation key in all 23 languages (and review by a speaker of each),
 * which is open work. The list can only shrink: new English fails the check, and so does an entry that has been fixed.
 */
const KNOWN_GAPS = [
  'src/screens/IntroScreen2.tsx text "Intro Screen 2"',
  'src/screens/IntroScreen3.tsx text "Intro Screen 3"',
  'src/screens/PurchaseScreen.tsx text "Access source:"',
  'src/screens/PurchaseScreen.tsx text "Workspace:"',
  'src/screens/SignInScreen.tsx text "Mock auth is enabled. Verification code: 123456"',
  'src/screens/VerifyEmailScreen.tsx text "Enter the code sent to"',
];

test("screens contain no new words that bypass the translations, and the known gaps are still real", () => {
  const files = [path.join(root, "App.tsx"), ...sources(path.join(root, "src"))];
  assert.ok(files.length > 40, `only ${files.length} files found`);
  const found = files.flatMap((file) => englishOnScreen(file, readFileSync(file, "utf8")));
  const keyOf = (item: { where: string; what: string }) => `${item.where.replace(/:\d+$/, "")} ${item.what}`;

  const added = found.filter((item) => !KNOWN_GAPS.includes(keyOf(item))).map((item) => `${item.where} ${item.what}`);
  assert.deepEqual(added, [], "English written into a screen: use a translation key");
  const fixed = KNOWN_GAPS.filter((gap) => !found.some((item) => keyOf(item) === gap));
  assert.deepEqual(fixed, [], "these are translated now: remove them from KNOWN_GAPS");
});

test("the check notices English written into a screen", () => {
  const sample = `const A = () => <View><Text>Daily limit {n}</Text><TextInput placeholder="Your name" accessibilityLabel="Close dialog" /><Button title="Hs_Cancel" label="validation.title" /><Text>Health Age Pro</Text><TextInput placeholder="you@example.com" /></View>;`;
  assert.equal(englishOnScreen(path.join(root, "sample.tsx"), sample).length, 3);
});
