// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error ESM serverless endpoint without .d.ts
import briefingHandler from '../../../api/briefing.js';
// @ts-expect-error ESM serverless endpoint without .d.ts
import prettifyHandler from '../../../api/prettify.js';
// @ts-expect-error ESM serverless endpoint without .d.ts
import gmailHandler from '../../../api/gmail-extract.js';
import { normalizeLegacyNoteHtml } from '../../features/notes/utils/tiptapConfig';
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

  it('keeps checklist state without importing controls or page styling', () => {
    const clean = sanitizeRichHtml(
      '<li data-type="taskItem" data-checked="true" class="overlay" data-extra="x" aria-hidden="true">' +
      '<input type="text"><p>Review</p></li>'
    );
    expect(clean).toBe('<li data-type="taskItem" data-checked="true"><p>Review</p></li>');
    const legacy = normalizeLegacyNoteHtml(
      '<div class="note-check-row"><input type="checkbox" checked>' +
      '<span class="note-check-text">Plan</span></div>'
    );
    expect(legacy).toContain('data-checked="true"');
    expect(legacy).toContain('<p>Plan</p>');
  });

  it.each([briefingHandler, prettifyHandler, gmailHandler])(
    'rejects cross-site browser requests before any network call (%#)',
    async handler => {
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      try {
        await handler({ method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } }, res);
        expect(res.status).toHaveBeenCalledWith(403);
        expect(fetchMock).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    }
  );

  it.each([briefingHandler, prettifyHandler, gmailHandler])(
    'requires hosted authentication before processing content (%#)',
    async handler => {
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };
      const req = { method: 'POST', headers: {}, body: '{invalid' };
      try {
        vi.stubEnv('VERCEL', '1');
        vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
        vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
        await handler(req, res);
        expect(res.status).toHaveBeenLastCalledWith(503);

        vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-key');
        await handler(req, res);
        expect(res.status).toHaveBeenLastCalledWith(401);
      } finally {
        vi.unstubAllEnvs();
      }
    }
  );

  it('rejects malformed JSON and oversized payloads on /api/briefing and /api/prettify', async () => {
    vi.stubEnv('VERCEL', undefined);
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
