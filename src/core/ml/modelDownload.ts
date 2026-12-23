/** Same model, zipped by build/zippedModel.ts and served by this app. */
export const ZIPPED_MODEL_URL = '/assets/bge-small-int8-ea104dac.bin';
const MODEL_BYTES = 33_760_831;

type Progress = (pct: number) => void;

async function download(url: string, onProgress?: Progress, init?: RequestInit): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout?.(120_000) });
  if (!res.ok) throw new Error(`Model download failed (HTTP ${res.status})`);
  const total = Number(res.headers.get('content-length') || 0);
  if (!res.body || !total || !onProgress) return new Uint8Array(await res.arrayBuffer());

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onProgress(Math.min(99, Math.round((received / total) * 100)));
  }
  const out = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function downloadZipped(onProgress?: Progress): Promise<Uint8Array<ArrayBuffer> | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    // The unzipped model is saved separately. Do not also keep the zip on disk.
    const zipped = await download(ZIPPED_MODEL_URL, onProgress, { cache: 'no-store' });
    const stream = new Response(zipped).body!.pipeThrough(new DecompressionStream('gzip'));
    // Unzipping checks the contents and fails on a damaged or incomplete file.
    const model = new Uint8Array(await new Response(stream).arrayBuffer());
    return model.byteLength === MODEL_BYTES ? model : null;
  } catch (err) {
    // A slow connection will not manage the larger file either.
    if (err instanceof DOMException && err.name === 'TimeoutError') throw err;
    return null;
  }
}

/** Gets the zipped copy, or the full file from its original home if that fails. */
export async function downloadModel(originalUrl: string, onProgress?: Progress): Promise<Uint8Array<ArrayBuffer>> {
  return await downloadZipped(onProgress) ?? await download(originalUrl, onProgress);
}

export { download as downloadFile };
