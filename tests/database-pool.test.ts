import { describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../server/config/env.js';
import { createPool } from '../server/database/pool.js';

function unreachablePool() {
  return createPool({ DATABASE_URL: 'postgres://user:pass@localhost:1/none', DATABASE_SSL: false } as AppEnv);
}

describe('createPool', () => {
  // node-postgres re-emits an idle client's 'error' on the pool (database
  // restart, pooler timeout, network blip). With no listener Node treats that as
  // an uncaught exception and the whole API process exits.
  it('survives an error from an idle connection', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const pool = unreachablePool();
    try {
      expect(() => pool.emit('error', new Error('terminating connection due to administrator command'))).not.toThrow();
      expect(logged).toHaveBeenCalledOnce();
    } finally {
      await pool.end();
    }
  });

  it('writes the failure to the log instead of swallowing it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const pool = unreachablePool();
    try {
      pool.emit('error', new Error('terminating connection due to administrator command'));
      expect(String(logged.mock.calls[0]?.[0])).toContain('terminating connection due to administrator command');
    } finally {
      await pool.end();
    }
  });
});
