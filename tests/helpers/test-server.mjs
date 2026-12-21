// Starts an isolated, temporary MongoDB replica set in memory and loads server.js against it.
// Nothing touches a real database: the address is always mongodb://127.0.0.1:<random port>.
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const require = createRequire(import.meta.url);
export const SERVER_PATH = fileURLToPath(new URL('../../server.js', import.meta.url));
export const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

export async function startMemoryDatabase() {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uri = replSet.getUri();
  if (!/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(uri)) {
    await replSet.stop();
    throw new Error('Refusing to continue: the test database is not on 127.0.0.1.');
  }
  return { uri, stop: () => replSet.stop() };
}

/** Test settings, set BEFORE server.js loads, so its own .env loader cannot override them. */
export function testEnvironment(uri) {
  return {
    MONGODB_URI: uri,
    MONGODB_DB: 'budgeting-buddy-test',
    NODE_ENV: 'test',
    SESSION_SECRET: randomBytes(32).toString('hex'),
    PORT: '0',
    LISTEN_HOST: ''          // empty = unset; stops a local .env value from leaking into tests
  };
}

export async function loadServer() {
  const database = await startMemoryDatabase();
  Object.assign(process.env, testEnvironment(database.uri));
  delete require.cache[require.resolve(SERVER_PATH)];     // fresh module for each test file
  const server = require(SERVER_PATH);
  return {
    ...server,
    database,
    async stop() {
      if (typeof server.getDb === 'function') {
        try { (await server.getDb()).client.close(); } catch { /* not connected */ }
      }
      await database.stop();
    }
  };
}
