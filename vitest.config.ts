import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

/** Every setting of the site that this machine has, but empty. Vercel has the real ones when it runs the tests before a release. */
const noSettings = (mode: string) =>
  Object.fromEntries(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', ...Object.keys(loadEnv(mode, process.cwd()))].map((name) => [name, '']));

export default defineConfig(({ mode }) => ({
  test: {
    // Same result on every machine, and nothing here can reach the real site. A test that needs a setting
    // sets it itself, to a made-up value.
    env: noSettings(mode),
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
}));
