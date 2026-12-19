// Security regression tests for plan finding C1 (a database credential was committed in .env.example).
// The repository is public, so no committed file may contain a real credential.
// Failures report only file, line and kind of problem — never the value itself.
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(join(ROOT, file), 'utf8');

// A user:password pair in a connection address is allowed only as <placeholders>, e.g. <username>:<password>.
const CREDENTIAL_URI = /[a-z][a-z0-9+.-]*:\/\/([^\s:/@'"`<>]+|<[^>\s]+>):([^\s@'"`<>]+|<[^>\s]+>)@/gi;
const isPlaceholder = (part) => /^<[^>]+>$/.test(part);

function findCredentialUris(file, text) {
  const findings = [];
  text.split(/\r?\n/).forEach((line, index) => {
    for (const match of line.matchAll(CREDENTIAL_URI)) {
      if (!(isPlaceholder(match[1]) && isPlaceholder(match[2]))) {
        findings.push({ file, line: index + 1, kind: 'connection address with a non-placeholder user:password' });
      }
    }
  });
  return findings;
}

// Settings lines of .env.example (comments and blank lines skipped).
function envEntries() {
  return read('.env.example').split(/\r?\n/)
    .map((line, index) => ({ line: index + 1, text: line.trim() }))
    .filter(({ text }) => text && !text.startsWith('#'))
    .map(({ line, text }) => { const at = text.indexOf('='); return { line, key: text.slice(0, at), value: text.slice(at + 1) }; });
}

describe('C1: no credentials in committed files', () => {
  it('C1-env-example-has-no-credentials', () => {
    expect(findCredentialUris('.env.example', read('.env.example'))).toEqual([]);
  });

  it('C1-env-example-uses-local-database: the example MONGODB_URI points to this computer', () => {
    const uri = envEntries().find((e) => e.key === 'MONGODB_URI');
    expect(uri, 'MONGODB_URI is missing from .env.example').toBeDefined();
    const isLocal = /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|\?|$)/.test(uri.value);
    expect(isLocal, `.env.example line ${uri.line}: MONGODB_URI must be a local address (127.0.0.1 or localhost)`).toBe(true);
  });

  it('C1-env-example-session-secret-is-placeholder', () => {
    const secret = envEntries().find((e) => e.key === 'SESSION_SECRET');
    expect(secret, 'SESSION_SECRET is missing from .env.example').toBeDefined();
    const placeholder = /^<[^>]+>$/.test(secret.value) || /^replace-with-/.test(secret.value);
    expect(placeholder, `.env.example line ${secret.line}: SESSION_SECRET must be a placeholder`).toBe(true);
  });

  it('C1-env-example-has-no-secret-looking-values', () => {
    const suspicious = envEntries()
      .filter(({ value }) => /^[A-Za-z0-9+/=_-]{24,}$/.test(value) && !/^replace-with-/.test(value))
      .map(({ key, line }) => ({ line, key, kind: 'long random-looking value' }));
    expect(suspicious).toEqual([]);
  });

  it('C1-readme-has-no-credentials', () => {
    expect(findCredentialUris('README.md', read('README.md'))).toEqual([]);
  });

  it('C1-no-tracked-file-contains-a-credential-uri (committed and new, not ignored)', () => {
    const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
      .split('\0').filter(Boolean)
      .filter((f) => !/\.(png|jpe?g|gif|ico|webp|woff2?|ttf|pdf|zip)$/i.test(f));
    expect(files.length).toBeGreaterThan(10);
    const findings = files.flatMap((file) => { try { return findCredentialUris(file, read(file)); } catch { return []; } });
    expect(findings).toEqual([]);
  });

  it('OK: the scanner itself recognises a credential and accepts <placeholders>', () => {
    // Fake samples are assembled at run time, so this file never contains one written out (the whole-repo scan covers it too).
    const fake = (scheme, host) => `${scheme}://someone` + ':' + `fake-not-real@${host}`;
    expect(findCredentialUris('x', `MONGODB_URI=${fake('mongodb+srv', 'cluster.example.net/db')}`)).toHaveLength(1);
    expect(findCredentialUris('x', fake('mongodb', '127.0.0.1:27017/'))).toHaveLength(1);
    expect(findCredentialUris('x', 'mongodb+srv://<username>:<password>@<cluster-url>/')).toEqual([]);
    expect(findCredentialUris('x', 'mongodb://127.0.0.1:27017/?replicaSet=rs0')).toEqual([]);
  });
});

describe('L-NET: LISTEN_HOST is documented as local only', () => {
  it('L-NET-env-example-documents-listen-host-local-only', () => {
    const text = read('.env.example');
    const entry = envEntries().find((e) => e.key === 'LISTEN_HOST');
    expect(entry, 'LISTEN_HOST is missing from .env.example').toBeDefined();
    expect(['127.0.0.1', 'localhost']).toContain(entry.value);
    expect(text).toMatch(/never set (this|LISTEN_HOST) on Render/i);
  });
});
