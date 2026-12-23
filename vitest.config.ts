import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Same result on every machine. Tests that need cloud sync turn it on with synthetic values,
    // so a build that has real settings never uses them in tests.
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    setupFiles: ['./vitest.setup.ts'],
    environmentOptions: {
      jsdom: {
        url: 'http://localhost/'
      }
    }
  }
});
