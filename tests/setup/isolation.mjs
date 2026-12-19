// Runs before every test file. Keeps tests isolated from real services.
import { normalizeZone, currentTimeZone } from '../helpers/timezone.mjs';

// 1. No network: tests use the in-memory fake API. Any real request fails loudly.
globalThis.fetch = async (url) => {
  throw new Error(`Network access is blocked in tests (attempted: ${url})`);
};

// 2. Never a non-local database. Only localhost or an in-memory server address is allowed.
const uri = process.env.MONGODB_URI;
if (uri && !/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$|\?)/.test(uri)) {
  throw new Error('Refusing to run tests: MONGODB_URI is not a local database address.');
}

// 3. If a time zone was requested, it must really be in effect.
if (process.env.TZ && normalizeZone(process.env.TZ) !== currentTimeZone) {
  throw new Error(`TZ=${process.env.TZ} was requested but the runtime uses ${currentTimeZone}.`);
}
