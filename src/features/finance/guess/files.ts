import { askAgain } from '../../../core/utils/askAgain';
import type { GuesserFiles } from './guesser';
import shipped from './shipped.json';

/** Where the files stay on this device after the first import. */
export const GUESSER_CACHE = 'finance-guesser';

interface Shipped {
  /** On our own site, with a version in its name. */
  path: string;
  bytes: number;
  sha256: string;
}

const PARTS = [shipped.reader, shipped.names, shipped.companies] satisfies Shipped[];
/** What a first import downloads, before the server makes it smaller for the way. */
export const GUESSER_BYTES = PARTS.reduce((sum, { bytes }) => sum + bytes, 0);

/** A page of an error, half a file or an old one has another size or another sum. */
async function isWhole(file: ArrayBuffer, { bytes, sha256 }: Shipped): Promise<boolean> {
  if (file.byteLength !== bytes) return false;
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(file)));
  return Array.from(sum, (byte) => byte.toString(16).padStart(2, '0')).join('') === sha256;
}

/** Private windows and a full device can refuse to keep anything. Then the files count for this visit only. */
async function openCache(): Promise<Cache | null> {
  try {
    return await caches.open(GUESSER_CACHE);
  } catch {
    return null;
  }
}

async function kept(cache: Cache | null, part: Shipped): Promise<ArrayBuffer | null> {
  try {
    const file = await (await cache?.match(part.path))?.arrayBuffer();
    return file && await isWhole(file, part) ? file : null;
  } catch {
    return null;
  }
}

async function download(part: Shipped, how: RequestCache, onBytes: (all: number) => void): Promise<ArrayBuffer> {
  // Older Safari has no such clock. There the browser's own patience has to do.
  const answer = await fetch(part.path, { cache: how, signal: AbortSignal.timeout?.(120_000) });
  if (!answer.ok || !answer.body) throw new Error(`${part.path} did not come (${answer.status})`);
  let all = 0;
  const counted = answer.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(piece, next) {
      all += piece.byteLength;
      onBytes(Math.min(all, part.bytes));
      next.enqueue(piece);
    }
  }));
  const file = await new Response(counted).arrayBuffer();
  if (!await isWhole(file, part)) throw new Error(`${part.path} came broken`);
  return file;
}

async function getFile(part: Shipped, cache: Cache | null, onBytes: (all: number) => void): Promise<ArrayBuffer> {
  let file = await kept(cache, part);
  if (!file) {
    let tries = 0;
    // The browser may have kept the broken one, so a second try goes past what it has.
    file = await askAgain(() => download(part, tries++ ? 'reload' : 'default', onBytes));
    await cache?.put(part.path, new Response(file.slice(0))).catch(() => undefined);
  }
  onBytes(part.bytes);
  return file;
}

async function removeOld(cache: Cache | null): Promise<void> {
  try {
    for (const { url } of await cache?.keys() ?? []) {
      if (!PARTS.some(({ path }) => path === new URL(url).pathname)) await cache?.delete(url);
    }
  } catch {
    // The old ones only take up some room.
  }
}

/**
 * Brings the models and the list of companies, from this device or once from our own site. What arrived stays, so a later
 * try has less to download. `onShare` hears how much is here, from 0 to 1. Fails when a file could not be brought.
 */
export async function getFiles(onShare: (share: number) => void): Promise<GuesserFiles> {
  const cache = await openCache();
  const here = PARTS.map(() => 0);
  const [reader, names, companies] = await Promise.all(PARTS.map((part, i) => getFile(part, cache, (all) => {
    here[i] = all;
    onShare(here.reduce((sum, one) => sum + one, 0) / GUESSER_BYTES);
  })));
  await removeOld(cache);
  return { reader: reader!, names: names!, companies: companies! };
}
