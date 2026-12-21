// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { waitUntil } from '@vercel/functions';

vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));

// @ts-expect-error ESM serverless endpoint without .d.ts
import prettifyHandler, { clearPrettifyMemoryCacheForTest } from '../../../../api/prettify.js';
// @ts-expect-error ESM helper without .d.ts
import { parsePrettifyJson } from '../../../../local-notifier/prettify.mjs';
import {
  extractTextFromImportedFile,
  localPrettifyAndExtract,
  markdownToTipTapHtml,
  prettifyNoteWithCache,
  prepareTextForPrettify
} from './noteImporter';

describe('Smart Note Importer (Normal & Low-Stress Prettify)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('converts markdown headings, checklists, lists, and escapes unsafe HTML', () => {
    const html = markdownToTipTapHtml(
      [
        '# CS 401 Syllabus',
        '## Schedule',
        '- [ ] Read Chapter 1',
        '- [x] Setup **Repo**',
        '1. Midterm exam',
        '- Bullet <script>alert(1)</script>'
      ].join('\n')
    );

    expect(html).toContain('<h1>CS 401 Syllabus</h1>');
    expect(html).toContain('<h2>Schedule</h2>');
    expect(html).toContain('<ul data-type="taskList">');
    expect(html).toContain('data-checked="false"');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('<strong>Repo</strong>');
    expect(html).toContain('<ol><li><p>Midterm exam</p></li></ol>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('rejects oversized PDFs before extracting partial content and releases the worker', async () => {
    const destroy = vi.fn();
    const getPage = vi.fn();
    vi.doMock('pdfjs-dist', () => ({
      GlobalWorkerOptions: {},
      getDocument: () => ({ promise: Promise.resolve({ numPages: 41, getPage }), destroy })
    }));
    try {
      const file = new File(['sample'], 'long.pdf');
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(6) });
      await expect(extractTextFromImportedFile(file)).rejects.toThrow('40 pages');
      expect(getPage).not.toHaveBeenCalled();
      expect(destroy).toHaveBeenCalledOnce();
    } finally {
      vi.doUnmock('pdfjs-dist');
    }
  });

  it('removes page markers but refuses partial input locally and before a cloud call', async () => {
    expect(prepareTextForPrettify('Title\nPage 1 of 10\nText').compactText).toBe('Title\nText');
    expect(prepareTextForPrettify('a'.repeat(6000)).compactText).toHaveLength(6000);
    const long = 'a'.repeat(6000) + ' last paragraph';
    const send = vi.spyOn(globalThis, 'fetch');
    expect(() => localPrettifyAndExtract('', long)).toThrow('6,000');
    await expect(prettifyNoteWithCache('', long)).rejects.toThrow('6,000');
    expect(send).not.toHaveBeenCalled();
  });

  it('extracts deadlines and restructures messy text locally at $0 cost', () => {
    const ref = new Date(2026, 11, 15);
    const out = localPrettifyAndExtract(
      '',
      [
        'WEEKLY SYNC:',
        'TODO: Submit tax form tomorrow 3pm',
        'Final Exam deadline Dec 20 9:00am'
      ].join('\n'),
      ref
    );

    expect(out.source).toBe('local');
    expect(out.html).toContain('<h2>WEEKLY SYNC</h2>');
    expect(out.reminders.length).toBe(2);
    expect(out.reminders[0]?.date).toBe('2026-12-16');
    expect(out.reminders[0]?.time).toBe('15:00');
    expect(out.reminders[1]?.tag).toBe('Urgent');
    expect(out.reminders[1]?.date).toBe('2026-12-20');
    expect(out.reminders[1]?.time).toBe('09:00');
  });

  it('parses Gemini prettify JSON and caches /api/prettify content hashes', async () => {
    const parsed = parsePrettifyJson(
      JSON.stringify({
        title: 'Clean Note',
        markdown: '# Heading\n- [ ] Task',
        reminders: [{ title: 'Submit report', date: '2026-12-18', time: '14:00', tag: 'Today' }]
      })
    );
    expect(parsed?.reminders[0]).toEqual({
      id: 'rem_ai_1',
      title: 'Submit report',
      date: '2026-12-18',
      time: '14:00',
      tag: 'Today'
    });

    // Reject unauthenticated calls when Supabase is configured.
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');
    let statusCode = 0;
    await prettifyHandler(
      { method: 'POST', headers: {}, body: { text: 'hello' } },
      {
        setHeader: vi.fn(),
        status(c: number) {
          statusCode = c;
          return this;
        },
        json: vi.fn()
      }
    );
    expect(statusCode).toBe(401);

    vi.stubEnv('VERCEL', undefined); // Exercise local mode even during hosted builds.
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    await prettifyHandler(
      { method: 'POST', headers: {}, body: { text: 'x'.repeat(6001) } },
      { setHeader: vi.fn(), status(c: number) { statusCode = c; return this; }, json: vi.fn() }
    );
    expect(statusCode).toBe(413);

    // Local/authenticated cache hit returns cached: true with only 1 Gemini call.
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', 'fake-gemini');
    let geminiCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      geminiCalls += 1;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      title: 'Syllabus',
                      markdown: '# Syllabus\n- [ ] Submit Homework 1',
                      reminders: [
                        { title: 'Submit Homework 1', date: '2026-12-19', time: '', tag: 'Today' }
                      ]
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const invoke = async () => {
      let s = 0;
      let payload: Record<string, unknown> = {};
      await prettifyHandler(
        {
          method: 'POST',
          headers: {},
          body: { todayIso: '2026-12-15', title: 'Syllabus', text: 'Submit Homework 1 due Dec 19' }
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

    const [first, overlapping] = await Promise.all([invoke(), invoke()]);
    expect(overlapping.payload.result).toEqual(first.payload.result);
    expect(first.s).toBe(200);
    expect(first.payload.cached).toBe(false);

    const second = await invoke();
    expect(second.s).toBe(200);
    expect(second.payload.cached).toBe(true);
    expect(geminiCalls).toBe(1);
  });

  it('strips filler/emotions before model & local extractor and skips brain-dump/trip-range false positives', () => {
    const ref = new Date(2026, 11, 15);
    const messy = [
      'ok so cloud sync stuff and random brain dump dec 15',
      'firstly check supabase logs?? maybe latency was high yesterday idk',
      'oh yeah URGENT!! renew car insurance by dec 18 at 11:30am or late fee kicks in',
      'also look into postgres indexing for kv table',
      'dont forget -> submit project demo video tmrw 4pm (super imp!!)',
      'remind me to pay electricity bill today 7pm before autopay fails again!!',
      'oops forgot #2 lol -> system design mock with Rahul on 12/22 at 9:00am',
      'look up flights houston to denver jan 10-14',
      'book dentist cleaning 12/29 at 10:00am'
    ].join('\n');

    const prepared = prepareTextForPrettify(messy);
    expect(prepared.compactText).not.toMatch(/oops forgot|super imp|!!|\blol\b|\bidk\b/i);

    const out = localPrettifyAndExtract('test import', messy, ref);
    expect(out.reminders.map((r) => r.title)).toEqual([
      'Renew car insurance',
      'Submit project demo video',
      'Pay electricity bill',
      'System design mock with Rahul',
      'Book dentist cleaning'
    ]);
    expect(out.reminders[0]).toMatchObject({ date: '2026-12-18', time: '11:30', tag: 'Urgent' });
    expect(out.reminders[1]).toMatchObject({ date: '2026-12-16', time: '16:00' });
    expect(out.reminders[2]).toMatchObject({ date: '2026-12-15', time: '19:00', tag: 'Today' });
    expect(out.reminders[3]).toMatchObject({ date: '2026-12-22', time: '09:00' });
    expect(out.reminders[4]).toMatchObject({ date: '2026-12-29', time: '10:00' });

    // Even if explicitly marked TODO, a trip range like "jan 10-14" must not schedule day 1 (Jan 10),
    // while a past-month single deadline ("due Jan 10" in Dec 2026) rolls cleanly into 2027.
    const edgeOut = localPrettifyAndExtract(
      'Travel & Jan',
      'TODO: Look up flights houston to denver jan 10-14\nSubmit visa form due Jan 10',
      ref
    );
    expect(edgeOut.reminders[0]?.date).toBeNull();
    expect(edgeOut.reminders[1]?.date).toBe('2027-01-10');
  });

  it('persists /api/prettify cache in Supabase playground_kv across cold starts', async () => {
    clearPrettifyMemoryCacheForTest();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');
    vi.stubEnv('GEMINI_API_KEY', 'fake-gemini');

    let geminiCalls = 0;
    // Hold Supabase open until the handler has returned the generated result.
    const background = vi.mocked(waitUntil).mockClear();
    let finishWrite!: () => void;
    const pendingWrite = new Promise<void>(resolve => { finishWrite = resolve; });
    let storedDbValue: unknown = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'user_prettify_db_1' }), { status: 200 });
      }
      if (url.includes('/rest/v1/playground_kv') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(storedDbValue ? [{ value: storedDbValue }] : []), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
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
                        title: 'Cross Device Note',
                        markdown: '# Cross Device Note\n- [ ] Pay rent',
                        reminders: [{ title: 'Pay rent', date: '2026-12-20', time: '', tag: 'General' }]
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const invoke = async (token: string) => {
      let s = 0;
      let payload: Record<string, unknown> = {};
      await prettifyHandler(
        {
          method: 'POST',
          headers: { authorization: `Bearer ${token}` },
          body: { todayIso: '2026-12-15', title: 'Rent', text: 'TODO: Pay rent Dec 20' }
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

    const first = await invoke('jwt_mac_2');
    expect(first.s).toBe(200);
    expect(first.payload.cached).toBe(false);
    expect(geminiCalls).toBe(1);
    expect(storedDbValue).toBeNull();
    expect(background).toHaveBeenCalledTimes(1);
    finishWrite();
    await expect(background.mock.calls[0][0]).resolves.toBe(true);

    // Wipe serverless memory cache to simulate cold start / second device.
    clearPrettifyMemoryCacheForTest();
    const second = await invoke('jwt_iphone_2');
    expect(second.s).toBe(200);
    expect(second.payload.cached).toBe(true);
    expect(geminiCalls).toBe(1);
  });
});
