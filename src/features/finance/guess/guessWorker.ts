import { makeGuesser, type Guesser, type GuesserFiles, type LineToGuess } from './guesser';
import type { Guess } from '../../../domain/finance/types';

/**
 * The models work in here, so the page can be used while they do. This file can reach no network at all: the page
 * brings it the files, and the lines never go anywhere but back to the page.
 */
export type ToWorker = { files: GuesserFiles; bar: number } | { id: number; lines: LineToGuess[] };
export type FromWorker =
  | { is: 'here' }
  | { is: 'ready' }
  | { is: 'some'; id: number; done: number }
  | { is: 'done'; id: number; guesses: Guess[] }
  | { is: 'broken' };

/** How often the page hears how far it is, in milliseconds. */
const TELL_EVERY = 100;

const say = (message: FromWorker) => self.postMessage(message);
let guesser: Guesser | null = null;

function guess(id: number, lines: LineToGuess[]): void {
  let told = performance.now();
  const guesses = guesser!(lines, (done) => {
    if (performance.now() - told < TELL_EVERY) return;
    told = performance.now();
    say({ is: 'some', id, done });
  });
  say({ is: 'done', id, guesses });
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  try {
    if ('files' in data) {
      guesser = makeGuesser(data.files, data.bar);
      say({ is: 'ready' });
    } else {
      guess(data.id, data.lines);
    }
  } catch {
    // Without a word about the line: an error could end up in a log.
    say({ is: 'broken' });
  }
};
say({ is: 'here' });
