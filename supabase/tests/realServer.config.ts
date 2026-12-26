import { defineConfig } from 'vitest/config';

// Only for run-real-server.sh. `npm test` has no real server, so it does not see this file.
export default defineConfig({ test: { include: ['supabase/tests/realServer.check.ts'] } });
