// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitUntil } from '@vercel/functions';

vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));

// @ts-expect-error ESM serverless endpoint without .d.ts
import briefingHandler, { clearBriefingMemoryCacheForTest } from '../../../api/briefing.js';
// @ts-expect-error ESM helper without .d.ts
import { parseBriefingJson } from '../../../local-notifier/briefing.mjs';
import { STORAGE_KEYS } from '../storage/keys';
import { toIsoDate } from '../../domain/reminders/schedule';
import { buildBriefingInput } from './buildBriefingContext';

describe('buildBriefingInput', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    window.localStorage.clear();
  });

  it('separates today, tomorrow, and unscheduled Urgent/General counts plus TipTap & legacy note checklists', async () => {
    const now = new Date();
    const todayIso = toIsoDate(now);
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowIso = toIsoDate(tomorrow);

    window.localStorage.setItem(
      STORAGE_KEYS.REMINDERS,
      JSON.stringify([
        {
          id: 'r1',
          title: 'Morning standup',
          tag: 'Today',
          completed: false,
          schedule: { date: todayIso, time: '09:00', repeat: 'none' },
          subReminders: [{ id: 's1', title: 'Update board', completed: false }]
        },
        {
          id: 'r2',
          title: 'Urgent call',
          tag: 'Urgent',
          completed: false,
          subReminders: []
        },
        {
          id: 'r3',
          title: 'Submit tax form',
          tag: 'General',
          completed: false,
          schedule: { date: tomorrowIso, time: '14:30', repeat: 'none' },
          subReminders: []
        },
        {
          id: 'r4',
          title: 'Backlog read',
          tag: 'General',
          completed: false,
          subReminders: []
        }
      ])
    );

    window.localStorage.setItem(
      STORAGE_KEYS.NOTES,
      JSON.stringify([
        {
          id: 'n1',
          title: 'Sprint Plan',
          updatedAt: Date.now(),
          html:
            '<ul data-type="taskList">' +
            '<li data-type="taskItem" data-checked="false"><p>Ship TipTap editor</p></li>' +
            '<li data-type="taskItem" data-checked="true"><p>Done item</p></li>' +
            '</ul>' +
            '<div class="note-check-row"><input type="checkbox"><span class="note-check-text">Legacy open item</span></div>'
        }
      ])
    );

    const { payload, dateKey, fingerprint, localFallback } = await buildBriefingInput();

    expect(dateKey).toBe(todayIso);
    expect(localFallback.dateKey).toBe(todayIso);
    expect(payload.dueToday.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(payload.dueTomorrow.map((r) => r.id)).toEqual(['r3']);
    expect(payload.unscheduledActiveCount).toBe(1);
    expect(payload.notes[0]?.openChecks).toEqual([
      'Legacy open item',
      'Ship TipTap editor'
    ]);

    const notePoint = localFallback.todayPoints.find((p) => p.targetView === 'notes');
    expect(notePoint?.label).toBe('Sprint Plan');

    // Editing normal prose without changing title or open tasks keeps fingerprint unchanged (0 extra AI calls).
    const existingNotes = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.NOTES) || '[]');
    existingNotes[0].html += '<p>Extra paragraph typed while brainstorming</p>';
    window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(existingNotes));
    const afterProseEdit = await buildBriefingInput();
    expect(afterProseEdit.fingerprint).toBe(fingerprint);

    // Completing Pomodoro focus sprints updates localFallback points without changing AI fingerprint.
    window.localStorage.setItem(
      STORAGE_KEYS.POMODORO_STATE,
      JSON.stringify({ durations: { focus: 25 }, completedFocusSessions: 2 })
    );
    const afterPomodoro = await buildBriefingInput();
    expect(afterPomodoro.fingerprint).toBe(fingerprint);
    expect(
      afterPomodoro.localFallback.todayPoints.some((p) => p.label.includes('50m focused'))
    ).toBe(true);

    // Adding a new open task changes fingerprint so AI refreshes cleanly on next check.
    existingNotes[0].html +=
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>New check</p></li></ul>';
    window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(existingNotes));
    const afterTaskEdit = await buildBriefingInput();
    expect(afterTaskEdit.fingerprint).not.toBe(fingerprint);
  });

  it('parses minimal single-key nudge JSON and caches /api/briefing hits per user+fingerprint', async () => {
    expect(parseBriefingJson('{"nudge":"Start with Morning standup at 9 AM."}'))
      .toEqual({ nudge: 'Start with Morning standup at 9 AM.' });
    expect(parseBriefingJson('{"nudge":"   "}')).toBeNull();

    vi.stubEnv('VERCEL', undefined); // Exercise local mode even during hosted builds.
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', 'fake-gemini-key');
    let geminiCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      geminiCalls += 1;
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: JSON.stringify({ nudge: 'Knock out Urgent call first.' }) }] } }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const invoke = async (force = false) => {
      let status = 0;
      let jsonOut: Record<string, unknown> = {};
      await briefingHandler(
        {
          method: 'POST',
          headers: {},
          body: { payload: { dueToday: [{ title: 'Urgent call' }] }, fingerprint: 'fp_test_1', force }
        },
        {
          setHeader: vi.fn(),
          status(c: number) {
            status = c;
            return this;
          },
          json(d: Record<string, unknown>) {
            jsonOut = d;
          }
        }
      );
      return { status, jsonOut };
    };

    const first = await invoke(false);
    expect(first.status).toBe(200);
    expect(first.jsonOut.cached).toBe(false);
    expect((first.jsonOut.briefing as { nudge: string }).nudge).toBe('Knock out Urgent call first.');

    // Repeat call with same fingerprint hits warm in-memory cache (0 extra Gemini calls).
    const second = await invoke(false);
    expect(second.status).toBe(200);
    expect(second.jsonOut.cached).toBe(true);
    expect(geminiCalls).toBe(1);
  });

  it.each([true, false])('returns briefing before Supabase finishes (write succeeds: %s)', async success => {
    clearBriefingMemoryCacheForTest();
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
        return new Response(JSON.stringify({ id: 'user_cross_dev_1' }), { status: 200 });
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
        if (!success) throw new Error('simulated timeout');
        storedDbValue = body[0]?.value ?? null;
        return new Response(null, { status: 201 });
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        geminiCalls += 1;
        return new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: JSON.stringify({ nudge: 'Finish sprint demo first.' }) }] } }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const invoke = async (token: string) => {
      let status = 0;
      let jsonOut: Record<string, unknown> = {};
      await briefingHandler(
        {
          method: 'POST',
          headers: { authorization: `Bearer ${token}` },
          body: { payload: { dueToday: [{ title: 'Sprint demo' }] }, fingerprint: 'fp_cross_1' }
        },
        {
          setHeader: vi.fn(),
          status(c: number) {
            status = c;
            return this;
          },
          json(d: Record<string, unknown>) {
            jsonOut = d;
          }
        }
      );
      return { status, jsonOut };
    };

    // Mac triggers first generation -> 1 Gemini call + persists to playground_kv.
    const mac = await invoke('jwt_mac_1');
    expect(mac.status).toBe(200);
    expect(mac.jsonOut.cached).toBe(false);
    expect(geminiCalls).toBe(1);
    expect(storedDbValue).toBeNull();
    expect(background).toHaveBeenCalledTimes(1);
    finishWrite();
    await expect(background.mock.calls[0][0]).resolves.toBe(success);
    if (!success) {
      expect(storedDbValue).toBeNull();
      expect((await invoke('jwt_mac_1')).jsonOut.cached).toBe(true);
      expect(background).toHaveBeenCalledTimes(1);
      expect(geminiCalls).toBe(1);
      return;
    }
    expect(storedDbValue).not.toBeNull();

    // Simulate Vercel cold start / brand-new container before iPhone opens.
    clearBriefingMemoryCacheForTest();
    const iphone = await invoke('jwt_iphone_1');
    expect(iphone.status).toBe(200);
    expect(iphone.jsonOut.cached).toBe(true);
    expect((iphone.jsonOut.briefing as { nudge: string }).nudge).toBe('Finish sprint demo first.');
    expect(geminiCalls).toBe(1);
  });
});
