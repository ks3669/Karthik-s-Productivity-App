type Limits = {
  maxEntries: number;
  maxBytes: number;
  accepts: (name: string) => boolean;
  advice: string;
};

// Count actual output, even when the ZIP header omits the uncompressed size.
// Never extract paths to disk or recursively expand embedded archives.
export async function readArchive(file: Blob, limits: Limits, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { Unzip, UnzipInflate } = await import('fflate');
  const results = new Map<string, Blob>();
  let count = 0;
  let expanded = 0;
  class ArchiveError extends Error {}
  const tooLarge = () => new ArchiveError('Archive exceeds the safe import limit. ' + limits.advice);
  const invalid = () => new Error('Cannot read this archive. ' + limits.advice);
  const zip = new Unzip(entry => {
    if (++count > limits.maxEntries) throw tooLarge();
    if (!limits.accepts(entry.name)) return;
    if (results.has(entry.name)) throw invalid();
    if ((entry.originalSize ?? 0) > limits.maxBytes - expanded) throw tooLarge();
    const parts: BlobPart[] = [];
    let size = 0;
    entry.ondata = (error, bytes, final) => {
      if (error) throw error;
      expanded += bytes.length;
      size += bytes.length;
      if (expanded > limits.maxBytes) throw tooLarge();
      parts.push(bytes.slice());
      if (final) {
        if (entry.originalSize !== undefined && size !== entry.originalSize) throw invalid();
        results.set(entry.name, new Blob(parts));
      }
    };
    entry.start();
  });
  zip.register(UnzipInflate);
  // Limit each inflater push and yield regularly for UI input and cancellation.
  const block = 256 * 1024;
  const step = 4096;
  for (let offset = 0; offset < file.size; offset += block) {
    signal?.throwIfAborted();
    const data = new Uint8Array(await file.slice(offset, offset + block).arrayBuffer());
    signal?.throwIfAborted();
    for (let i = 0; i < data.length; i += step) {
      try {
        zip.push(data.subarray(i, i + step), offset + i + step >= file.size);
      } catch (error) {
        if (error instanceof ArchiveError) throw error;
        throw invalid();
      }
    }
  }
  if (!count) throw invalid();
  return results;
}
