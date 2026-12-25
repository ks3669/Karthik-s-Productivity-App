import { afterEach, expect, it, vi } from 'vitest';
import config from '../vitest.config.ts';

afterEach(() => vi.unstubAllEnvs());

// Vercel runs the tests again before a release and knows the real settings of the site. Google sign-in is on there.
it('keeps every setting of the site away from the tests, also one that is added later', () => {
  vi.stubEnv('VITE_OAUTH_GOOGLE_ENABLED', 'true');
  vi.stubEnv('VITE_ADDED_LATER', 'https://the-real-site.example');
  expect(config({ mode: 'test', command: 'serve' }).test.env).toMatchObject({
    VITE_SUPABASE_URL: '',
    VITE_SUPABASE_ANON_KEY: '',
    VITE_OAUTH_GOOGLE_ENABLED: '',
    VITE_ADDED_LATER: ''
  });
});
