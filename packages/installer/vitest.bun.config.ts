import { defineConfig } from 'vitest/config';

/**
 * Tests that write a real `bun:sqlite` database (the Storage step). They must run
 * under the Bun runtime (`bunx --bun vitest`), so the Node-based workspace run
 * excludes them. Run with `bun run test:bun` from the repo root.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.bun.test.ts'],
    testTimeout: 60000,
  },
});
