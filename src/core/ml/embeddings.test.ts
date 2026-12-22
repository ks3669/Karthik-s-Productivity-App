// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { encodeText, getCachedLocalEmbedding, searchRuntimeAvailable, setBgeOptIn, terminateIdleBgeWorker } from './embeddings';

it('shares pending work but does not cache an old account response after switching', async () => {
  let reply!: (e: { data: unknown }) => void;
  const post = vi.fn();
  vi.stubGlobal('Worker', class {
    postMessage = post;
    terminate() {}
    addEventListener(type: string, fn: typeof reply) { if (type === 'message') reply = fn; }
  });
  try {
    setBgeOptIn(true);
    expect(await searchRuntimeAvailable()).toBe(false);
    expect(post).not.toHaveBeenCalled();
    const first = encodeText('reminder');
    const second = encodeText('reminder');
    expect(post).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event('playground:storage-scope-changed'));
    reply({ data: { id: post.mock.calls[0][0].id, type: 'embedding', embedding: [1, 0] } });
    expect(await first).toBe(await second);
    expect(getCachedLocalEmbedding('reminder')).toBeNull();
  } finally {
    terminateIdleBgeWorker();
    setBgeOptIn(false);
    vi.unstubAllGlobals();
  }
});
