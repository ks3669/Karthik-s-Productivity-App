import assert from 'node:assert/strict';
import { ESLint } from 'eslint';
import ts from 'typescript';

/** What the Focus Timer had when the stricter types came. It may stay until its next change, but not grow. */
const LEFT = {
  'src/features/pomodoro/components/HoldToStart.tsx': 5,
  'src/features/pomodoro/tasks.ts': 4,
  'src/features/pomodoro/components/FocusCard.tsx': 2,
  'src/features/pomodoro/utils/ambient.ts': 2,
  'src/features/pomodoro/PomodoroContext.tsx': 1,
  'src/features/pomodoro/focusTask.ts': 1
};

/** The files with more problems than they may have. */
export function tooMany(problems, left = LEFT) {
  const count = {};
  for (const { file } of problems) count[file] = (count[file] ?? 0) + 1;
  return problems.filter(({ file }) => count[file] > (left[file] ?? 0));
}

/** Everything `tsconfig.quality.json` finds: also a place in a list that may be empty. */
function typeProblems() {
  const { config, error } = ts.readConfigFile('tsconfig.quality.json', ts.sys.readFile);
  assert(!error, 'tsconfig.quality.json cannot be read');
  const { fileNames, options } = ts.parseJsonConfigFileContent(config, ts.sys, process.cwd());
  assert(fileNames.length > 100, 'The stricter types look at the whole app');
  return ts.getPreEmitDiagnostics(ts.createProgram(fileNames, options)).map(({ file, start, messageText }) => ({
    file: file ? file.fileName.replace(`${process.cwd()}/`, '') : 'tsconfig.quality.json',
    line: file ? file.getLineAndCharacterOfPosition(start).line + 1 : 0,
    words: ts.flattenDiagnosticMessageText(messageText, ' ')
  }));
}

/** Functions that do too much, effects that keep old values, and lists that may be empty. */
export async function checkStrict() {
  const eslint = new ESLint();
  const branches = Array.from({ length: 21 }, (_, i) => `if (a === ${i}) return ${i};`).join('\n');
  const [sample] = await eslint.lintText(`export function f(a) { ${branches} }`, { filePath: 'src/sample.ts' });
  assert.deepEqual(sample?.messages.map(({ ruleId }) => ruleId), ['complexity'], 'A function that does too much is found');

  const results = await eslint.lintFiles(['src', 'api', 'local-notifier']);
  assert(results.length > 100, 'ESLint looks at the whole app');
  const lint = results.flatMap(({ filePath, messages }) => messages.map(({ line, message }) =>
    ({ file: filePath.replace(`${process.cwd()}/`, ''), line, words: message })));
  const problems = [...lint, ...tooMany(typeProblems())];
  assert.equal(problems.length, 0, `\n${problems.map(({ file, line, words }) => `${file}:${line} ${words}`).join('\n')}`);
  console.log('Simple functions, honest effects and stricter types passed');
}
