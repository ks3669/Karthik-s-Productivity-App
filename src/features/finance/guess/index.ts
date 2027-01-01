import { onAccountLeft } from '../../../core/storage/scope';
import { askAgain } from '../../../core/utils/askAgain';
import type { Guess } from '../../../domain/finance/types';
import { bankLine } from './bankLines';
import { getFiles } from './files';
import type { LineToGuess } from './guesser';
import type { FromWorker, ToWorker } from './guessWorker';
import workerUrl from './guessWorker?worker&url';
import { immigrationLine } from './offices';
import shipped from './shipped.json';

export type { LineToGuess };
export { GUESSER_BYTES } from './files';

/** What the page can say about the models. */
export type GuesserState =
  /** Nothing is loaded, and nothing is wrong: they come with the next import. */
  | { is: 'resting' }
  /** `share` is how much of the files is here, from 0 to 1. */
  | { is: 'loading'; share: number }
  | { is: 'ready' }
  /** The files or the worker did not come. The lines have only what the bank's own words say. The next call tries again. */
  | { is: 'failed'; offline: boolean };

let state: GuesserState = { is: 'resting' };
const listeners = new Set<() => void>();

function setState(next: GuesserState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

export const guesserState = (): GuesserState => state;

/** Tells when `guesserState` changed. Gives back how to stop it, as `useSyncExternalStore` wants it. */
export function onGuesserState(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

interface Waiting {
  onSome: (done: number) => void;
  /** With nothing when there will be no answer. */
  end: (guesses: Guess[] | null) => void;
}

/** After this long without work the memory is given back. The files stay on the device. */
const REST_AFTER = 2 * 60 * 1000;

let worker: Worker | null = null;
let starting: Promise<Worker> | null = null;
/** Counts how often everything was let go of, so that what comes later knows it is too late. */
let round = 0;
let lastId = 0;
let resting: ReturnType<typeof setTimeout> | undefined;
const waiting = new Map<number, Waiting>();

function letGo(next: GuesserState): void {
  round += 1;
  clearTimeout(resting);
  worker?.terminate();
  worker = null;
  starting = null;
  const left = [...waiting.values()];
  waiting.clear();
  left.forEach(({ end }) => end(null));
  setState(next);
}

const failed = (): GuesserState => ({ is: 'failed', offline: !navigator.onLine });

function hear(message: FromWorker): void {
  if (message.is === 'ready') setState({ is: 'ready' });
  if (message.is === 'broken') letGo(failed());
  if (message.is === 'some') waiting.get(message.id)?.onSome(message.done);
  if (message.is === 'done') {
    const one = waiting.get(message.id);
    waiting.delete(message.id);
    if (!waiting.size) resting = setTimeout(() => letGo({ is: 'resting' }), REST_AFTER);
    one?.end(message.guesses);
  }
}

/** The file of the worker can get lost on weak wifi too, so it counts only once it said something. */
function openWorker(): Promise<Worker> {
  return new Promise((resolve, reject) => {
    const next = new Worker(workerUrl, { type: 'module' });
    next.onmessage = () => resolve(next);
    next.onerror = () => {
      next.terminate();
      reject(new Error('The worker did not come'));
    };
  });
}

async function start(mine: number): Promise<Worker> {
  setState({ is: 'loading', share: 0 });
  const files = await getFiles((share) => { if (mine === round) setState({ is: 'loading', share }); });
  const next = await askAgain(openWorker);
  if (mine !== round) {
    next.terminate();
    throw new Error('Nobody waits for it any more');
  }
  next.onmessage = ({ data }: MessageEvent<FromWorker>) => hear(data);
  next.onerror = () => letGo(failed());
  worker = next;
  tell(next, { files, bar: shipped.bar }, Object.values(files));
  return next;
}

const tell = (to: Worker, message: ToWorker, give: Transferable[] = []) => to.postMessage(message, give);

/** Asks the models. Gives nothing when they cannot be had. */
async function askModels(lines: LineToGuess[], onSome: (done: number) => void): Promise<Guess[] | null> {
  clearTimeout(resting);
  const mine = round;
  try {
    starting ??= start(mine);
    const to = await starting;
    if (mine !== round) return null;
    clearTimeout(resting);
    return await new Promise((end) => {
      lastId += 1;
      waiting.set(lastId, { onSome, end });
      tell(to, { id: lastId, lines });
    });
  } catch {
    if (mine === round) letGo(failed());
    return null;
  }
}

/**
 * Says for each line which company it is and what kind of spending, as far as the list, the rules and the models can
 * tell. Everything runs on this device: the files come from our own site once, and no line ever leaves.
 * A part that is not sure stays empty. `onSome` is called now and then with how many lines are done.
 *
 * It never fails. When the models cannot be had, only the lines that words decide have an answer, and `guesserState` says why.
 */
export async function guessLines(lines: readonly LineToGuess[], onSome?: (done: number) => void): Promise<Guess[]> {
  const guesses: Guess[] = lines.map(() => ({}));
  const open: number[] = [];
  lines.forEach(({ description, amount }, i) => {
    const own = bankLine(description, amount) ?? immigrationLine(description, amount);
    if (own) guesses[i] = own;
    else open.push(i);
  });
  const certain = lines.length - open.length;
  if (open.length) {
    onSome?.(certain);
    // Only the words and the amount go to the worker, whatever else a line has with it.
    const asked = open.map((i) => ({ description: lines[i]!.description, amount: lines[i]!.amount }));
    const answers = await askModels(asked, (done) => onSome?.(certain + done));
    answers?.forEach((answer, i) => { guesses[open[i]!] = answer; });
  }
  onSome?.(lines.length);
  return guesses;
}

/** Lets go of the models and their memory, for when the person leaves Finance or another account comes. */
export function forgetGuesser(): void {
  letGo({ is: 'resting' });
}

onAccountLeft(forgetGuesser);
