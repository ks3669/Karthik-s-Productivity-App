import parser from '@typescript-eslint/parser';
import hooks from 'eslint-plugin-react-hooks';

export default [
  { ignores: ['**/*.test.*', '**/*.d.ts', 'dist/**'] },
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    languageOptions: { parser },
    plugins: { 'react-hooks': hooks },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      complexity: ['error', 20],
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'array-callback-return': 'error',
      'no-async-promise-executor': 'error',
      'no-constant-binary-expression': 'error',
      'no-dupe-else-if': 'error',
      'no-empty': 'error',
      'no-fallthrough': 'error',
      'no-promise-executor-return': 'error',
      'no-self-assign': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error',
      'no-unsafe-optional-chaining': 'error'
    }
  },
  // The Focus Timer was being redesigned when these rules came. What it had then may stay until its
  // next change, but it must not grow. Take a line out once its file is clean.
  { files: ['src/features/pomodoro/PomodoroContext.tsx'], rules: { complexity: ['error', 23] } },
  { files: ['src/features/pomodoro/components/FocusCard.tsx'], rules: { complexity: ['error', 31] } },
  { files: ['src/features/pomodoro/PomodoroPage.tsx'], rules: { 'react-hooks/exhaustive-deps': 'off' } }
];
