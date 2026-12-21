// Phase 0 Step 6 (decision P0-D2): development-only files live in dev/, not in the project root.
// Failures name files only, never their contents.
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0').filter(Boolean);
const has = (file) => tracked.includes(file);

const DEV_FILES = [
  'simple-test.html', 'test-all-pages.html', 'test-dashboard.html', 'test-features.html',
  'test-login.html', 'test-navbar.html', 'test-server-paths.html', 'login-payload.json'
];

describe('P0-D2: development files are kept apart from the app', () => {
  it.each(DEV_FILES)('P0-D2-dev-file-moved: %s is in dev/, not in the project root', (file) => {
    expect(has(file), `${file} is still in the project root`).toBe(false);
    expect(has(`dev/${file}`), `dev/${file} is missing`).toBe(true);
  });

  it('P0-D2-dev-file-moved: data/mock-date.json is in dev/ (the data/ folder is gone)', () => {
    expect(tracked.filter((f) => f.startsWith('data/'))).toEqual([]);
    expect(has('dev/mock-date.json')).toBe(true);
  });

  it('P0-D2-cookies-txt-removed: cookies.txt is no longer in the project', () => {
    expect(tracked.filter((f) => /(^|\/)cookies\.txt$/.test(f))).toEqual([]);
  });

  it('P0-D2-dev-json-has-only-synthetic-or-demo-passwords', () => {
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const demoPassword = readme.match(/`demo@example\.com`\s*\/\s*`([^`]+)`/)?.[1];
    const allowed = new Set(['SYNTHETIC-FIXTURE-not-a-real-password', demoPassword]);
    const problems = [];
    for (const file of tracked.filter((f) => f.startsWith('dev/') && f.endsWith('.json'))) {
      JSON.stringify(JSON.parse(readFileSync(join(ROOT, file), 'utf8')), (key, value) => {
        if (/pass(word)?/i.test(key) && typeof value === 'string' && !allowed.has(value)) problems.push(`${file}: field "${key}"`);
        return value;
      });
    }
    expect(problems).toEqual([]);
  });

  it.each(['src/css/styles.css', 'src/js/chart.js', 'src/js/currency.js', 'src/js/main.js', 'src/js/utils.js', 'src/html/index.html'])(
    'P0-unused-file-removed: %s (no page or script loaded it)', (file) => {
      expect(has(file), `${file} is still in the project`).toBe(false);
    });

  it('OK: coverage reports are ignored by Git', () => {
    const ignored = execFileSync('git', ['check-ignore', '--no-index', 'coverage/index.html'], { cwd: ROOT, encoding: 'utf8' }).trim();
    expect(ignored).toBe('coverage/index.html');
  });
});
