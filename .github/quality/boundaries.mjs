import path from 'node:path';
import ts from 'typescript';
import { readFileSync } from 'node:fs';

// Preserve the existing integrations, without opening up their entire folders.
const contracts = new Set([
  'features/home/TodayPage.tsx -> features/gmail/useEmailReview',
  'features/reminders/RemindersPage.tsx -> features/gmail/useEmailReview',
  'features/reminders/RemindersPage.tsx -> features/smartSchedule/index',
  'features/settings/AccountSettingsPage.tsx -> features/pomodoro/provider'
]);

export function allowed(from, to) {
  const [layer, feature] = from.split('/');
  const [target, other] = to.split('/');
  if (layer === 'domain') return target === 'domain';
  if (layer === 'core') return ['core', 'domain', 'styles'].includes(target);
  if (layer !== 'features') return true;
  if (target === 'features' && feature === other) return true;
  return ['core', 'domain', 'styles'].includes(target) || contracts.has(from + ' -> ' + to);
}

export function imports(text) {
  const source = ts.createSourceFile('input.tsx', text, ts.ScriptTarget.Latest);
  const result = [];
  function visit(node) {
    const spec = ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
      ? node.moduleSpecifier
      : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
        ? node.arguments[0] : null;
    if (spec && ts.isStringLiteralLike(spec)) result.push(spec.text);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return result;
}

export function checkBoundaries() {
  const root = path.resolve('src');
  const files = ts.sys.readDirectory(root, ['.ts', '.tsx', '.js', '.jsx', '.mjs']);
  const errors = [];
  for (const file of files) {
    const from = path.relative(root, file).split(path.sep).join('/');
    if (/\.(test|spec)\.[^.]+$/.test(from)) continue;
    for (const spec of imports(readFileSync(file, 'utf8'))) {
      if (!spec.startsWith('.') && !spec.startsWith('/src/')) continue;
      const resolved = spec.startsWith('/src/') ? path.resolve('.' + spec) : path.resolve(path.dirname(file), spec);
      const to = path.relative(root, resolved).split(path.sep).join('/').replace(/\.[jt]sx?$/, '');
      if (!allowed(from, to)) errors.push(from + ' -> ' + to);
    }
  }
  if (errors.length) throw new Error('Unapproved module dependencies:\n' + errors.join('\n'));
  console.log('Module boundaries passed');
}
