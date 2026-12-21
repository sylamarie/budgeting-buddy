// CI lint check (decision P0-D5): fail only if lint problems go above the limit in scripts/ci-baseline.json.
// Lints exactly what `npm run lint` lints. Run: npm run lint:check
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const LINT_TARGETS = ['src/js/*.js'];   // keep in step with the "lint" script in package.json (a test checks this)

export function evaluateLint(problemCount, maxProblems) {
  if (!Number.isInteger(problemCount) || problemCount < 0) throw new Error(`Invalid problem count: ${problemCount}`);
  if (!Number.isInteger(maxProblems) || maxProblems < 0) throw new Error(`Invalid limit: ${maxProblems}`);
  if (problemCount > maxProblems) {
    return { ok: false, message: `FAIL: lint problems went up to ${problemCount} (limit ${maxProblems}). Run "npm run lint" and fix the new problems.` };
  }
  if (problemCount < maxProblems) {
    return { ok: true, message: `PASS: ${problemCount} lint problems (limit ${maxProblems}). Problems were fixed: lower "maxProblems" in scripts/ci-baseline.json to ${problemCount}.` };
  }
  return { ok: true, message: `PASS: ${problemCount} lint problems (limit ${maxProblems}, no new problems).` };
}

async function main() {
  const { ESLint } = require('eslint');
  const { lint } = JSON.parse(readFileSync(new URL('./ci-baseline.json', import.meta.url), 'utf8'));
  const results = await new ESLint({ cwd: ROOT }).lintFiles(LINT_TARGETS);
  const count = results.reduce((sum, r) => sum + r.errorCount + r.warningCount, 0);
  const verdict = evaluateLint(count, lint.maxProblems);
  console.log(verdict.message);
  process.exitCode = verdict.ok ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => { console.error('Lint check could not run:', error.message); process.exitCode = 1; });
}
