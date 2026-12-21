// @ts-expect-error ESM helper without .d.ts
import { runOnce } from '../../../local-notifier/pendingAi.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error ESM server utility without .d.ts
import { LlmJsonClient } from '../../../local-notifier/llmClient.mjs';
// @ts-expect-error ESM server utility without .d.ts
import { BoundedTtlCache, SlidingWindowLimiter } from '../../../local-notifier/ttlCache.mjs';

describe('BoundedTtlCache, SlidingWindowLimiter, and LlmJsonClient', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('shares only identical pending work within an account and releases errors for retry', async () => {
    const generate = vi.fn(async (input: string) => input);
    const request = (uid: string, task: string, text: string) => runOnce(uid, task, text, generate);
    const work = request('alice', 'notes', 'a');
    expect(request('alice', 'notes', 'a')).toBe(work);
    await Promise.all([work, request('bob', 'notes', 'a'), request('alice', 'notes', 'b'),
      request('alice', 'gmail', 'a')]);
    expect(generate).toHaveBeenCalledTimes(4);
    generate.mockRejectedValueOnce(new Error('offline'));
    await expect(request('alice', 'notes', 'a')).rejects.toThrow('offline');
    await expect(request('alice', 'notes', 'a')).resolves.toBe('a');
  });

  it('does not accept a token-limited Gemini response even with parseable JSON', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test');
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (!String(url).includes('generativelanguage.googleapis.com')) return new Response(null, { status: 503 });
      return Response.json({
        candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"ok":true}' }] } }]
      });
    });
    const parser = vi.fn(() => ({ ok: true }));
    const result = await new LlmJsonClient().generateJson({ systemPrompt: 'test', input: {}, parser });
    expect(result).toBeNull();
    expect(parser).not.toHaveBeenCalled();
  });

  it('evicts least-recently-used key (not whole cache) when full and expires TTL', () => {
    const cache = new BoundedTtlCache({ maxEntries: 2, ttlMs: 1000 });
    cache.set('a', 1, 1000, 100);
    cache.set('b', 2, 1000, 100);

    // Touch 'a' so 'b' becomes least-recently-used.
    expect(cache.get('a', 200)).toBe(1);

    cache.set('c', 3, 1000, 200);
    expect(cache.size).toBe(2);
    expect(cache.get('b', 200)).toBeUndefined();
    expect(cache.get('a', 200)).toBe(1);
    expect(cache.get('c', 200)).toBe(3);

    // Expired entry is pruned cleanly.
    expect(cache.get('a', 1200)).toBeUndefined();
  });

  it('enforces sliding window rate limits and resets after window passes', () => {
    const limiter = new SlidingWindowLimiter({ maxBuckets: 5 });
    expect(limiter.allow('ai', 'u1', 2, 500, 100)).toBe(true);
    expect(limiter.allow('ai', 'u1', 2, 500, 200)).toBe(true);
    expect(limiter.allow('ai', 'u1', 2, 500, 300)).toBe(false);
    // Different namespace stays isolated.
    expect(limiter.allow('other', 'u1', 2, 500, 300)).toBe(true);
    // Window expires cleanly.
    expect(limiter.allow('ai', 'u1', 2, 500, 650)).toBe(true);
  });

  it('falls back Gemini -> OpenAI -> Ollama and strips fenced JSON cleanly', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'bad-gem');
    vi.stubEnv('OPENAI_API_KEY', 'ok-openai');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response('rate limited', { status: 429 });
      }
      if (url.includes('api.openai.com')) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '```json\n{"ok":true,"nudge":"Ship it"}\n```' } }]
          }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const client = new LlmJsonClient();
    const out = await client.generateJson({
      systemPrompt: 'sys',
      input: { a: 1 },
      parser: (raw: string) => {
        const obj = JSON.parse(raw) as { ok?: boolean; nudge?: string };
        return obj.ok && obj.nudge ? { nudge: obj.nudge } : null;
      }
    });

    expect(out).toEqual({ nudge: 'Ship it', source: 'openai' });
  });
});
