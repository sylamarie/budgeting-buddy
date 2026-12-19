import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.mjs'],
    environment: 'node',
    setupFiles: ['tests/setup/isolation.mjs'],
    restoreMocks: true
  }
});
