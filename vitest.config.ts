import { defineConfig } from 'vitest/config';

// Fast unit/boundary tests with no external services. Database-backed tests live
// in tests/integration and run through vitest.integration.config.ts.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/integration/**', 'node_modules/**'],
    restoreMocks: true,
    clearMocks: true,
  },
});
