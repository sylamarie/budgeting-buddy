// Tests for the CI checks (Phase 0 Step 7). Synthetic inputs only: no network, no real npm audit.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { evaluateLint, LINT_TARGETS } from '../../scripts/lint-check.mjs';
import { evaluateAudit } from '../../scripts/audit-check.mjs';

// Line endings normalized: Git checks files out with CRLF on Windows and LF on Linux (CI).
const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const baseline = JSON.parse(read('scripts/ci-baseline.json'));

describe('lint limit (decision P0-D5)', () => {
  it('P0-D5-lint-limit-is-106', () => {
    expect(baseline.lint.maxProblems).toBe(106);
  });

  it('P0-D5-lint-fails-above-limit', () => {
    expect(evaluateLint(107, 106).ok).toBe(false);
    expect(evaluateLint(107, 106).message).toMatch(/went up to 107 \(limit 106\)/);
  });

  it('OK: passes at the limit, and suggests lowering it when problems were fixed', () => {
    expect(evaluateLint(106, 106)).toMatchObject({ ok: true });
    expect(evaluateLint(100, 106)).toMatchObject({ ok: true });
    expect(evaluateLint(100, 106).message).toMatch(/lower "maxProblems" .* to 100/);
  });

  it('OK: refuses nonsense counts instead of passing', () => {
    expect(() => evaluateLint(NaN, 106)).toThrow();
    expect(() => evaluateLint(-1, 106)).toThrow();
  });

  it('OK: lints exactly what "npm run lint" lints', () => {
    const script = JSON.parse(read('package.json')).scripts.lint;
    expect(script).toBe(`eslint ${LINT_TARGETS.join(' ')}`);
  });
});

// A synthetic report in the shape of `npm audit --json` (npm 7+). IDs below are made up.
const report = (...advisories) => ({
  auditReportVersion: 2,
  metadata: { vulnerabilities: { total: advisories.length } },
  vulnerabilities: Object.fromEntries(advisories.map(([id, pkg, severity]) => [pkg, {
    name: pkg, severity,
    via: [{ name: pkg, severity, title: `synthetic ${pkg} issue`, url: `https://github.com/advisories/${id}` }, 'some-parent']
  }]))
});

describe('dependency audit check', () => {
  const known = { 'GHSA-aaaa-aaaa-aaaa': 'task TEST-1' };

  it('AUDIT-fails-on-new-production-advisory', () => {
    const verdict = evaluateAudit(report(['GHSA-aaaa-aaaa-aaaa', 'pkg-a', 'high'], ['GHSA-bbbb-bbbb-bbbb', 'pkg-b', 'critical']), known);
    expect(verdict.ok).toBe(false);
    expect(verdict.unknown.map((a) => a.id)).toEqual(['GHSA-bbbb-bbbb-bbbb']);
    expect(verdict.message).toMatch(/1 new production advisory/);
  });

  it('OK: passes when every advisory is known, and reports fixed ones that can be removed', () => {
    expect(evaluateAudit(report(['GHSA-aaaa-aaaa-aaaa', 'pkg-a', 'high']), known)).toMatchObject({ ok: true, resolved: [] });
    const clean = evaluateAudit(report(), known);
    expect(clean).toMatchObject({ ok: true, resolved: ['GHSA-aaaa-aaaa-aaaa'] });
    expect(clean.message).toMatch(/can be removed/);
  });

  it('AUDIT-fails-when-audit-cannot-run (never passes silently)', () => {
    expect(evaluateAudit({ error: { code: 'ENOTFOUND', summary: 'network down' } }, known).ok).toBe(false);
    expect(evaluateAudit(null, known).ok).toBe(false);
    expect(evaluateAudit({}, known).ok).toBe(false);
  });

  it('OK: every known production advisory names the task that will fix it', () => {
    const entries = Object.entries(baseline.audit.knownProductionAdvisories);
    expect(entries.length).toBe(2);   // 14 → 3 (SEC-03, Express sub-dependencies) → 2 (SEC-01, mongodb 6.22)
    for (const [id, reason] of entries) {
      expect(id).toMatch(/^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/);
      expect(reason).toMatch(/SEC-0\d/);
    }
  });
});

describe('CI workflow file (.github/workflows/ci.yml)', () => {
  const workflow = read('.github/workflows/ci.yml');

  it('CI-workflow-is-read-only-and-uses-no-secrets', () => {
    expect(workflow).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(workflow).not.toMatch(/secrets\./);
    expect(workflow).not.toMatch(/MONGODB_URI|SESSION_SECRET/);
    expect(workflow.match(/persist-credentials: false/g)).toHaveLength(3);
  });

  it('OK: runs the three checks, with the locked dependencies, on Node 22 and 24', () => {
    for (const command of ['npm run test:tz', 'npm run lint:check', 'npm run audit:check', 'npm ci']) {
      expect(workflow).toContain(`run: ${command}`);
    }
    expect(workflow).toMatch(/node: \['22', '24'\]/);
    expect(workflow).toMatch(/^ {2}pull_request:$/m);
  });
});
