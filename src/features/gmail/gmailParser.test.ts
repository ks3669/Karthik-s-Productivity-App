// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { waitUntil } from '@vercel/functions';

vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));

// @ts-expect-error ESM serverless endpoint without .d.ts
import gmailExtractHandler, { clearGmailMemoryCacheForTest } from '../../../api/gmail-extract.js';
import {
  localExtractGmailReminders,
  parseAndFilterGmailExport
} from './utils/gmailParser';
import { createSampleGmailFile } from './utils/sampleGmail';

function makeMockMboxFile(content: string, name = 'All mail.mbox'): File {
  const blob = new Blob([content], { type: 'text/plain' });
  return Object.assign(blob, {
    name,
    lastModified: Date.now()
  }) as unknown as File;
}

describe('Gmail Export Parser, Filter & Secure Extractor', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('streams .mbox, filters strictly to last 7 days, drops promos/OTPs, and keeps actionable items', async () => {
    const refDate = new Date('2026-12-15T12:00:00Z');
    const mbox = [
      // 1. Old email (20 days ago) -> skipped completely
      'From billing@old.example Tue Nov 24 10:00:00 2026',
      'Date: Tue, 24 Nov 2026 10:00:00 +0000',
      'Subject: Old October Invoice due Nov 30',
      '',
      'Please pay $50 by Nov 30.',
      '',
      // 2. Recent promotional blast with List-Unsubscribe -> filtered out
      'From deals@shop.example Mon Dec 14 09:00:00 2026',
      'Date: Mon, 14 Dec 2026 09:00:00 +0000',
      'List-Unsubscribe: <mailto:unsub@shop.example>',
      'Subject: 50% OFF Flash Sale starts now!',
      '',
      'Click here to view in browser and unsubscribe anytime.',
      '',
      // 3. Recent OTP code -> filtered out
      'From no-reply@bank.example Sun Dec 13 15:00:00 2026',
      'Date: Sun, 13 Dec 2026 15:00:00 +0000',
      'Subject: Your verification code is 991204',
      '',
      'Use this one-time passcode to sign in.',
      '',
      // 4. Recent actionable electricity bill (HTML body + quoted noise) -> kept & cleaned
      'From billing@citypower.example Mon Dec 14 14:00:00 2026',
      'Date: Mon, 14 Dec 2026 14:00:00 +0000',
      'Content-Type: text/html; charset=UTF-8',
      'Subject: Electricity Invoice Due Dec 19',
      '',
      '<div>Your electricity bill of $118 is due on Dec 19 by 5:00pm.<script>alert(1)</script></div>',
      '> Quoted previous message',
      '',
      // 5. Recent flight check-in -> kept & ranked
      'From airlines@united.example Tue Dec 15 08:00:00 2026',
      'Date: Tue, 15 Dec 2026 08:00:00 +0000',
      'Subject: Flight UA 412 Check-in opens tomorrow at 9:00am',
      '',
      'Online check-in opens Dec 16 at 9:00am for your Houston to Denver flight.'
    ].join('\n');

    const file = makeMockMboxFile(mbox);
    const out = await parseAndFilterGmailExport(file, { windowDays: 7, refDate });

    expect(out.scannedTotal).toBe(5);
    expect(out.recentCount).toBe(4);
    expect(out.filtered.length).toBe(2);
    expect(out.filtered.map((f) => f.subject)).toEqual(
      expect.arrayContaining([
        'Electricity Invoice Due Dec 19',
        'Flight UA 412 Check-in opens tomorrow at 9:00am'
      ])
    );
    expect(out.filtered.every((f) => !f.snippet.includes('<script>'))).toBe(true);

    const localReminders = localExtractGmailReminders(out.filtered, refDate);
    expect(localReminders.length).toBe(2);
    expect(localReminders.some((r) => r.date === '2026-12-19' && r.time === '17:00')).toBe(true);
    expect(localReminders.some((r) => r.date === '2026-12-16' && r.time === '09:00')).toBe(true);
  });

  it('requires authentication on /api/gmail-extract and caches results in Supabase playground_kv', async () => {
    clearGmailMemoryCacheForTest();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');
    vi.stubEnv('GEMINI_API_KEY', 'fake-gemini');

    // Guest / unauthenticated request must be rejected with 401.
    let unauthStatus = 0;
    await gmailExtractHandler(
      { method: 'POST', headers: {}, body: { todayIso: '2026-12-15', emails: [{ subject: 'Due tomorrow' }] } },
      {
        setHeader: vi.fn(),
        status(c: number) {
          unauthStatus = c;
          return this;
        },
        json: vi.fn()
      }
    );
    expect(unauthStatus).toBe(401);

    let geminiCalls = 0;
    // Hold Supabase open until the handler has returned the generated result.
    const background = vi.mocked(waitUntil).mockClear();
    let finishWrite!: () => void;
    const pendingWrite = new Promise<void>(resolve => { finishWrite = resolve; });
    let storedDbValue: unknown = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'gmail_user_1' }), { status: 200 });
      }
      if (url.includes('/rest/v1/playground_kv') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(storedDbValue ? [{ value: storedDbValue }] : []), {
          status: 200
        });
      }
      if (url.includes('/rest/v1/playground_kv') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '[]')) as Array<{ value: unknown }>;
        await pendingWrite;
        storedDbValue = body[0]?.value ?? null;
        return new Response(null, { status: 201 });
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        geminiCalls += 1;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        reminders: [
                          {
                            title: 'Pay electricity invoice',
                            date: '2026-12-19',
                            time: '17:00',
                            tag: 'Urgent',
                            sourceSubject: 'Electricity Invoice Due Dec 19',
                            reason: 'Bill due Dec 19'
                          }
                        ]
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const invokeAuthed = async () => {
      let s = 0;
      let payload: Record<string, unknown> = {};
      await gmailExtractHandler(
        {
          method: 'POST',
          headers: { authorization: 'Bearer jwt_gmail_1' },
          body: {
            todayIso: '2026-12-15',
            emails: [
              {
                subject: 'Electricity Invoice Due Dec 19',
                from: 'billing@citypower.example',
                sentIso: '2026-12-14',
                snippet: 'Your bill is due Dec 19 at 5pm.'
              }
            ]
          }
        },
        {
          setHeader: vi.fn(),
          status(c: number) {
            s = c;
            return this;
          },
          json(d: Record<string, unknown>) {
            payload = d;
          }
        }
      );
      return { s, payload };
    };

    const first = await invokeAuthed();
    expect(first.s).toBe(200);
    expect(first.payload.cached).toBe(false);
    expect(geminiCalls).toBe(1);
    expect(storedDbValue).toBeNull();
    expect(background).toHaveBeenCalledTimes(1);
    finishWrite();
    await expect(background.mock.calls[0][0]).resolves.toBe(true);

    // Cold-start memory wipe -> reads from Supabase playground_kv (0 extra Gemini calls).
    clearGmailMemoryCacheForTest();
    const second = await invokeAuthed();
    expect(second.s).toBe(200);
    expect(second.payload.cached).toBe(true);
    expect(geminiCalls).toBe(1);
  });

  it('builds a dynamic realistic sample .mbox file that cleanly yields 3 actionable reminders', async () => {
    const ref = new Date(2026, 11, 15);
    const sampleFile = createSampleGmailFile(ref);
    const res = await parseAndFilterGmailExport(sampleFile, { windowDays: 7, refDate: ref });

    expect(res.scannedTotal).toBe(6);
    expect(res.filtered.length).toBe(3);
    const extracted = localExtractGmailReminders(res.filtered, ref);
    expect(extracted.length).toBe(3);
  });
});
