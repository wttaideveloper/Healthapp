// Run with: node --test src/components/utils/translationCoverage.test.ts
// Static check: a text added in English must not be left out of the other languages without anyone deciding so.
// A language that lacks a key shows the English text, which is safe but not translated.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const file = fileURLToPath(new URL("../i18n.ts", import.meta.url));

const nameOf = (node: ts.PropertyName): string | null => (ts.isIdentifier(node) || ts.isStringLiteral(node) ? node.text : null);

/** Every key of every language's `translation` object, nested keys joined with a dot. */
export function translationKeys(text: string): Record<string, Set<string>> {
  const bundles: Record<string, Set<string>> = {};
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const collect = (object: ts.ObjectLiteralExpression, prefix: string, into: Set<string>): void => {
    for (const property of object.properties) {
      if (!ts.isPropertyAssignment(property)) continue;
      const name = nameOf(property.name);
      if (name === null) continue;
      if (ts.isObjectLiteralExpression(property.initializer)) collect(property.initializer, `${prefix}${name}.`, into);
      else into.add(`${prefix}${name}`);
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && ts.isObjectLiteralExpression(node.initializer)) {
      const language = nameOf(node.name);
      const translation = node.initializer.properties.find(
        (property): property is ts.PropertyAssignment => ts.isPropertyAssignment(property) && nameOf(property.name) === "translation"
      );
      if (language && translation && ts.isObjectLiteralExpression(translation.initializer)) {
        const keys = new Set<string>();
        collect(translation.initializer, "", keys);
        bundles[language] = keys;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return bundles;
}

/**
 * How many English keys each language still lacks. These are open translation work (each text needs a speaker of that
 * language to write or review it). The numbers can only go down: a new English key that is not translated fails the check,
 * and so does a ceiling that is now higher than the real count.
 */
// Recorded 2026-12-09 (pre-push audit). The ceilings had already fallen 3 behind at origin/main (16 English texts without a
// translation against 13 allowed). The History redesign then added 48 English-only texts (every key starting with "history").
// They are not machine-translated on purpose: each needs a speaker of that language to write or review it, and until then every
// other language shows the English text (fallbackLng is "en"), which is safe. Translating them is open work; the numbers go down then.
// 2026-12-10: +17 for the macOS in-app update texts, English-only for the same reason.
const MISSING: Record<string, number> = {
  it: 286, pap: 280,
  ar: 80,
  bn: 81, da: 81, de: 81, es: 81, fa: 81, fr: 81, he: 81, hi: 81, id: 81, ja: 81, ko: 81, mg: 81,
  pa: 81, pt: 81, ru: 81, ta: 81, te: 81, tr: 81, ur: 81, vi: 81, zh: 81,
};

test("every language still has the English keys it had, and no language falls further behind", () => {
  const bundles = translationKeys(readFileSync(file, "utf8"));
  const english = bundles.en;
  assert.ok(english && english.size > 500, "the English texts were found");
  assert.deepEqual(Object.keys(bundles).filter((language) => language !== "en" && !(language in MISSING)), [], "a language this check does not know");

  const behind: string[] = [];
  const ahead: string[] = [];
  for (const [language, ceiling] of Object.entries(MISSING)) {
    const have = bundles[language];
    assert.ok(have, `${language} is present`);
    const missing = [...english].filter((key) => !have.has(key)).length;
    if (missing > ceiling) behind.push(`${language} lacks ${missing} (allowed ${ceiling})`);
    if (missing < ceiling) ahead.push(`${language} lacks only ${missing}: lower its number from ${ceiling}`);
  }
  assert.deepEqual(behind, [], "translate the new texts, or say why not");
  assert.deepEqual(ahead, [], "good: record the progress");
});

test("the check notices a language that lacks a text", () => {
  const sample = `export const resources = { en: { translation: { a: "A", b: { c: "C" } } }, fr: { translation: { a: "A" } } };`;
  const bundles = translationKeys(sample);
  assert.deepEqual([...bundles.en!].sort(), ["a", "b.c"]);
  assert.deepEqual([...bundles.fr!], ["a"]);
});
