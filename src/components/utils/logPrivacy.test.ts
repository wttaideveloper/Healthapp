// Run with: node --test src/components/utils/logPrivacy.test.ts
// Static check: nothing a person entered, and no secret, can reach the console from app code.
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
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });

/** What console.warn / console.error may be given besides fixed text: failures and non-personal identifiers. */
const ALLOWED_VALUES = new Set([
  "error", "e", "err", "errorInfo", "handlerError", "callbackError", "message", "serverMessage ?? message",
  "error instanceof Error ? error.message : String(error)", "errorKind(error)",
  "context", "key", "res.status", "normalizedPath", "generator.name", "configError", "unavailable", "action",
  "reportedFailure", "entitlementId", 'entitlementKeys.join(", ") || "none"',
]);

/** Retry counters in the start-up log. */
const ALLOWED_ANYWHERE = new Set(["RETRY_DELAY", "retryCount + 1"]);

/** Development-only output, inside `if (__DEV__)`, used with the mock sign-in. */
const inDevelopmentOnly = (node: ts.Node): boolean => {
  for (let at: ts.Node | undefined = node; at; at = at.parent) {
    if (ts.isIfStatement(at) && at.expression.getText() === "__DEV__") return true;
  }
  return false;
};

const isFixedText = (node: ts.Expression): boolean => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);

function offences(file: string, text: string): string[] {
  const found: string[] = [];
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.expression.getText() === "console") {
      const method = node.expression.name.text;
      const verbose = method !== "warn" && method !== "error";
      const values = node.arguments.flatMap((argument) =>
        ts.isTemplateExpression(argument) ? argument.templateSpans.map((span) => span.expression) : isFixedText(argument) ? [] : [argument]
      );
      const refused = values.filter(
        (value) => !ALLOWED_ANYWHERE.has(value.getText()) && (verbose || !ALLOWED_VALUES.has(value.getText()))
      );
      if (refused.length && !inDevelopmentOnly(node)) {
        const line = tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        found.push(`${path.relative(root, file)}:${line} console.${method}(${refused.map((v) => v.getText().slice(0, 40)).join(", ")})`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

test("app code writes no data to the console: only fixed text, and failures through warn and error", () => {
  const files = [path.join(root, "App.tsx"), ...sources(path.join(root, "src"))];
  assert.ok(files.length > 80, `only ${files.length} files found`);
  assert.deepEqual(files.flatMap((file) => offences(file, readFileSync(file, "utf8"))), []);
});

test("the check notices data being logged", () => {
  const sample = `console.log(value.weight_Kg, "w"); console.warn("[API] failed", payload); console.log("fine"); console.error("x:", error); console.info(\`age \${age}\`);`;
  assert.equal(offences(path.join(root, "sample.ts"), sample).length, 3);
});

test("crash screens show technical details to developers only", () => {
  const screen = readFileSync(path.join(root, "src/components/FatalError.tsx"), "utf8");
  assert.match(screen, /__DEV__ \? \(/);
  for (const file of ["App.tsx", "src/components/ErrorBoundary.tsx"]) {
    const text = readFileSync(path.join(root, file), "utf8");
    assert.match(text, /<FatalError details=/, file);
    assert.doesNotMatch(text, /<Text[^>]*>\s*\{(fatalError|error\.stack)/, file);
  }
});
