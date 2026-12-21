import { describe, expect, it } from 'vitest';
import { strToU8, zipSync, Zip, ZipDeflate } from 'fflate';
import { readArchive } from './readArchive';

const limits = {
  maxBytes: 8,
  maxEntries: 2,
  accepts: (name: string) => name.endsWith('.txt'),
  advice: 'Choose a smaller file.'
};
const zip = (entries: Record<string, string>) => new Blob([
  zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, strToU8(v)]))).slice()
]);

describe('bounded local archive imports', () => {
  it('keeps only selected content and accepts exact limits', async () => {
    const data = await readArchive(zip({ 'a.txt': '12345678', 'other.bin': 'unrelated' }), limits);
    expect([...data.keys()]).toEqual(['a.txt']);
    expect(await data.get('a.txt')?.text()).toBe('12345678');
  });

  it('counts combined output and every entry including skipped files', async () => {
    await expect(readArchive(zip({ 'a.txt': '1234', 'b.txt': '56789' }), limits)).rejects.toThrow('limit');
    await expect(readArchive(zip({ a: '', b: '', c: '' }), limits)).rejects.toThrow('limit');
  });

  it('enforces the output limit during streaming without a declared size', async () => {
    const parts: BlobPart[] = [];
    const archive = new Zip((error, chunk) => {
      if (error) throw error;
      parts.push(chunk.slice());
    });
    const file = new ZipDeflate('a.txt');
    archive.add(file);
    file.push(strToU8('123456789'), true);
    archive.end();
    await expect(readArchive(new Blob(parts), limits)).rejects.toThrow('limit');
  });

  it('rejects malformed data and stops on cancellation', async () => {
    await expect(readArchive(new Blob(['invalid']), limits)).rejects.toThrow('Cannot read');
    const cancel = new AbortController();
    const pending = readArchive(zip({ 'a.txt': 'test' }), limits, cancel.signal);
    cancel.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
