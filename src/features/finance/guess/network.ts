import { tensor, type Tensor } from './weights';

/**
 * The two small networks, written out by hand. Both begin the same way:
 *  1. windows of 2, 3, 4, 5 and 7 letters slide along the text, and each of their channels says how much it sees of
 *     what it looks for,
 *  2. a second look goes over three neighbours of what the windows found,
 *  3. of every channel only the strongest place in the text counts.
 *
 * Two things make it fast without changing an answer. The first look is only additions, because what each letter adds
 * at each place of a window is worked out once. And most channels see nothing at most places, so the second look
 * leaves these out.
 */

const WINDOWS = [2, 3, 4, 5, 7];

type Weights = Map<string, Tensor>;

/** What stands at one place of a window: a letter, or how far this place is from the start or the end. */
interface Slot {
  /** Where its channels begin among all channels. */
  channel: number;
  /** How far it lies from the middle of the window. */
  shift: number;
  /** For each kind of input a table: one row of `width` numbers for each value it can have. */
  tables: Float32Array[];
}

interface Look {
  width: number;
  /** Channels of all windows together. */
  channels: number;
  slots: Slot[];
  start: Float32Array;
  /** The second look, turned so that one channel of the first gives a row: [neighbour][channel][width]. */
  deep: Float32Array;
  deepStart: Float32Array;
}

/** Works out what each value of one input adds at one place of a window. */
function tableOf(conv: Tensor, step: number, input: Tensor, from: number): Float32Array {
  const [width = 0, parts = 0, window = 0] = conv.shape;
  const [rows = 0, size = 0] = input.shape;
  const table = new Float32Array(rows * width);
  for (let row = 0; row < rows; row += 1) {
    for (let c = 0; c < width; c += 1) {
      let sum = 0;
      for (let i = 0; i < size; i += 1) {
        sum += conv.values[(c * parts + from + i) * window + step]! * input.values[row * size + i]!;
      }
      table[row * width + c] = sum;
    }
  }
  return table;
}

function readLook(weights: Weights, inputs: Tensor[]): Look {
  const deep = tensor(weights, 'deep.weight');
  const [width = 0, channels = 0, near = 0] = deep.shape;
  const slots: Slot[] = [];
  const start = new Float32Array(channels);
  WINDOWS.forEach((window, i) => {
    const conv = tensor(weights, `convs.${i}.weight`);
    start.set(tensor(weights, `convs.${i}.bias`).values, i * width);
    for (let step = 0; step < window; step += 1) {
      let from = 0;
      const tables = inputs.map((input) => {
        const table = tableOf(conv, step, input, from);
        from += input.shape[1] ?? 0;
        return table;
      });
      slots.push({ channel: i * width, shift: step - Math.floor(window / 2), tables });
    }
  });
  const turned = new Float32Array(deep.values.length);
  for (let out = 0; out < width; out += 1) {
    for (let c = 0; c < channels; c += 1) {
      for (let n = 0; n < near; n += 1) {
        turned[(n * channels + c) * width + out] = deep.values[(out * channels + c) * near + n]!;
      }
    }
  }
  return { width, channels, slots, start, deep: turned, deepStart: tensor(weights, 'deep.bias').values };
}

function onlyAboveZero(values: Float32Array): void {
  for (let i = 0; i < values.length; i += 1) if (values[i]! < 0) values[i] = 0;
}

/**
 * The first look at the places 0 to `count` - 1. `inputs` has for each kind of input its value at every place that
 * exists. A window that reaches over the edge finds nothing there.
 */
function firstLook(look: Look, inputs: Uint8Array[], count: number): Float32Array {
  const { width, channels } = look;
  const out = new Float32Array(count * channels);
  for (let place = 0; place < count; place += 1) {
    const row = out.subarray(place * channels, (place + 1) * channels);
    row.set(look.start);
    for (const { channel, shift, tables } of look.slots) {
      for (let t = 0; t < tables.length; t += 1) {
        const value = inputs[t]![place + shift];
        if (value === undefined) break;
        const table = tables[t]!;
        const from = value * width;
        for (let c = 0; c < width; c += 1) row[channel + c]! += table[from + c]!;
      }
    }
  }
  onlyAboveZero(out);
  return out;
}

