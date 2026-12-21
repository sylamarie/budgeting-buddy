// CI audit check: fail if `npm audit --omit=dev` finds a production advisory that is not listed
// (with its fixing task) in scripts/ci-baseline.json. Run: npm run audit:check
// If the audit itself cannot run (no network, registry error), the check fails instead of passing silently.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** report: parsed JSON from `npm audit --json`; known: { [advisoryId]: reason } */
export function evaluateAudit(report, known) {
  if (!report || typeof report !== 'object' || report.error || !report.metadata) {
    const reason = report?.error?.summary || 'no usable audit report';
    return { ok: false, unknown: [], present: [], resolved: [], message: `FAIL: npm audit could not run (${reason}).` };
  }
  const found = new Map();
  for (const entry of Object.values(report.vulnerabilities || {})) {
    for (const via of entry.via || []) {
      if (via && typeof via === 'object' && via.url) {
        const id = via.url.split('/').pop();
        found.set(id, { id, package: via.name, severity: via.severity, title: via.title });
      }
    }
  }
  const unknown = [...found.values()].filter((a) => !Object.hasOwn(known, a.id));
  const present = [...found.values()].filter((a) => Object.hasOwn(known, a.id));
  const resolved = Object.keys(known).filter((id) => !found.has(id));
  const lines = [];
  if (unknown.length) {
    lines.push(`FAIL: ${unknown.length} new production advisor${unknown.length === 1 ? 'y' : 'ies'}:`);
    for (const a of unknown) lines.push(`  ${a.id}  ${a.severity}  ${a.package}  ${a.title}`);
    lines.push('  Fix it, or list it in scripts/ci-baseline.json with the task that will fix it.');
  } else {
    lines.push(`PASS: no new production advisories (${present.length} known, each with a planned fix).`);
  }
  if (resolved.length) lines.push(`Fixed and can be removed from scripts/ci-baseline.json: ${resolved.join(', ')}`);
  return { ok: unknown.length === 0, unknown, present, resolved, message: lines.join('\n') };
}

function main() {
  const { audit } = JSON.parse(readFileSync(new URL('./ci-baseline.json', import.meta.url), 'utf8'));
  // npm exits 1 when it finds advisories, so the exit code is ignored and the JSON is read instead.
  // A fixed command string (no outside input), run through the shell so "npm" is found on Windows too.
  const run = spawnSync('npm audit --omit=dev --json', { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 32 * 1024 * 1024 });
  let report;
  try { report = JSON.parse(run.stdout); } catch { report = { error: { summary: (run.stderr || 'unreadable output').trim().split('\n')[0] } }; }
  const verdict = evaluateAudit(report, audit.knownProductionAdvisories);
  console.log(verdict.message);
  process.exitCode = verdict.ok ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main();
