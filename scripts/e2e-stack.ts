import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { hashPassword } from '../server/security/passwords.js';
import { createAdminAuth, createTestDatabase } from '../tests/integration/helpers/test-database.js';
import { E2E } from '../e2e/config.js';

/**
 * Starts everything the browser tests need and tears it down afterwards:
 * a throwaway PostgreSQL database (migrated and seeded like a deployment), the
 * Express API and the Next.js dev server. Playwright runs this as its webServer
 * and stops it with SIGTERM when the run ends.
 *
 * Requires TEST_DATABASE_URL, like the integration tests.
 *
 * TODO(cycle-1): the API connects as the database owner because checkout is
 * broken under the production role (see tests/integration/order-service.test.ts).
 * Switch to `database.urls.app` once that bug is fixed.
 */

const children: ChildProcess[] = [];
let shuttingDown = false;

function start(name: string, args: string[], env: Record<string, string>) {
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on('line', (line) => console.log(`[${name}] ${line}`));
  }
  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[${name}] exited unexpectedly (${signal ?? code}). Stopping the stack.`);
      void shutdown(1);
    }
  });
  children.push(child);
  return child;
}

async function waitFor(url: string, label: string, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 300));
  }
  throw new Error(`${label} did not become ready at ${url}`);
}

const database = await createTestDatabase();

async function shutdown(code: number) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) child.kill('SIGTERM');
  await Promise.allSettled(children.map((child) => new Promise((resolveExit) => {
    if (child.exitCode !== null || child.signalCode !== null) resolveExit(undefined);
    else child.once('exit', resolveExit);
    setTimeout(() => { child.kill('SIGKILL'); resolveExit(undefined); }, 5_000).unref();
  })));
  await database.close().catch((error: unknown) => console.error('Could not drop the e2e database:', error));
  process.exit(code);
}
process.on('SIGTERM', () => void shutdown(0));
process.on('SIGINT', () => void shutdown(0));

try {
  await createAdminAuth(database.ownerPool, {
    email: E2E.admin.email,
    passwordHash: await hashPassword(E2E.admin.password),
  });

  start('api', ['--import', 'tsx', 'server/server.ts'], {
    NODE_ENV: 'test',
    PORT: String(E2E.apiPort),
    DATABASE_URL: database.urls.owner,
    DATABASE_SSL: 'false',
    IP_HASH_SECRET: 'e'.repeat(32),
    ORDER_TOKEN_SECRET: 'o'.repeat(32),
    SUPABASE_URL: 'https://storage.test.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-test-key',
    WHATSAPP_NUMBER: '573001112233',
    WEB_ORIGIN: E2E.webUrl,
  });
  await waitFor(`${E2E.apiUrl}/health`, 'API');

  start('web', ['node_modules/next/dist/bin/next', 'dev', '--port', String(E2E.webPort)], {
    NODE_ENV: 'development',
    NEXT_PUBLIC_API_URL: E2E.apiUrl,
    NEXT_TELEMETRY_DISABLED: '1',
  });
  await waitFor(E2E.webUrl, 'Web');
  console.log('[stack] ready');
} catch (error) {
  console.error(error);
  await shutdown(1);
}
