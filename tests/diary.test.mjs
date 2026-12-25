import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { DIARY_ACTIONS } from '../src/domain/diary/actions';

/*
 * The action diary writes down what people do. All of it is in folders with the name `diary`, and the rest
 * of the app only calls it. It never changes anything, so the app is the same with it and without it.
 */

const STORES = ['localStorage', 'sessionStorage', 'indexedDB'];

/** What a file brings in, as [from, name], what it calls, where it stores something, and its strings. */
function read(file, text = readFileSync(file, 'utf8')) {
  const found = { imports: [], calls: [], stores: [], strings: [] };
  const resolve = (from) => (from.startsWith('.') ? posix.join(posix.dirname(file), from) : from).replace(/^src\//, '');
  function visit(node) {
    if (ts.isImportDeclaration(node)) {
      const from = resolve(node.moduleSpecifier.text);
      const { name, namedBindings: names, isTypeOnly } = node.importClause ?? {};
      if (isTypeOnly) return;
      if (name) found.imports.push([from, 'default']);
      if (names && ts.isNamespaceImport(names)) found.imports.push([from, '*']);
      else names?.elements.forEach((one) => {
        if (!one.isTypeOnly) found.imports.push([from, (one.propertyName ?? one.name).text]);
      });
      return;
    }
    if (ts.isCallExpression(node)) {
      const { expression: called, arguments: [first] } = node;
      if (called.kind === ts.SyntaxKind.ImportKeyword) return found.imports.push([resolve(first.text), '*']);
      found.calls.push(ts.isPropertyAccessExpression(called) ? called.name.text : called.text);
    }
    if (ts.isIdentifier(node) && STORES.includes(node.text)) found.stores.push(node.text);
    if (ts.isStringLiteralLike(node)) found.strings.push(node.text);
    ts.forEachChild(node, visit);
  }
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest));
  return found;
}

const inDiary = (path) => /(^|\/)diary\//.test(path);
const files = ts.sys.readDirectory('src', ['.ts', '.tsx'])
  .filter((path) => !/\.(test|d)\.tsx?$|\/testPage\.tsx?$/.test(path))
  .map((file) => ({ file, ...read(file) }));
const diary = files.filter(({ file }) => inDiary(file));
const others = files.filter(({ file }) => !inDiary(file));
/** Which of these files do something that they may not. */
const breaches = (list, look) => list.flatMap((one) => look(one).map((what) => `${one.file}: ${what}`));
const names = (imports) => imports.map(([from, name]) => `${name} from ${from}`);

it('finds what a file brings in, calls, stores and says', () => {
  expect(read('src/a/b.ts', `
    import c, { type D, e as f } from '../diary/e'; import type { G } from './g';
    const load = () => import('./h'); f('task.done'); window.localStorage.setItem('i', c.run());
  `)).toEqual({
    imports: [['diary/e', 'default'], ['diary/e', 'e'], ['a/h', '*']],
    calls: ['f', 'setItem', 'run'], stores: ['localStorage'], strings: ['task.done', 'i']
  });
  expect([diary.length > 25, others.length > 200]).toEqual([true, true]);
});

it('knows only in its own folders what a line looks like', () => {
  // The rest of the app calls a function that says what a press means, and never writes a line itself.
  const isInside = ([from, name]) => from.startsWith('domain/diary/') ||
    (from === 'core/diary/record' && !['settleDiary', 'withoutLines'].includes(name));
  expect(breaches(others, ({ imports }) => names(imports.filter(isInside)))).toEqual([]);
  expect(breaches(others, ({ strings }) => strings.filter((text) => Object.hasOwn(DIARY_ACTIONS, text)))).toEqual([]);
});

it('never changes what people have', () => {
  // Notes, reminders and settings are saved and handed over with these.
  const isChange = ([from, name]) => !inDiary(from) &&
    (from.startsWith('core/bridge/') || name === 'localStore' || /^(change|clear|delete|mark|put|remove|save|set)[A-Z]/.test(name));
  expect(breaches(diary, ({ imports }) => names(imports.filter(isChange)))).toEqual([]);
  expect(breaches(diary, ({ calls }) => calls.filter((name) => name === 'dispatchEvent'))).toEqual([]);
});

it('has one file for what it keeps in the browser, and one for what it sends', () => {
  expect(breaches(diary, ({ stores }) => [...new Set(stores)])).toEqual(['src/core/diary/device.ts: localStorage']);
  expect(breaches(diary, ({ calls }) => calls.filter((name) => /^(fetch|sendBeacon)$/.test(name)))).toEqual(['src/core/diary/server.ts: fetch']);
});
