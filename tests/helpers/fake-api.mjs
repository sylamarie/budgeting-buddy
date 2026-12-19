// In-memory stand-in for the server's /api/me/:type routes (mirrors server.js:458-574).
// No network and no database: every test gets its own fresh, isolated store.
//
// Server rules mirrored here:
//   GET    /api/me/:type      -> { items } sorted by createdAt ascending
//   POST   /api/me/:type      -> strips id/_id, adds userId, createdAt (client value or now), updatedAt
//   PUT    /api/me/:type      -> replaces the user's whole collection (deleteMany + insertMany)
//   PATCH  /api/me/:type/:id  -> $set of the request body + updatedAt (404 if not found)
//   DELETE /api/me/:type/:id  -> 204 (404 if not found)

const TYPES = ['income', 'expenses', 'savings', 'settings'];

export function createFakeApi({ userId = 'synthetic-user-1' } = {}) {
  const collections = Object.fromEntries(TYPES.map((type) => [type, []]));
  const calls = [];
  let nextId = 1;

  const clone = (value) => structuredClone(value);
  const serialize = ({ _id, ...rest }) => ({ id: _id, ...rest });
  const notFound = (message) => Object.assign(new Error(message), { status: 404 });
  const newId = () => `fake-${String(nextId++).padStart(4, '0')}`;

  function insert(type, item, now) {
    const { id, _id, ...rest } = item || {};
    const document = { ...rest, userId, createdAt: rest.createdAt || now, updatedAt: rest.updatedAt || now, _id: newId() };
    collections[type].push(document);
    return document;
  }

  async function apiRequest(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ method, url, body: body === undefined ? undefined : clone(body) });

    const match = url.match(/^\/api\/me\/([a-z]+)(?:\/([^/]+))?$/);
    if (!match || !TYPES.includes(match[1])) throw notFound(`FakeApi: unsupported ${method} ${url}`);
    const [, type, id] = match;
    const list = collections[type];
    const now = new Date().toISOString();

    if (!id && method === 'GET') {
      const items = [...list].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      return { items: items.map((doc) => clone(serialize(doc))) };
    }
    if (!id && method === 'POST') {
      const { createdAt, ...rest } = body || {};
      const document = insert(type, { ...rest, createdAt }, now);
      document.updatedAt = now;                        // server: POST always sets updatedAt = now
      return { item: clone(serialize(document)) };
    }
    if (!id && method === 'PUT') {
      collections[type] = [];
      const items = (body?.items || []).map((item) => insert(type, item, now));
      return { items: items.map((doc) => clone(serialize(doc))) };
    }
    if (id && method === 'PATCH') {
      const document = list.find((doc) => doc._id === id);
      if (!document) throw notFound('Item not found.');
      Object.assign(document, clone(body || {}), { updatedAt: now });
      return { item: clone(serialize(document)) };
    }
    if (id && method === 'DELETE') {
      const index = list.findIndex((doc) => doc._id === id);
      if (index === -1) throw notFound('Item not found.');
      list.splice(index, 1);
      return null;                                     // 204: auth.js apiRequest returns null
    }
    throw notFound(`FakeApi: unsupported ${method} ${url}`);
  }

  return {
    apiRequest,
    calls,
    /** Put synthetic documents straight into a collection (like data already on the server). */
    seed(type, items) {
      const now = new Date().toISOString();
      return items.map((item) => serialize(clone(insert(type, item, now))));
    },
    /** Read raw stored documents (what the server would hold), as {id, ...fields}. */
    stored(type) { return collections[type].map((doc) => clone(serialize(doc))); },
    storedById(type, id) { const doc = collections[type].find((d) => d._id === id); return doc ? clone(serialize(doc)) : undefined; }
  };
}
