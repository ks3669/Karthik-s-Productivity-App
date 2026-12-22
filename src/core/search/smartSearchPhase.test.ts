import { expect, it } from 'vitest';
import { smartSearchPhase, type SemanticProgress } from './smartSearchPhase';

const idle: SemanticProgress = { status: 'idle', done: 0, total: 0 };
const off = { status: 'disabled' } as const;
const failed = { status: 'error', message: 'x' } as const;
const loading = (progress: number) => ({ status: 'downloading', progress }) as const;

it.each([
  ['off until turned on', 'disabled', off, idle, { kind: 'off' }],
  ['unknown while checking', 'checking', off, idle, { kind: 'checking' }],
  ['on, but files are missing', 'not-cached', off, idle, { kind: 'unfinished' }],
  ['downloading', 'disabled', loading(43), idle, { kind: 'downloading', percent: 43 }],
  ['downloaded, opening', 'disabled', loading(100), idle, { kind: 'starting' }],
  ['download failed', 'disabled', failed, idle, { kind: 'error' }],
  ['reading', 'hybrid', off, { status: 'reading', done: 12, total: 40 }, { kind: 'reading', done: 12, total: 40 }],
  ['opening from the cache is not a download', 'hybrid', loading(100), { ...idle, status: 'ready' }, { kind: 'ready' }],
  ['stopped early', 'hybrid', failed, { status: 'failed', done: 3, total: 40 }, { kind: 'error' }],
  ['retrying', 'hybrid', loading(0), { status: 'failed', done: 3, total: 40 }, { kind: 'starting' }],
  ['ready', 'hybrid', { status: 'ready' }, idle, { kind: 'ready' }]
] as const)('%s', (_name, mode, model, progress, expected) => {
  expect(smartSearchPhase(mode, model, progress)).toEqual(expected);
});