/** Which rows of the second look one place needs, and how strong each is. Used again for every place. */
interface Seen {
  rows: Int32Array;
  strong: Float32Array;
}

/** The second look at one place. `first` has the rows of the first look; a row that is not there counts as nothing. */
function secondLook(look: Look, first: Float32Array, place: number, seen: Seen, out: Float32Array): void {
  const { width, channels, deep } = look;
  const { rows, strong } = seen;
  let count = 0;
  for (let near = 0; near < 3; near += 1) {
    const from = (place - 1 + near) * channels;
    if (from < 0 || from >= first.length) continue;
    for (let c = 0; c < channels; c += 1) {
      const value = first[from + c]!;
      if (value === 0) continue;
      rows[count] = (near * channels + c) * width;
      strong[count] = value;
      count += 1;
    }
  }
  out.set(look.deepStart);
  let i = 0;
  // Four rows at a time: the sums have to be fetched and put back only once for them.
  for (; i + 3 < count; i += 4) {
    const [a, b, c, d] = [rows[i]!, rows[i + 1]!, rows[i + 2]!, rows[i + 3]!];
    const [sa, sb, sc, sd] = [strong[i]!, strong[i + 1]!, strong[i + 2]!, strong[i + 3]!];
    for (let o = 0; o < width; o += 1) {
      out[o]! += deep[a + o]! * sa + deep[b + o]! * sb + deep[c + o]! * sc + deep[d + o]! * sd;
    }
  }
  for (; i < count; i += 1) {
    const [a, sa] = [rows[i]!, strong[i]!];
    for (let o = 0; o < width; o += 1) out[o]! += deep[a + o]! * sa;
  }
  onlyAboveZero(out);
}

const seenFor = (look: Look): Seen => ({ rows: new Int32Array(look.channels * 3), strong: new Float32Array(look.channels * 3) });

/** Keeps the stronger one of each channel. */
function keepStrongest(best: Float32Array, values: Float32Array): void {
  for (let i = 0; i < best.length; i += 1) if (values[i]! > best[i]!) best[i] = values[i]!;
}

/** Does the second look at one place, or knows it already. */
type LookAgain = (first: Float32Array, place: number, out: Float32Array) => Float32Array;

/** The strongest of every channel, over the places 0 to `count` - 1 of both looks. */
function strongest(look: Look, first: Float32Array, count: number, again: LookAgain): Float32Array {
  const { width, channels } = look;
  const best = new Float32Array(channels + width);
  const [bestFirst, bestSecond] = [best.subarray(0, channels), best.subarray(channels)];
  const second = new Float32Array(width);
  for (let place = 0; place < count; place += 1) {
    keepStrongest(bestFirst, first.subarray(place * channels, (place + 1) * channels));
    keepStrongest(bestSecond, again(first, place, second));
  }
  return best;
}

function layer(weight: Tensor, bias: Tensor, input: Float32Array): Float32Array {
  const [rows = 0, size = 0] = weight.shape;
  const out = new Float32Array(rows);
  for (let row = 0; row < rows; row += 1) {
    let sum = bias.values[row]!;
    for (let i = 0; i < size; i += 1) sum += weight.values[row * size + i]! * input[i]!;
    out[row] = sum;
  }
  return out;
}

/** How many places the lab gives a line. The rest of a longer line is not read. */
export const LINE_PLACES = 150;
/** A window of seven reaches three places to each side, and the second look one more. */
const REACH = 4;

/** How many places the reader remembers at most, 768 bytes each. */
const REMEMBERS = 10_000;

/**
 * What the second look sees at one place depends only on the nine letters around it, and the lines of a bank have many
 * of them in common: 'PURCHASE AUTHORIZED ON 00/00'. So it is worked out once for each nine letters.
 */
