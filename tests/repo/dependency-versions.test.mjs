// Security regression test for task SEC-03: the production copies of Express's sub-dependencies
// are at least the versions that fix their known advisories. Reads package-lock.json (what
// `npm ci` installs locally, in CI and on the server).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const lock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8'));

const atLeast = (version, minimum) => {
  const a = version.split('.').map(Number);
  const b = minimum.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) { if (a[i] !== b[i]) return a[i] > b[i]; }
  return true;
};

// Every installed copy that production uses (dev-only copies are excluded).
const productionCopies = (name) => Object.entries(lock.packages)
  .filter(([path, info]) => (path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`)) && !info.dev)
  .map(([path, info]) => ({ path, version: info.version }));

const FIXED = {
  'proxy-addr': ['2.0.8', 'GHSA-jqcg-44mw-7w3h'],
  'body-parser': ['2.4.0', 'GHSA-27r3-jxmh-p828, GHSA-wqch-xfxh-vrr4, GHSA-v422-hmwv-36x6'],
  'path-to-regexp': ['8.4.0', 'GHSA-j3q9-mxjg-w52f, GHSA-27v5-c462-wpq7'],
  qs: ['6.16.1', 'GHSA-6rw7-vpxm-498p, GHSA-w7fw-mjwx-w883, GHSA-q8mj-m7cp-5q26, GHSA-4mjr-xmp4-gh2g, GHSA-6pq8-jhm2-2vcw']
};

describe('SEC-03: Express sub-dependencies are patched', () => {
  it.each(Object.entries(FIXED))('SEC-03-express-subdeps-patched: %s', (name, [minimum, advisories]) => {
    const copies = productionCopies(name);
    expect(copies.length, `${name} not found in package-lock.json`).toBeGreaterThan(0);
    const old = copies.filter((c) => !atLeast(c.version, minimum));
    expect(old, `${name} must be >= ${minimum} (fixes ${advisories})`).toEqual([]);
  });

  it('OK: the version comparison works', () => {
    expect(atLeast('2.0.8', '2.0.8')).toBe(true);
    expect(atLeast('2.0.10', '2.0.8')).toBe(true);
    expect(atLeast('2.0.7', '2.0.8')).toBe(false);
    expect(atLeast('6.17.2', '6.16.1')).toBe(true);
    expect(atLeast('6.16.0', '6.16.1')).toBe(false);
  });
});
