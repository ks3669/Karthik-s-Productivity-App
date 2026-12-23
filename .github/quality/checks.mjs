import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allowed, checkBoundaries, imports } from './boundaries.mjs';
import { overlap, report } from './overlap.mjs';
import { checkStyle, classClashes, codeProblems, contrast, cssProblems, faintWords } from './style.mjs';

assert.deepEqual(imports("import x from './x'; export * from './y'; import('./z'); // import('./fake')"), ['./x', './y', './z']);
assert(!allowed('domain/tasks.ts', 'core/storage'));
assert(!allowed('core/auth/session.ts', 'features/notes/editor'));
assert(!allowed('features/home/HomePage.tsx', 'features/gmail/private'));
assert(allowed('features/home/HomePage.tsx', 'features/gmail/useEmailReview'));
assert(allowed('features/notes/editor.ts', 'core/storage'));
assert.deepEqual(overlap([{filename:'old'}], [{filename:'new', previous_filename:'old'}]), ['old']);
assert.deepEqual(overlap([{filename:'a'}], [{filename:'b'}]), []);
checkBoundaries();

assert.equal(cssProblems('.a { color: #fff; font-size: 0.78rem; font-weight: 700; margin: 0 !important }').length, 4);
assert.equal(cssProblems('.a { background: linear-gradient(rgb(0 0 0 / 0.1), transparent) }').length, 1);
assert.deepEqual(cssProblems('@media (max-width: 640px) { .a:hover { color: var(--pal-text); font-size: var(--text-sm); font-weight: 600 } } /* #fff */'), []);
assert.equal(codeProblems('<p className="text-[0.78rem] font-bold bg-slate-900/40" style={{ color: \'#fff\' }} />').length, 4);
assert.deepEqual(codeProblems('<a href="#notes" className="text-muted rounded-lg font-medium flex-1" data-id="#1" />'), []);
assert.equal(classClashes([['features/a/a.css', '.row { top: 0 }'], ['features/b/b.css', '.b, .row:hover { top: 0 }']]).length, 1);
assert.equal(classClashes([['features/a/a.css', '.btn { top: 0 }'], ['styles/controls.css', '.btn { top: 0 }']]).length, 1);
assert.deepEqual(classClashes([['features/a/a.css', '.a .btn { top: 0 }'], ['styles/controls.css', '.btn, .a li { top: 0 }']]), []);
assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
const tokens = readFileSync('src/styles/tokens.css', 'utf8');
assert(faintWords(tokens.replace('--pal-text-muted: #6a6862', '--pal-text-muted: #a9a79f')).length, 'grey that is too light is found');
checkStyle();
if (process.env.PR_NUMBER) report();
