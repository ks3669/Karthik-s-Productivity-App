// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error ESM serverless endpoint without .d.ts
import prettifyHandler from '../../../../api/prettify.js';
// @ts-expect-error ESM helper without .d.ts
import { parsePrettifyJson } from '../../../../local-notifier/prettify.mjs';
import {
  localPrettifyAndExtract,
  markdownToTipTapHtml,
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

  it('compacts noisy pages and caps AI input at 6,000 chars', () => {
    const noisy = ['Lecture Title', 'Page 1 of 10', '2 / 10', '', '', '', 'A'.repeat(6500)].join('\n');
    const res = prepareTextForPrettify(noisy);
    expect(res.truncated).toBe(true);
    expect(res.compactText).not.toContain('Page 1 of 10');
    expect(res.compactText.length).toBeLessThanOrEqual(6000);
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

    const first = await invoke();
    expect(first.s).toBe(200);
    expect(first.payload.cached).toBe(false);

    const second = await invoke();
    expect(second.s).toBe(200);
    expect(second.payload.cached).toBe(true);
    expect(geminiCalls).toBe(1);
  });
});
