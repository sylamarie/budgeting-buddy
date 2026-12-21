// Security regression tests for tasks SEC-03 (Express's sub-dependencies) and SEC-01 (MongoDB
// driver): the production copies are at least the versions that fix their known advisories.
// Reads package-lock.json (what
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

});

// SEC-01: the MongoDB driver used by server.js fixes GHSA-77w5-j825-v4qm (high). Stays on major 6;
// moving to major 7 (critical GHSA-qmhq-mh7j-xr7c) is task SEC-02 and will update this test on purpose.
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

describe('SEC-01: MongoDB driver is patched', () => {
  it('SEC-01-mongodb-driver-patched: every production copy of mongodb is >= 6.22.0', () => {
    const copies = productionCopies('mongodb');
    expect(copies.length, 'mongodb not found in package-lock.json').toBeGreaterThan(0);
    const old = copies.filter((c) => !atLeast(c.version, '6.22.0'));
    expect(old, 'mongodb must be >= 6.22.0 (fixes GHSA-77w5-j825-v4qm)').toEqual([]);
  });

  it('SEC-01-mongodb-driver-patched: package.json asks for ^6.22.0, so a fresh install cannot fall back', () => {
    expect(pkg.dependencies.mongodb).toBe('^6.22.0');
  });

  it('OK (scope): the production driver stays on major version 6 until SEC-02', () => {
    productionCopies('mongodb').forEach((c) => expect(c.version.split('.')[0]).toBe('6'));
  });
});

describe('version comparison helper', () => {
  it('OK: the version comparison works', () => {
    expect(atLeast('2.0.8', '2.0.8')).toBe(true);
    expect(atLeast('2.0.10', '2.0.8')).toBe(true);
    expect(atLeast('2.0.7', '2.0.8')).toBe(false);
    expect(atLeast('6.17.2', '6.16.1')).toBe(true);
    expect(atLeast('6.16.0', '6.16.1')).toBe(false);
  });
});
