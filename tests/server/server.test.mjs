// Server tests (Phase 0 Step 4): which files are public, that pages and their files still load,
// redirects, a basic login flow, and how the server starts and which network address it binds.
// Uses a temporary in-memory MongoDB only. Labels as in tests/fixtures/synthetic-ledger.mjs.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import request from 'supertest';
import { loadServer, startMemoryDatabase, testEnvironment, SERVER_PATH, PROJECT_ROOT } from '../helpers/test-server.mjs';

let server;
beforeAll(async () => { server = await loadServer(); }, 120_000);
afterAll(async () => { await server?.stop(); }, 60_000);

const LANDING_PAGE = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

// ---------------------------------------------------------------- P0-D1: loading vs starting
describe('loading server.js (P0-D1)', () => {
  it('OK: server.js exports the app, getDb and startServer for tests', () => {
    expect(typeof server.app).toBe('function');
    expect(typeof server.getDb).toBe('function');
    expect(typeof server.startServer).toBe('function');
  });

  it('P0-D1-require-does-not-start-server: loading the module neither connects nor listens', async () => {
    // A database address where nothing listens: if loading server.js tried to start, it would fail and exit 1.
    const result = await runNode(['-e', `require(${JSON.stringify(SERVER_PATH)}); console.log('loaded-ok')`],
      { MONGODB_URI: 'mongodb://127.0.0.1:1/', NODE_ENV: 'test', SESSION_SECRET: 'x'.repeat(64), PORT: '0' }, 15_000);
    expect(result.stdout).toContain('loaded-ok');
    expect(result.stdout).not.toContain('Server running');
    expect(result.code).toBe(0);
  }, 30_000);
});

// ---------------------------------------------------------------- M1: static file exposure
const MUST_NOT_BE_SERVED = [
  '/server.js', '/package.json', '/package-lock.json', '/README.md',
  '/cookies.txt', '/login-payload.json', '/data/mock-date.json',
  '/simple-test.html', '/test-all-pages.html', '/test-dashboard.html', '/test-features.html',
  '/test-login.html', '/test-navbar.html', '/test-server-paths.html',
  '/node_modules/express/package.json', '/docker-compose.yml', '/vitest.config.mjs',
  '/scripts/test-all-timezones.mjs', '/tests/setup/isolation.mjs',
  '/.env', '/.env.example', '/.git/config', '/.gitignore', '/.eslintrc.json',
  // New home of the development files (Step 6): still never served.
  '/dev/test-login.html', '/dev/login-payload.json', '/dev/mock-date.json'
];

