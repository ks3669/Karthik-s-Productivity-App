import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allowed, checkBoundaries, imports } from './boundaries.mjs';
import { overlap, report } from './overlap.mjs';
import { checkStrict, tooMany } from './strict.mjs';
import { checkStyle, classClashes, codeProblems, contrast, cssProblems, faintWords, unknownNames } from './style.mjs';
import { WINDOWS, appFiles, looseWindows, missingWindows } from './windowList.mjs';

assert.deepEqual(imports("import x from './x'; export * from './y'; import('./z'); // import('./fake')"), ['./x', './y', './z']);
assert(!allowed('domain/tasks.ts', 'core/storage'));
assert(!allowed('core/auth/session.ts', 'features/notes/editor'));
assert(!allowed('features/home/HomePage.tsx', 'features/gmail/private'));
assert(allowed('features/home/TodayPage.tsx', 'features/gmail/useEmailReview'));
assert(allowed('features/notes/editor.ts', 'core/storage'));
assert.deepEqual(overlap([{filename:'old'}], [{filename:'new', previous_filename:'old'}]), ['old']);
assert.deepEqual(overlap([{filename:'a'}], [{filename:'b'}]), []);
checkBoundaries();

assert.equal(cssProblems('.a { color: #fff; font-size: 0.78rem; font-weight: 700; margin: 0 !important }').length, 4);
assert.equal(cssProblems('.a { background: linear-gradient(rgb(0 0 0 / 0.1), transparent) }').length, 1);
assert.deepEqual(cssProblems('@media (max-width: 640px) { .a:hover { color: var(--pal-text); font-size: var(--text-sm); font-weight: 600 } } /* #fff */'), []);
assert.equal(codeProblems('<p className="text-[0.78rem] font-bold bg-slate-900/40" style={{ color: \'#fff\' }} />').length, 4);
assert.equal(codeProblems('<AnimatePresence mode="wait">').length, 1);
assert.deepEqual(codeProblems('<a href="#notes" className="text-muted rounded-lg font-medium flex-1" data-id="#1" />'), []);
assert.equal(classClashes([['features/a/a.css', '.row { top: 0 }'], ['features/b/b.css', '.b, .row:hover { top: 0 }']]).length, 1);
assert.equal(classClashes([['features/a/a.css', '.btn { top: 0 }'], ['styles/controls.css', '.btn { top: 0 }']]).length, 1);
assert.deepEqual(classClashes([['features/a/a.css', '.a .btn { top: 0 }'], ['styles/controls.css', '.btn, .a li { top: 0 }']]), []);
assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
const [tokens, controls] = ['tokens', 'controls'].map(name => readFileSync(`src/styles/${name}.css`, 'utf8'));
assert.deepEqual(faintWords(tokens, controls), []);
for (const name of ['pal-text-muted', 'pal-accent', 'late', 'ai', 'area-2', 'dot-yellow']) {
  const paler = tokens.replace(new RegExp(`--${name}: #\\w+;`), `--${name}: #a9a79f;`);
  assert.notEqual(paler, tokens);
  assert(faintWords(paler, controls).some(problem => problem.includes(name + ' on')), `${name} that is too light is found`);
}
const menu = tokens.indexOf('.ws-sidebar {');
assert(menu > 0 && faintWords(tokens.slice(0, menu) + tokens.slice(menu).replace('#b7d2dd', '#2d5668'), controls).length, 'faint words in the left menu are found');
const [quieter, louder] = [2, 40].map(part => tokens.replace('var(--pal-text) 6%, var(--above)', `var(--pal-text) ${part}%, var(--above)`));
assert(quieter !== tokens && faintWords(quieter, controls).every(problem => problem.includes('tint on above in a window')), 'only the buttons in a window are too quiet');
assert.equal(faintWords(quieter, controls).length, 6);
assert(faintWords(louder, controls).some(problem => problem.startsWith('velvet dark: pal-text-muted')), 'faint words in a window are found');
const redder = controls.replace('var(--pal-danger) 8%', 'var(--pal-danger) 14%');
assert(redder !== controls && faintWords(tokens, redder).some(problem => problem.startsWith('classic light: pal-danger')), 'faint words under the mouse are found');
assert.equal(unknownNames([['a.css', '.a { --here: 1px; top: var(--here); left: var(--gone); right: var(--gone, 0); width: var(--set) }']], ["style={{ '--set': 1 }}"]).length, 1);
checkStyle();
const [aWindow, listed] = [['src/a.tsx', '<Dialog title="A">'], [{ file: 'src/a.tsx' }]];
assert.deepEqual(missingWindows([aWindow], []), ['src/a.tsx']);
assert.deepEqual(missingWindows([aWindow, ['src/b.tsx', 'const a: DialogProps; at.closest(\'[role="dialog"]\')']], listed), []);
for (const code of ['<dialog ref={whole}>', '<div\n role="dialog">', '<m.div role="alertdialog">', '<StepWindow\n label="B">']) {
  assert.deepEqual(missingWindows([['src/a.tsx', aWindow[1] + code]], listed), ['src/a.tsx'], `A second window is found: ${code}`);
}
for (const code of ['<div aria-modal="true">', '<dialog ref={whole}>', 'whole.showModal()']) {
  assert.deepEqual(looseWindows([['src/a.tsx', code]]), ['src/a.tsx'], `A window that leaves the page behind on is found: ${code}`);
}
assert.deepEqual(looseWindows([['src/a.tsx', 'useFocusTrap(whole, true, onClose); <div aria-modal="true">'],
  ['src/b.tsx', 'useShowModal(whole); <dialog ref={whole}>'], ['src/c.ts', 'querySelector(\'[aria-modal="true"], dialog[open]\')']]), []);
const windows = appFiles();
assert.deepEqual(looseWindows(windows), [], 'Open a window with useFocusTrap, useShowModal or openModal, so that nobody reaches the page behind it');
assert(windows.length > 100 && missingWindows(windows, []).length > 5, 'The windows of the app are found');
assert.deepEqual(missingWindows(windows), [], 'Write a new window down in windowList.mjs, so that the browser tests its keyboard');
assert.deepEqual(WINDOWS.filter(({ file }) => !missingWindows(windows, []).includes(file)), [], 'Every window in the list is still in the app');
assert.deepEqual(tooMany([{ file: 'a' }, { file: 'b' }, { file: 'b' }], { a: 1, b: 1 }).map(({ file }) => file), ['b', 'b']);
await checkStrict();
if (process.env.PR_NUMBER) report();
