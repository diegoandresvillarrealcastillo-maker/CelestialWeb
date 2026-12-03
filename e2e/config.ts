/** Ports and credentials shared by the Playwright config, the stack launcher and the specs. */
export const E2E = {
  webPort: 3100,
  apiPort: 4100,
  webUrl: 'http://localhost:3100',
  apiUrl: 'http://localhost:4100',
  admin: {
    email: 'admin-e2e@example.test',
    // Satisfies the password policy (length, upper, lower, digit, symbol). Throwaway database only.
    password: 'E2e-Admin-Passw0rd!',
  },
} as const;
