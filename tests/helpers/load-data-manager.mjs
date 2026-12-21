// Loads the REAL, unchanged src/js/dataManager.js into a fake browser environment.
// The source file is read as-is and run with stand-ins for the browser globals it uses
// (window.apiRequest, window.auth, window.appUI, localStorage). It runs in the test's own
// JavaScript realm, so Vitest fake timers control its `new Date()`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createFakeApi } from './fake-api.mjs';

export const DATA_MANAGER_PATH = fileURLToPath(new URL('../../src/js/dataManager.js', import.meta.url));
const SOURCE = readFileSync(DATA_MANAGER_PATH, 'utf8');

export const SYNTHETIC_USER = Object.freeze({
  id: 'synthetic-user-1',
  name: 'Synthetic Tester',
  email: 'synthetic.tester@example.test'
});

export function loadDataManager({ api = createFakeApi({ userId: SYNTHETIC_USER.id }), user = SYNTHETIC_USER, confirm = true } = {}) {
  const store = new Map();
  const localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key)
  };
  const window = {
    apiRequest: api.apiRequest,
    auth: { getCurrentUser: () => user },
    appUI: { confirm: async () => confirm, formatCurrency: (value) => `$${Number(value).toFixed(2)}` }
  };

  // `window` and `localStorage` are parameters, so the script sees them as globals.
  const createDataManagerClass = new Function('window', 'localStorage', `${SOURCE}\n;return DataManager;`);
  const DataManager = createDataManagerClass(window, localStorage);
  return { dm: new DataManager(), api, localStorage };
}
