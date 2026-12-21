// Pins how the server uses the MongoDB driver (task SEC-01). Every result below comes from a driver
// call in server.js (insertOne, insertMany, find + sort, findOneAndUpdate, updateOne, deleteOne,
// deleteMany, ObjectId). They must be the same before and after updating the driver.
// Labels as in tests/fixtures/synthetic-ledger.mjs. In-memory MongoDB, synthetic users only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { ObjectId } from 'mongodb';
import { loadServer } from '../helpers/test-server.mjs';

const HEX_ID = /^[0-9a-f]{24}$/;

let server;
let alice;
let bob;

async function registeredAgent(name, email) {
  const agent = request.agent(server.app);
  const res = await agent.post('/api/auth/register').send({ name, email, password: 'Synthetic-driver-1' });
  if (res.status !== 201) throw new Error(`setup: register ${email} returned ${res.status}`);
  return agent;
}

beforeAll(async () => {
  server = await loadServer();
  alice = await registeredAgent('Synthetic Driver Alice', 'driver.alice@example.test');
  bob = await registeredAgent('Synthetic Driver Bob', 'driver.bob@example.test');
}, 120_000);
afterAll(async () => { await server?.stop(); }, 60_000);

describe('creating and reading entries (insertOne, find)', () => {
  it('OK: a created entry gets a 24-character id, and the list returns it with the same id and fields', async () => {
    const created = await alice.post('/api/me/expenses').send({ description: 'Synthetic groceries', amount: 42.5, category: 'Food' });
    expect(created.status).toBe(201);
    expect(created.body.item.id).toMatch(HEX_ID);
    expect(created.body.item).toMatchObject({ description: 'Synthetic groceries', amount: 42.5, category: 'Food' });

    const list = await alice.get('/api/me/expenses');
    expect(list.status).toBe(200);
    const found = list.body.items.find((item) => item.id === created.body.item.id);
    expect(found).toMatchObject({ description: 'Synthetic groceries', amount: 42.5, category: 'Food' });
    expect(found).not.toHaveProperty('_id');
  });

  it('OK: value types survive the round trip (number, string, boolean, null, array, nested object)', async () => {
    const value = { amount: 1234.56, note: 'synthetic $ text', recurring: true, endDate: null, tags: ['a', 'b'], meta: { source: 'test', count: 2 } };
    const created = await alice.post('/api/me/income').send(value);
    expect(created.status).toBe(201);
    const list = await alice.get('/api/me/income');
    const found = list.body.items.find((item) => item.id === created.body.item.id);
    expect(found).toMatchObject(value);
    expect(typeof found.amount).toBe('number');
    expect(typeof found.recurring).toBe('boolean');
  });

  it('OK: the database stores userId as a text string and the id as an ObjectId', async () => {
    const created = await alice.post('/api/me/savings').send({ name: 'Synthetic goal', target: 500 });
    const db = await server.getDb();
    const stored = await db.collection('savings').findOne({ _id: new ObjectId(created.body.item.id) });
    expect(stored._id).toBeInstanceOf(ObjectId);
    expect(typeof stored.userId).toBe('string');
    expect(stored.userId).toMatch(HEX_ID);
    expect(stored.target).toBe(500);
  });
});

describe('updating and deleting one entry (findOneAndUpdate, deleteOne)', () => {
  it('OK: an update returns the whole updated entry (not a wrapper), keeps other fields and the id', async () => {
    const created = await alice.post('/api/me/expenses').send({ description: 'Synthetic bus pass', amount: 30, category: 'Transport' });
    const { id } = created.body.item;
    const updated = await alice.patch(`/api/me/expenses/${id}`).send({ amount: 35 });
    expect(updated.status).toBe(200);
    expect(Object.keys(updated.body)).toEqual(['item']);
    expect(updated.body.item).toMatchObject({ id, description: 'Synthetic bus pass', amount: 35, category: 'Transport' });
    expect(typeof updated.body.item.updatedAt).toBe('string');
  });

  it('OK: another user cannot update or delete the entry (404), and it stays unchanged', async () => {
    const created = await alice.post('/api/me/expenses').send({ description: 'Synthetic private item', amount: 10 });
    const { id } = created.body.item;
    expect((await bob.patch(`/api/me/expenses/${id}`).send({ amount: 999 })).status).toBe(404);
    expect((await bob.delete(`/api/me/expenses/${id}`)).status).toBe(404);
    const list = await alice.get('/api/me/expenses');
    expect(list.body.items.find((item) => item.id === id)).toMatchObject({ amount: 10 });
  });

  it('OK: deleting removes only that entry; deleting it again is 404', async () => {
    const keep = await alice.post('/api/me/income').send({ source: 'Synthetic keep', amount: 1 });
    const drop = await alice.post('/api/me/income').send({ source: 'Synthetic drop', amount: 2 });
    expect((await alice.delete(`/api/me/income/${drop.body.item.id}`)).status).toBe(204);
    expect((await alice.delete(`/api/me/income/${drop.body.item.id}`)).status).toBe(404);
    const ids = (await alice.get('/api/me/income')).body.items.map((item) => item.id);
    expect(ids).toContain(keep.body.item.id);
    expect(ids).not.toContain(drop.body.item.id);
  });
});