describe('M1: private project files are not served', () => {
  it.each(MUST_NOT_BE_SERVED)('M1-static-does-not-serve %s (404)', async (path) => {
    const res = await request(server.app).get(path);
    expect(res.status).toBe(404);
    expect(res.text).not.toBe(LANDING_PAGE);
  });

  it.each(['/src/%2e%2e/server.js', '/src/%2e%2e/dev/login-payload.json', '/assets/%2e%2e/package.json'])(
    'M1-static-blocks-path-traversal %s (not served)', async (path) => {
      const res = await request(server.app).get(path);
      expect([400, 403, 404]).toContain(res.status);
      expect(res.text).not.toMatch(/require\(|"password"|"dependencies"/);
    });
});

// ---------------------------------------------------------------- pages and every file they load
const PAGES = ['/', '/index.html', '/src/html/login.html', '/src/html/register.html', '/src/html/dashboard.html',
  '/src/html/income.html', '/src/html/expenses.html', '/src/html/savings.html', '/src/html/settings.html', '/src/html/navbar.html'];

// Known dead reference, kept for Phase 1 (plan §3): navbar.html is inserted with innerHTML, so this script never runs.
const KNOWN_BROKEN_LINKS = { '/src/html/navbar.html': ['/src/html/navbar.js'] };

const localLinks = (html, pagePath) => [...new Set([...html.matchAll(/(?:src|href)="([^"#]+)"/g)]
  .map((m) => m[1]).filter((u) => !/^(https?:|mailto:|javascript:)/.test(u))
  .map((u) => new URL(u, `http://localhost${pagePath}`).pathname))];

describe('pages and the files they load still work', () => {
  it.each(PAGES)('OK: page %s loads (200, HTML)', async (page) => {
    const res = await request(server.app).get(page);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
  });

  it.each(PAGES)('OK: every local file linked from %s loads (200, not the landing page)', async (page) => {
    const html = (await request(server.app).get(page)).text;
    const broken = [];
    for (const link of localLinks(html, page)) {
      if ((KNOWN_BROKEN_LINKS[page] || []).includes(link)) continue;
      const res = await request(server.app).get(link);
      const ok = res.status === 200 || res.status === 302;
      const fallback = link !== '/' && link !== '/index.html' && res.text === LANDING_PAGE;
      if (!ok || fallback) broken.push(`${link} (${res.status}${fallback ? ', landing page' : ''})`);
    }
    expect(broken).toEqual([]);
  });

  it('KNOWN ISSUE (Phase 1, plan §3): navbar.html still references the missing navbar.js (now 404 instead of the landing page)', async () => {
    const res = await request(server.app).get('/src/html/navbar.js');
    expect(res.status).toBe(404);
  });

  it('OK: stylesheets and scripts are served with the right content type', async () => {
    expect((await request(server.app).get('/src/css/app-shell.css')).headers['content-type']).toMatch(/text\/css/);
    expect((await request(server.app).get('/src/js/dataManager.js')).headers['content-type']).toMatch(/javascript/);
    expect((await request(server.app).get('/assets/icons/income.svg')).headers['content-type']).toMatch(/image\/svg\+xml/);
  });

  it('OK: an unknown page address without a file extension still shows the landing page (unchanged)', async () => {
    const res = await request(server.app).get('/some-unknown-page');
    expect(res.status).toBe(200);
    expect(res.text).toBe(LANDING_PAGE);
  });

  it('OK: an unknown file address (with an extension) is 404, not the landing page', async () => {
    expect((await request(server.app).get('/favicon.ico')).status).toBe(404);
    expect((await request(server.app).get('/src/js/does-not-exist.js')).status).toBe(404);
  });

  it('KNOWN ISSUE (Phase 1, plan §3 Low): an unknown /api/ route still returns the landing page with 200', async () => {
    const res = await request(server.app).get('/api/does-not-exist');
    expect(res.status).toBe(200);
    expect(res.text).toBe(LANDING_PAGE);
  });
});

// ---------------------------------------------------------------- redirects (unchanged)
describe('short page addresses redirect as before', () => {
  it.each([
    ['/dashboard', '/src/html/dashboard.html'], ['/income', '/src/html/income.html'], ['/expenses', '/src/html/expenses.html'],
    ['/savings', '/src/html/savings.html'], ['/settings', '/src/html/settings.html'], ['/login', '/src/html/login.html'],
    ['/register', '/src/html/register.html'], ['/navbar.html', '/src/html/navbar.html']
  ])('OK: %s -> %s', async (from, to) => {
    const res = await request(server.app).get(from);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(to);
  });
});

// ---------------------------------------------------------------- basic account and data flow (synthetic user)
describe('basic login and data flow (synthetic user, in-memory database)', () => {
  const user = { name: 'Synthetic Server Tester', email: 'server.tester@example.test', password: `Synthetic-${Date.now()}` };

  it('OK: register, session, logout, login, wrong password, duplicate email', async () => {
    const agent = request.agent(server.app);
    expect((await agent.post('/api/auth/register').send(user)).status).toBe(201);
    const session = await agent.get('/api/auth/session');
    expect(session.status).toBe(200);
    expect(session.body.user).toEqual({ id: expect.any(String), name: user.name, email: user.email });
    expect((await agent.post('/api/auth/logout')).status).toBe(204);
    expect((await agent.get('/api/auth/session')).status).toBe(401);
    expect((await agent.post('/api/auth/login').send({ email: user.email, password: 'wrong' })).status).toBe(401);
    expect((await agent.post('/api/auth/login').send({ email: user.email, password: user.password })).status).toBe(200);
    expect((await agent.get('/api/auth/session')).status).toBe(200);
    expect((await request(server.app).post('/api/auth/register').send(user)).status).toBe(409);
  });

  it('OK: a saved income entry is returned only to its owner', async () => {
    const owner = request.agent(server.app);
    await owner.post('/api/auth/login').send({ email: user.email, password: user.password });
    const created = await owner.post('/api/me/income').send({ amount: '100.00', category: 'Salary', date: '2026-12-15' });
    expect(created.status).toBe(201);
    expect((await owner.get('/api/me/income')).body.items.map((i) => i.amount)).toEqual(['100.00']);

    const other = request.agent(server.app);
    await other.post('/api/auth/register').send({ name: 'Other Tester', email: 'other.tester@example.test', password: 'Synthetic-other' });
    expect((await other.get('/api/me/income')).body.items).toEqual([]);
  });
});

// ---------------------------------------------------------------- L-NET: which network address the server binds
describe('L-NET: network address the server listens on', () => {
  const listenWith = async (host) => {
    process.env.LISTEN_HOST = host ?? '';
    const httpServer = await server.startServer({ port: 0 });
    const { address } = httpServer.address();
    await new Promise((resolve) => httpServer.close(resolve));
    return address;
  };

  it('L-NET-listen-host-localhost-only: LISTEN_HOST=127.0.0.1 listens on this computer only', async () => {
    expect(await listenWith('127.0.0.1')).toBe('127.0.0.1');
  });

  it('OK (production unchanged): without LISTEN_HOST the server listens on all interfaces, as on Render', async () => {
    expect(['::', '0.0.0.0']).toContain(await listenWith(undefined));
  });

  it('OK (production start path): "node server.js" still starts and serves pages without LISTEN_HOST', async () => {
    const database = await startMemoryDatabase();
    const port = await freePort();
    const env = { ...testEnvironment(database.uri), PORT: String(port) };
    const child = spawn(process.execPath, [SERVER_PATH], { cwd: PROJECT_ROOT, env: withoutListenHost({ ...process.env, ...env }) });
    try {
      const output = await waitForOutput(child, /Server running on port \d+/, 30_000);
      expect(output).toContain(`Server running on port ${port}`);
      expect(output).toMatch(/all network interfaces/);
      const res = await fetchLocal(`http://127.0.0.1:${port}/`);
      expect(res.status).toBe(200);
    } finally {
      child.kill();
      await database.stop();
    }
  }, 90_000);
});

// ---------------------------------------------------------------- helpers
// Empty (not deleted): server.js fills in settings missing from its .env file, and an empty value counts as unset.
function withoutListenHost(env) { return { ...env, LISTEN_HOST: '' }; }

function runNode(args, env, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: PROJECT_ROOT, env: withoutListenHost({ ...process.env, ...env }) });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}

function waitForOutput(child, pattern, timeoutMs) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${pattern}. Output:\n${output}`)), timeoutMs);
    const onData = (d) => { output += d; if (pattern.test(output)) { setTimeout(() => { clearTimeout(timer); resolve(output); }, 200); } };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Server exited early (code ${code}). Output:\n${output}`)); });
  });
}

function freePort() {
  return new Promise((resolve) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
}

// The test setup blocks the global fetch; this uses Node's http module for the one local request.
async function fetchLocal(url) {
  const { get } = await import('node:http');
  return new Promise((resolve, reject) => get(url, (res) => { res.resume(); res.on('end', () => resolve({ status: res.statusCode })); }).on('error', reject));
}
