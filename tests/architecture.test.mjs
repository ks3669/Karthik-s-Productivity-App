import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

// Parse TypeScript so comments and user-facing strings cannot create phantom imports.
function imports(file, source) {
  const paths = [];
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) paths.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      if (ts.isStringLiteralLike(node.arguments[0])) paths.push(node.arguments[0].text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      paths.push(node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest));
  return paths;
}

// Only expose the hooks needed outside their owning feature.
const sharedFeatures = new Set([
  'features/gmail/useEmailReview',
  'features/pomodoro/provider',
  'features/smartSchedule/index'
]);

function allowed(file, specifier) {
  const [layer, owner] = file.split('/');
  if (!specifier.startsWith('.')) return layer !== 'domain';
  const target = posix.join(posix.dirname(file), specifier).replace(/\.tsx?$/, '');
  const [dependency, feature] = target.split('/');
  if (dependency === 'domain') return true;
  if (layer === 'domain') return false;
  if (dependency === 'core') return true;
  if (layer === 'core') return false;
  if (layer === 'features') {
    return dependency === 'features' && (owner === feature || sharedFeatures.has(target));
  }
  return !target.startsWith('../');
}

it('checks static imports, re-exports, lazy imports and type references', () => {
  expect(imports('example.tsx', `
    import type { A } from './a';
    export { b } from './b';
    const load = () => import('./c');
    type D = import('./d').D;
    // import './ignored'
  `)).toEqual(['./a', './b', './c', './d']);
});

it('keeps feature internals and app wiring out of lower layers', () => {
  expect(allowed('core/search/index.ts', '../../features/notes/types')).toBe(false);
  expect(allowed('domain/notes/types.ts', 'react')).toBe(false);
  expect(allowed('domain/notes/types.ts', '../../core/storage/keys')).toBe(false);
  expect(allowed('features/home/page.tsx', '../../app/prefetch')).toBe(false);
  expect(allowed('features/home/page.tsx', '../gmail/utils/gmailParser')).toBe(false);
  expect(allowed('features/home/page.tsx', '../gmail/useEmailReview')).toBe(true);
  expect(allowed('features/home/page.tsx', './components/Card')).toBe(true);
  expect(allowed('app/prefetch.ts', '../features/notes')).toBe(true);
});

const sources = ts.sys.readDirectory('src', ['.ts', '.tsx']).filter(path => !/\.(test|spec|d)\.tsx?$/.test(path));

// They stand for what the app offers by itself. Whatever somebody asked for with a press has none, and neither has counting.
it('keeps the pink stars for what the app offers by itself', () => {
  const users = sources.filter((path) => imports(path, readFileSync(path, 'utf8')).some((from) => from.endsWith('/ui/Ai')));
  expect(users.sort()).toEqual([
    // Search by meaning: our model on our server, or the small one on the device.
    'src/app/CommandPalette.tsx',
    // Finance: the company or category that our model read in the words of the bank.
    'src/features/finance/LineDetails.tsx',
    'src/features/finance/LineRow.tsx',
    'src/features/home/components/FoundPanel.tsx',
    'src/features/home/components/SmartHint.tsx',
    // Reminders that a note offers. Rules read them in the person's own words, and Smart add wears the stars all the same.
    'src/features/notes/components/SmartAdd.tsx',
    // The categories it gave to older reminders.
    'src/features/reminders/RemindersPage.tsx',
    // Only the group that was found by meaning.
    'src/features/reminders/components/Together.tsx',
    // The category while typing, also the one learned from corrections, and what the words are like.
    'src/features/smartSchedule/SuggestionLine.tsx'
  ]);
});

it('enforces the architecture across browser source files', () => {
  const violations = [];
  expect(sources).toContain('src/App.tsx');
  for (const path of sources) {
    const file = path.slice('src/'.length);
    for (const dependency of imports(file, readFileSync(path, 'utf8'))) {
      if (!allowed(file, dependency)) violations.push(file + ' -> ' + dependency);
    }
  }
  expect(violations).toEqual([]);
});

// `set` writes this tab's whole copy over what another open tab saved. `change` saves the difference.
it('saves notes, reminders and their Recycle Bins only with localStore.change', () => {
  const wholeLists = source => [...source.matchAll(/localStore\s*\.set(?:<[^(]*>)?\(\s*([\w.]+)/g)]
    .map(([, key]) => key)
    .filter(key => /NOTE|REMINDER|TRASH|activeKey|BIN_OF/i.test(key) && !key.endsWith('NOTES_SEED_VERSION'));
  expect(wholeLists(`
    void localStore.set(STORAGE_KEYS.NOTES, next); localStore.set<ReminderItem[]>(REMINDER_STORAGE_KEY, next);
    localStore.set(trashKey, bin); localStore.set(STORAGE_KEYS.AVATAR, picture);
  `)).toEqual(['STORAGE_KEYS.NOTES', 'REMINDER_STORAGE_KEY', 'trashKey']);
  expect(sources.flatMap(path => wholeLists(readFileSync(path, 'utf8')).map(key => path + ' -> ' + key))).toEqual([]);
});

/** What comes along with a file at once: neither types nor what is loaded later. */
function comesAlong(file, source) {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest).statements.flatMap(node => {
    if (!node.moduleSpecifier) return [];
    const names = node.importClause?.namedBindings?.elements ?? node.exportClause?.elements;
    const isType = node.isTypeOnly || node.importClause?.isTypeOnly
      || (!node.importClause?.name && names?.length && names.every(name => name.isTypeOnly));
    return isType ? [] : [node.moduleSpecifier.text];
  });
}

// It is the largest part of the app. On weak wifi the list of notes, and everything else, would wait for it.
it('keeps the editor of the notes out of everything that is there before it', () => {
  expect(comesAlong('example.ts', `
    import type { A } from './a'; import { type B } from './b'; export type { C } from './c'; import './d.css';
    import E, { type F } from './e'; export { g } from './g'; const later = () => import('./h');
  `)).toEqual(['./d.css', './e', './g']);
  const find = path => ['.ts', '.tsx', '/index.ts', '/index.tsx'].map(end => path + end).find(one => sources.includes(one));
  const seen = new Map([['src/App.tsx', null], ['src/features/notes/index.ts', null]]);
  const early = [];
  for (const file of seen.keys()) {
    for (const from of comesAlong(file, readFileSync(file, 'utf8'))) {
      if (from.startsWith('@tiptap')) early.push(`${seen.get(file)} -> ${file} -> ${from}`);
      const next = from.startsWith('.') && find(posix.join(posix.dirname(file), from));
      if (next && !seen.has(next)) seen.set(next, file);
    }
  }
  expect(seen.has('src/features/notes/components/EarlyText.tsx')).toBe(true);
  expect(early).toEqual([]);
});
