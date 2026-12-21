// Pins how the server reads requests and matches routes (task SEC-03). These behaviors come from
// Express's sub-dependencies (body-parser: JSON bodies; path-to-regexp/router: URL matching;
// proxy-addr: "trust proxy"). They must be the same before and after updating those packages.
// Labels as in tests/fixtures/synthetic-ledger.mjs. In-memory MongoDB, synthetic users only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { loadServer } from '../helpers/test-server.mjs';

let server;
let agent;
beforeAll(async () => {
  server = await loadServer();
  agent = request.agent(server.app);
  const res = await agent.post('/api/auth/register')
    .send({ name: 'Synthetic Request Tester', email: 'request.tester@example.test', password: 'Synthetic-request-1' });
  if (res.status !== 201) throw new Error(`setup: register returned ${res.status}`);
}, 120_000);
afterAll(async () => { await server?.stop(); }, 60_000);

describe('JSON request bodies (body-parser)', () => {
  it('OK: malformed JSON is refused with 400', async () => {
    const res = await request(server.app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(res.status).toBe(400);
  });

  it('OK: a body over the 1 MB limit is refused with 413', async () => {
    const big = JSON.stringify({ email: 'x@example.test', password: 'p', padding: 'x'.repeat(1024 * 1024 + 10) });
    const res = await request(server.app).post('/api/auth/login').set('Content-Type', 'application/json').send(big);
    expect(res.status).toBe(413);
  });

  it('OK: a JSON value that is not an object or array (strict mode) is refused with 400', async () => {
    const res = await request(server.app).post('/api/auth/login').set('Content-Type', 'application/json').send('"just text"');
    expect(res.status).toBe(400);
  });

  it('OK: a body sent as plain text is not parsed, so login reports missing fields (400)', async () => {
    const res = await request(server.app).post('/api/auth/login').set('Content-Type', 'text/plain')
      .send('{"email":"request.tester@example.test","password":"Synthetic-request-1"}');
    expect(res.status).toBe(400);
  });

  it('OK: a normal JSON login works', async () => {
    const res = await request(server.app).post('/api/auth/login')
      .send({ email: 'request.tester@example.test', password: 'Synthetic-request-1' });
    expect(res.status).toBe(200);
  });
});

describe('URL matching (path-to-regexp / router)', () => {
  it('OK: /api/me/export is its own route, not a data type called "export"', async () => {
    const res = await agent.get('/api/me/export');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(expect.arrayContaining(['income', 'expenses', 'savings', 'settings']));
  });

  it('OK: an unknown data type gives 404 "Unknown data collection."', async () => {
    const res = await agent.get('/api/me/not-a-type');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Unknown data collection.' });
  });

  it('OK: a trailing slash matches the same route', async () => {
    expect((await agent.get('/api/me/income/')).status).toBe(200);
  });

  it('OK: routes match regardless of letter case; the type value itself is case-sensitive (404)', async () => {
    const res = await agent.get('/API/ME/INCOME');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Unknown data collection.' });
  });

  it('OK: percent-encoded letters in the type are decoded (/api/me/inc%6Fme = income)', async () => {
    expect((await agent.get('/api/me/inc%6Fme')).status).toBe(200);
  });

  it('OK: create, update and delete by id; a well-formed but unknown id gives 404', async () => {
    const created = await agent.post('/api/me/income').send({ amount: '10.00', category: 'Synthetic', date: '2026-12-15' });
    expect(created.status).toBe(201);
    const id = created.body.item.id ?? created.body.item._id;
    expect((await agent.patch(`/api/me/income/${id}`).send({ amount: '12.00' })).status).toBe(200);
    expect((await agent.patch('/api/me/income/0123456789abcdef01234567').send({ amount: '1' })).status).toBe(404);
    expect((await agent.delete(`/api/me/income/${id}`)).status).toBe(204);
  });

  it('QUESTIONABLE (pinned, Phase 1 validation): a malformed id gives 500 instead of 400', async () => {
    expect((await agent.patch('/api/me/income/not-an-id').send({ amount: '1' })).status).toBe(500);
  });

  it('OK: an API address with too many parts matches no route (404)', async () => {
    expect((await agent.delete('/api/me/income/0123456789abcdef01234567/extra')).status).toBe(404);
  });
});

describe('proxy headers (proxy-addr, "trust proxy" = 1 hop)', () => {
  it('OK: requests through a proxy (X-Forwarded-For / -Proto, as on Render) log in normally', async () => {
    const res = await request(server.app).post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.7, 10.0.0.1').set('X-Forwarded-Proto', 'https')
      .send({ email: 'request.tester@example.test', password: 'Synthetic-request-1' });
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']?.join(';')).toMatch(/HttpOnly/i);
  });
});
