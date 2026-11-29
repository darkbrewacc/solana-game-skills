import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    environment: 'node',
    // The LiteSVM bot match loads the program binary and plays a whole match in-process.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