describe('replacing a whole list (deleteMany + insertMany) and sorting', () => {
  it('OK: replace returns the new entries in the order sent, each with a new id; old entries are gone', async () => {
    const carol = await registeredAgent('Synthetic Driver Carol', 'driver.carol@example.test');
    await carol.post('/api/me/expenses').send({ description: 'Synthetic old entry', amount: 5 });
    const items = [
      { id: 'client-side-id', description: 'Synthetic first', amount: 1, createdAt: '2026-03-01T00:00:00.000Z' },
      { description: 'Synthetic second', amount: 2, createdAt: '2026-01-01T00:00:00.000Z' },
      { description: 'Synthetic third', amount: 3, createdAt: '2026-02-01T00:00:00.000Z' }
    ];
    const replaced = await carol.put('/api/me/expenses').send({ items });
    expect(replaced.status).toBe(200);
    expect(replaced.body.items.map((item) => item.description)).toEqual(['Synthetic first', 'Synthetic second', 'Synthetic third']);
    const ids = replaced.body.items.map((item) => item.id);
    ids.forEach((id) => expect(id).toMatch(HEX_ID));
    expect(new Set(ids).size).toBe(3);
    expect(ids).not.toContain('client-side-id');

    const list = await carol.get('/api/me/expenses');
    expect(list.body.items.map((item) => item.description)).toEqual(['Synthetic second', 'Synthetic third', 'Synthetic first']);
  });

  it('OK: replacing with an empty list clears that list only for this user', async () => {
    const dave = await registeredAgent('Synthetic Driver Dave', 'driver.dave@example.test');
    await dave.post('/api/me/savings').send({ name: 'Synthetic fund', target: 100 });
    const bobBefore = (await bob.get('/api/me/savings')).body.items.length;
    await bob.post('/api/me/savings').send({ name: 'Synthetic Bob fund', target: 50 });
    const cleared = await dave.put('/api/me/savings').send({ items: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body.items).toEqual([]);
    expect((await dave.get('/api/me/savings')).body.items).toEqual([]);
    expect((await bob.get('/api/me/savings')).body.items.length).toBe(bobBefore + 1);
  });
});

describe('account data (updateOne, deleteMany, export)', () => {
  it('OK: a profile update is saved and returned (email normalized)', async () => {
    const erin = await registeredAgent('Synthetic Driver Erin', 'driver.erin@example.test');
    const res = await erin.patch('/api/me/profile').send({ name: '  Synthetic Erin Renamed ', email: ' Driver.Erin2@Example.TEST ' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: 'Synthetic Erin Renamed', email: 'driver.erin2@example.test' });
    expect(res.body.user.id).toMatch(HEX_ID);
    expect((await erin.get('/api/auth/session')).body.user).toMatchObject({ email: 'driver.erin2@example.test' });
  });

  it('OK: a password change is saved: the new password logs in, the old one does not', async () => {
    const frank = await registeredAgent('Synthetic Driver Frank', 'driver.frank@example.test');
    const res = await frank.patch('/api/me/password').send({ currentPassword: 'Synthetic-driver-1', newPassword: 'Synthetic-driver-2' });
    expect(res.status).toBe(204);
    const login = (password) => request(server.app).post('/api/auth/login').send({ email: 'driver.frank@example.test', password });
    expect((await login('Synthetic-driver-2')).status).toBe(200);
    expect((await login('Synthetic-driver-1')).status).toBe(401);
  });

  it('OK: export lists only this user\'s entries; "clear all data" removes them for this user only', async () => {
    const gina = await registeredAgent('Synthetic Driver Gina', 'driver.gina@example.test');
    await gina.post('/api/me/income').send({ source: 'Synthetic salary', amount: 100 });
    await gina.post('/api/me/expenses').send({ description: 'Synthetic rent', amount: 50 });
    const exported = await gina.get('/api/me/export');
    expect(exported.status).toBe(200);
    expect(exported.body.income).toHaveLength(1);
    expect(exported.body.expenses).toHaveLength(1);
    expect(exported.body.income[0].id).toMatch(HEX_ID);

    const bobIncomeBefore = (await bob.get('/api/me/income')).body.items.length;
    await bob.post('/api/me/income').send({ source: 'Synthetic Bob pay', amount: 7 });
    expect((await gina.delete('/api/me/data')).status).toBe(204);
    const after = (await gina.get('/api/me/export')).body;
    expect([after.income, after.expenses, after.savings, after.settings]).toEqual([[], [], [], []]);
    expect((await bob.get('/api/me/income')).body.items.length).toBe(bobIncomeBefore + 1);
  });
});

describe('ObjectId rules the server relies on (session check, ids in URLs)', () => {
  it('OK: a 24-character hex id is valid and round-trips to the same text', () => {
    expect(ObjectId.isValid('0123456789abcdef01234567')).toBe(true);
    expect(new ObjectId('0123456789abcdef01234567').toString()).toBe('0123456789abcdef01234567');
  });

  it('OK: upper-case hex is also a valid id', () => {
    expect(ObjectId.isValid('0123456789ABCDEF01234567')).toBe(true);
  });

  it('OK: ordinary text, empty text, 12-character text, padded or wrong-length hex are not valid ids', () => {
    // The session check (verifySessionToken) relies on this to reject a malformed userId.
    for (const text of ['not-an-id', '', 'twelve-chars', ' 0123456789abcdef01234567', '0123456789abcdef0123456', '0123456789abcdef0123456g']) {
      expect(ObjectId.isValid(text), JSON.stringify(text)).toBe(false);
    }
  });
});
