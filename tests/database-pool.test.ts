import { describe, expect, it } from 'vitest';
import type { AppEnv } from '../server/config/env.js';
import { createPool } from '../server/database/pool.js';

describe('createPool', () => {
  // Known bug, planned for Cycle 1. node-postgres emits 'error' on the pool when
  // an idle connection is dropped (database restart, pooler timeout, network
  // blip). With no listener Node treats it as an uncaught exception and the API
  // process exits. The fix is a pool.on('error') handler that logs and carries
  // on. When it lands this test starts failing: delete `.fails`.
  it.fails('registers an error handler so a dropped idle connection cannot crash the process', async () => {
    const pool = createPool({ DATABASE_URL: 'postgres://user:pass@localhost:1/none', DATABASE_SSL: false } as AppEnv);
    try {
      expect(pool.listenerCount('error')).toBeGreaterThan(0);
    } finally {
      await pool.end();
    }
  });
});