function rememberingLook(look: Look, seen: Seen, letters: Uint8Array, known: Map<number, Float32Array>): LookAgain {
  return (first, place, out) => {
    // At the first and the last place there is an edge beside it, so they are not like the others.
    const alike = place > 0 && place < LINE_PLACES - 1;
    let nine = 0;
    // 51 different letters, nine times, still fit into one whole number.
    for (let at = place - REACH; at <= place + REACH; at += 1) nine = nine * 51 + (letters[at] ?? 0);
    const before = alike ? known.get(nine) : undefined;
    if (before) return before;
    secondLook(look, first, place, seen, out);
    if (alike) {
      if (known.size >= REMEMBERS) known.clear();
      known.set(nine, out.slice());
    }
    return out;
  };
}

/**
 * The reader: letters of a line in, how sure it is about each category out. Each start remembers only its own lines.
 *
 * In the lab every line has 150 places, and the empty ones behind its end count too when the strongest is looked for.
 * They all look the same, except for the very last one, which has an edge beside it. So they are worked out once.
 */
export function makeReader(weights: Weights): () => (letters: Uint8Array) => Float32Array {
  const look = readLook(weights, [tensor(weights, 'emb.weight')]);
  const [middle, last] = ['fc', 'out'].map((name) => [tensor(weights, `${name}.weight`), tensor(weights, `${name}.bias`)] as const);
  const seen = seenFor(look);
  const nothing = firstLook(look, [new Uint8Array(0)], 3);
  const [inside, atEdge] = [new Float32Array(look.width), new Float32Array(look.width)];
  secondLook(look, nothing, 1, seen, inside);
  secondLook(look, nothing, 2, seen, atEdge);

  function read(letters: Uint8Array, known: Map<number, Float32Array>): Float32Array {
    const count = Math.min(LINE_PLACES, letters.length + REACH);
    // One place more than counted, for the last neighbour, if the line has one.
    const first = firstLook(look, [letters], Math.min(LINE_PLACES, count + 1));
    const best = strongest(look, first, count, rememberingLook(look, seen, letters, known));
    const bestSecond = best.subarray(look.channels);
    if (count < LINE_PLACES - 1) keepStrongest(bestSecond, inside);
    if (count < LINE_PLACES) keepStrongest(bestSecond, atEdge);
    const between = layer(...middle!, best);
    onlyAboveZero(between);
    return shares(layer(...last!, between));
  }

  return () => {
    const known = new Map<number, Float32Array>();
    return (letters) => read(letters, known);
  };
}

/** Turns the last numbers into shares that make 1 together. */
function shares(scores: Float32Array): Float32Array {
  const most = Math.max(...scores);
  const powers = scores.map((score) => Math.exp(score - most));
  const all = powers.reduce((sum, power) => sum + power, 0);
  return powers.map((power) => power / all);
}

/** Places of a line and of a company's name in the chooser. */
export const [CHOOSER_LINE, CHOOSER_NAME] = [120, 40];

/**
 * The chooser: turns a line or a company's name into 96 numbers. A line and the name of its company get nearly the same
 * ones. It also reads how far each letter is from the start and from the end, and empty places do not count.
 */
export function makeChooser(weights: Weights): (letters: Uint8Array, places: number) => Float32Array {
  const look = readLook(weights, ['emb.weight', 'from_start.weight', 'from_end.weight'].map((name) => tensor(weights, name)));
  const [weight, bias] = [tensor(weights, 'out.weight'), tensor(weights, 'out.bias')];
  const seen = seenFor(look);
  const again: LookAgain = (first, place, out) => {
    secondLook(look, first, place, seen, out);
    return out;
  };

  return (letters, places) => {
    const used = Math.min(places, letters.length + REACH);
    const padded = new Uint8Array(used);
    padded.set(letters);
    const fromStart = Uint8Array.from(padded, (_, place) => place);
    const fromEnd = Uint8Array.from(padded, (_, place) => Math.max(0, letters.length - 1 - place));
    const first = firstLook(look, [padded, fromStart, fromEnd], Math.min(places, letters.length + 1));
    const out = layer(weight, bias, strongest(look, first, letters.length, again));
    const length = Math.max(Math.hypot(...out), 1e-12);
    return out.map((value) => value / length);
  };
}

/** How close two of these rows of numbers are: 1 is the same, 0 has nothing in common. */
export function closeness(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i]! * b[i]!;
  return sum;
}
