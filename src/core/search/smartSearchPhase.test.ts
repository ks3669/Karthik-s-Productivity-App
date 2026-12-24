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
  // The same for everyone who said no to our server, and where it does not apply.
  expect(smartSearchPhase(mode, model, progress, 'off')).toEqual(expected);
});

it.each([
  ['asks before our server reads anything', 'ask', 'disabled', idle, { kind: 'ask' }],
  ['asks people who use the model on their device too', 'ask', 'hybrid', idle, { kind: 'ask' }],
  ['reading on our server', 'on', 'disabled', { status: 'reading', done: 1, total: 4 }, { kind: 'reading', done: 1, total: 4 }],
  ['ready on our server', 'on', 'disabled', { ...idle, status: 'ready' }, { kind: 'ready' }],
  ['our server takes its time', 'on', 'disabled', { ...idle, status: 'looking' }, { kind: 'looking' }],
  ['a problem on our server', 'on', 'disabled', { ...idle, status: 'failed' }, { kind: 'error' }],
  ['does not offer the download before the answer is known', 'checking', 'disabled', idle, { kind: 'checking' }],
  ['our server is out of reach', 'failed', 'disabled', idle, { kind: 'error' }],
  ['our server rests', 'resting', 'not-cached', idle, { kind: 'resting' }],
  ['our server rests, but this device can help', 'resting', 'hybrid', idle, { kind: 'ready' }],
  ['our server is out of reach, but this device can help', 'failed', 'hybrid', idle, { kind: 'ready' }]
] as const)('%s', (_name, server, mode, progress, expected) => {
  expect(smartSearchPhase(mode, off, progress, server)).toEqual(expected);
});
