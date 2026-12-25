import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Same result on every machine. Tests that need cloud sync turn it on with synthetic values,
    // so a build that has real settings never uses them in tests.
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    setupFiles: ['./vitest.setup.ts'],
    // Before a release the tests run on a machine with two processor cores. The usual 5 seconds are close there
    // for the longest ones, and a slow machine is no fault of the app. What they check stays the same.
    testTimeout: 20_000,
    environmentOptions: {
      jsdom: {
        url: 'http://localhost/'
      }
    }
  }
});
