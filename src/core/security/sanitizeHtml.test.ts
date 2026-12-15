// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error ESM serverless endpoint without .d.ts
import briefingHandler from '../../../api/briefing.js';
// @ts-expect-error ESM serverless endpoint without .d.ts
import prettifyHandler from '../../../api/prettify.js';
import { sanitizeRichHtml } from './sanitizeHtml';

describe('Security hardening: DOMPurify HTML sanitization & API payload bounds', () => {
  it('strips XSS vectors while keeping legitimate TipTap headings and task checklists', () => {
    const hostile =
      '<h1>Meeting</h1>' +
      '<script>alert(1)</script>' +
      '<img src="x" onerror="fetch(\'https://evil.example\')" />' +
      '<iframe src="https://evil.example"></iframe>' +
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p><strong>Pay bill</strong></p></li></ul>';

    const clean = sanitizeRichHtml(hostile);
    expect(clean).not.toMatch(/<script|<iframe|onerror=|evil\.example/i);
    expect(clean).toContain('<h1>Meeting</h1>');
    expect(clean).toContain('data-type="taskList"');
    expect(clean).toContain('data-type="taskItem"');
    expect(clean).toContain('data-checked="true"');
    expect(clean).toContain('<strong>Pay bill</strong>');
  });

  it('rejects malformed JSON and oversized payloads on /api/briefing and /api/prettify', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');

    const callApi = async (
      handler: (req: unknown, res: unknown) => Promise<void>,
      rawBody: unknown
    ) => {
      let statusCode = 0;
      await handler(
        { method: 'POST', headers: {}, body: rawBody },
        {
          setHeader: vi.fn(),
          status(code: number) {
            statusCode = code;
            return this;
          },
          json: vi.fn()
        }
      );
      return statusCode;
    };

    expect(await callApi(briefingHandler, '{not-json')).toBe(400);
    expect(
      await callApi(briefingHandler, {
        fingerprint: 'fp_big',
        payload: { big: 'a'.repeat(25_000) }
      })
    ).toBe(413);

    expect(await callApi(prettifyHandler, '{not-json')).toBe(400);
    expect(await callApi(prettifyHandler, { text: 'x'.repeat(20_500) })).toBe(413);

    vi.unstubAllEnvs();
  });
});
