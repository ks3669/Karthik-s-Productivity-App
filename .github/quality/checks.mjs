import assert from 'node:assert/strict';
import { allowed, checkBoundaries, imports } from './boundaries.mjs';
import { overlap, report } from './overlap.mjs';

assert.deepEqual(imports("import x from './x'; export * from './y'; import('./z'); // import('./fake')"), ['./x', './y', './z']);
assert(!allowed('domain/tasks.ts', 'core/storage'));
assert(!allowed('core/auth/session.ts', 'features/notes/editor'));
assert(!allowed('features/home/HomePage.tsx', 'features/gmail/private'));
assert(allowed('features/home/HomePage.tsx', 'features/gmail/useEmailReview'));
assert(allowed('features/notes/editor.ts', 'core/storage'));
assert.deepEqual(overlap([{filename:'old'}], [{filename:'new', previous_filename:'old'}]), ['old']);
assert.deepEqual(overlap([{filename:'a'}], [{filename:'b'}]), []);
checkBoundaries();
if (process.env.PR_NUMBER) report();
