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

// Whoever sees them believes that a model did it, so a rule, a list of words or counting has no stars.
it('keeps the pink stars for what one of our models decided', () => {
  const users = ts.sys.readDirectory('src', ['.tsx'])
    .filter((path) => !/\.test\.tsx$/.test(path) && imports(path, readFileSync(path, 'utf8')).some((from) => from.endsWith('/ui/Ai')));
  expect(users.sort()).toEqual([
    // Search by meaning: our model on our server, or the small one on the device.
    'src/app/CommandPalette.tsx',
    'src/features/home/components/FoundPanel.tsx',
    'src/features/home/components/UniversalSearchBar.tsx',
    // The categories it gave to older reminders.
    'src/features/reminders/RemindersPage.tsx',
    // Only the group that was found by meaning.
    'src/features/reminders/components/Together.tsx',
    // The category while typing, also the one learned from corrections.
    'src/features/smartSchedule/SmartScheduleChip.tsx',
    // Something similar is already there.
    'src/features/smartSchedule/memory/DejaVuStrip.tsx'
  ]);
});

it('enforces the architecture across browser source files', () => {
  const violations = [];
  const files = ts.sys.readDirectory('src', ['.ts', '.tsx']);
  expect(files).toContain('src/App.tsx');
  for (const path of files) {
    if (/\.(test|spec|d)\.tsx?$/.test(path)) continue;
    const file = path.slice('src/'.length);
    for (const dependency of imports(file, readFileSync(path, 'utf8'))) {
      if (!allowed(file, dependency)) violations.push(file + ' -> ' + dependency);
    }
  }
  expect(violations).toEqual([]);
});
