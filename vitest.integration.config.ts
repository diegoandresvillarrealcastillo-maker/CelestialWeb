import { defineConfig } from 'vitest/config';

// Integration tests run against a real PostgreSQL (see tests/integration/helpers).
// Files run one at a time: each builds its own database and shares one login role.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    restoreMocks: true,
    clearMocks: true,
    unstubGlobals: true,
  },
});
