import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
// @ts-expect-error ESM server handler without .d.ts
import smartScheduleHandler, { clearSmartScheduleCacheForTest } from '../../../api/smart-schedule.js';
// @ts-expect-error ESM server helper without .d.ts
import { parseSmartScheduleJson } from '../../../local-notifier/smartSchedule.mjs';
import {
  compileModel,
  createTfidfLogregPredictor,
  normalizeTaskTitle,
  predictWithCompiledModel,
  validateTfidfModel
} from './engines/tfidfLogregEngine';
import {
  getActiveModelId,
  predictLocalSchedule,
  resetActivePredictorCache,
  setActivePredictorOverride
} from './registry';
import { buildSuggestedSchedule, resolveSuggestedDate } from './scheduleMapper';
import type { SchedulePredictor, SmartScheduleModel } from './types';

function loadRawModel(): SmartScheduleModel {
  const modelPath = path.resolve(__dirname, 'models', 'ms-latte-v1.json');
  return JSON.parse(readFileSync(modelPath, 'utf-8')) as SmartScheduleModel;
}

function makeMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    setHeader: (k: string, v: string) => {
      headers[k.toLowerCase()] = v;
    },
    status: (code: number) => {
      statusCode = code;
      return res;
    },
    json: (payload: unknown) => {
      body = payload;
      return res;
    }
  };
  return {
    res,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body as Record<string, unknown>;
    },
    headers
  };
}

describe('smartSchedule local ML engine', () => {
  const model = compileModel(loadRawModel());

  it('normalizes numbers, URLs, and whitespace identically to Python training', () => {
    expect(normalizeTaskTitle('Buy  2  apples https://example.com!')).toBe('buy num apples');
    expect(normalizeTaskTitle('  Clean   Room  ')).toBe('clean room');
    expect(normalizeTaskTitle('')).toBe('');
  });

  it('matches Python exported model predictions for core real-world tasks', () => {
    const groceries = predictWithCompiledModel(model, 'Buy groceries', 'ms-latte-v1');
    expect(groceries.modelId).toBe('ms-latte-v1');
    expect(groceries.tod3.label).toBe('evening');
    expect(groceries.tod3.confidence).toBeGreaterThan(0.6);
    expect(groceries.day.label).toBe('weekend');
    expect(groceries.loc.label).toBe('public');
    expect(groceries.isConfident).toBe(true);

    const meeting = predictWithCompiledModel(model, 'Team standup meeting');
    expect(meeting.day.label).toBe('weekday');
    expect(meeting.day.confidence).toBeGreaterThan(0.85);
    expect(meeting.loc.label).toBe('work');
    expect(meeting.isConfident).toBe(true);

    const clean = predictWithCompiledModel(model, 'Clean room');
    expect(clean.tod3.label).toBe('morning');
    expect(clean.day.label).toBe('weekend');
    expect(clean.loc.label).toBe('home');
    expect(clean.isConfident).toBe(true);
  });

  it('stays unsure (triggers Ask AI fallback) for ambiguous tasks', () => {
    const dentist = predictWithCompiledModel(model, 'Call dentist');
    expect(dentist.tod3.confident).toBe(false);
    expect(dentist.day.confident).toBe(false);
    expect(dentist.isConfident).toBe(false);
  });

  it('returns valid probability distributions even for empty or unknown text', () => {
    for (const input of ['', '   ', 'zzzqqqxxx']) {
      const p = predictWithCompiledModel(model, input);
      const todSum =
        p.tod3.probabilities.morning +
        p.tod3.probabilities.afternoon +
        p.tod3.probabilities.evening;
      const daySum = p.day.probabilities.weekday + p.day.probabilities.weekend;
      expect(todSum).toBeCloseTo(1, 5);
      expect(daySum).toBeCloseTo(1, 5);
    }
  });
});

describe('smartSchedule plug-and-play model registry', () => {
  afterEach(() => {
    setActivePredictorOverride(null);
    resetActivePredictorCache();
  });

  it('swaps in any SchedulePredictor implementation seamlessly without touching callers', async () => {
    const fakePredictor: SchedulePredictor = {
      id: 'custom-v2-demo',
      engine: 'mock-mlp',
      predict: () => ({
        modelId: 'custom-v2-demo',
        tod3: {
          label: 'morning',
          confidence: 0.91,
          probabilities: { morning: 0.91, afternoon: 0.05, evening: 0.04 },
          confident: true
        },
        day: {
          label: 'weekday',
          confidence: 0.88,
          probabilities: { weekday: 0.88, weekend: 0.12 },
          confident: true
        },
        loc: {
          label: 'home',
          confidence: 0.7,
          probabilities: { home: 0.7, work: 0.2, public: 0.1 },
          confident: true
        },
        isConfident: true
      })
    };

    setActivePredictorOverride(fakePredictor);
    expect(getActiveModelId()).toBe('custom-v2-demo');
    const pred = await predictLocalSchedule('Anything');
    expect(pred.modelId).toBe('custom-v2-demo');
    expect(pred.tod3.label).toBe('morning');
    expect(pred.isConfident).toBe(true);
  });

  it('rejects incompatible or corrupted JSON models before activation', () => {
    expect(() => validateTfidfModel(null)).toThrow(/JSON object/i);
    expect(() => validateTfidfModel({ version: 99 })).toThrow(/Unsupported TF-IDF model version/i);

    const raw = loadRawModel();
    const badClasses = structuredClone(raw);
    badClasses.heads.tod3.classes = ['morning', 'evening', 'afternoon'];
    expect(() => createTfidfLogregPredictor('bad-order', badClasses)).toThrow(/tod3/i);

    const nanBias = structuredClone(raw);
    nanBias.heads.day.bias = [Number.NaN, 0];
    expect(() => createTfidfLogregPredictor('nan-bias', nanBias)).toThrow(/day/i);

    const badRow = structuredClone(raw);
    badRow.heads.loc.weights = [[0, 0.1]]; // missing class weights
    expect(() => createTfidfLogregPredictor('bad-row', badRow)).toThrow(/loc/i);
  });
});

describe('scheduleMapper', () => {
  it('picks today if weekday slot is still ahead, or next weekday if passed', () => {
    // Wednesday 2026-06-10 at 08:00 AM
    const morningNow = new Date(2026, 5, 10, 8, 0);
    const sameDay = resolveSuggestedDate('weekday', 'afternoon', morningNow);
    expect(sameDay.iso).toBe('2026-06-10');
    expect(sameDay.label).toBe('Today');

    // Wednesday 2026-06-10 at 07:00 PM (past 9 AM slot)
    const nightNow = new Date(2026, 5, 10, 19, 0);
    const nextDay = resolveSuggestedDate('weekday', 'morning', nightNow);
    expect(nextDay.iso).toBe('2026-06-11');
    expect(nextDay.label).toBe('Tomorrow');
  });

  it('advances weekday suggestions across the weekend and weekend suggestions to Saturday', () => {
    // Friday 2026-06-12 at 08:00 PM
    const fridayNight = new Date(2026, 5, 12, 20, 0);
    const nextWeekday = resolveSuggestedDate('weekday', 'morning', fridayNight);
    expect(nextWeekday.iso).toBe('2026-06-15'); // Monday
    expect(nextWeekday.label).toBe('Mon');

    const weekend = buildSuggestedSchedule('weekend', 'morning', fridayNight);
    expect(weekend.schedule).toEqual({
      date: '2026-06-13',
      time: '09:00',
      repeat: 'none'
    });
    expect(weekend.displayLabel).toBe('Tomorrow · 9:00 AM');
  });
});

describe('smartSchedule Gemini fallback backend', () => {
  afterEach(() => {
    clearSmartScheduleCacheForTest();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('validates structured LLM JSON strictly and strips code fences', () => {
    expect(
      parseSmartScheduleJson(
        '```json\n{"timeOfDay":"morning","dayType":"weekday","location":"work","reason":"Best before work starts"}\n```'
      )
    ).toEqual({
      timeOfDay: 'morning',
      dayType: 'weekday',
      location: 'work',
      reason: 'Best before work starts'
    });

    expect(parseSmartScheduleJson('{"timeOfDay":"midnight","dayType":"weekday"}')).toBeNull();
    expect(parseSmartScheduleJson('{"timeOfDay":"morning","dayType":"holiday"}')).toBeNull();
    expect(parseSmartScheduleJson('not json')).toBeNull();
  });

  it('rejects cross-site, GET, invalid dates, empty titles, and caches valid responses', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('OPENAI_API_KEY', '');

    const csrfMock = makeMockRes();
    await smartScheduleHandler(
      { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' }, body: { title: 'Call dentist' } },
      csrfMock.res
    );
    expect(csrfMock.statusCode).toBe(403);

    const getMock = makeMockRes();
    await smartScheduleHandler({ method: 'GET', headers: {} }, getMock.res);
    expect(getMock.statusCode).toBe(405);

    const emptyMock = makeMockRes();
    await smartScheduleHandler({ method: 'POST', headers: {}, body: { title: '   ' } }, emptyMock.res);
    expect(emptyMock.statusCode).toBe(400);

    const badDateMock = makeMockRes();
    await smartScheduleHandler(
      { method: 'POST', headers: {}, body: { title: 'Call dentist', todayIso: 'not-a-date' } },
      badDateMock.res
    );
    expect(badDateMock.statusCode).toBe(400);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    timeOfDay: 'afternoon',
                    dayType: 'weekday',
                    location: 'public',
                    reason: 'Office is open then'
                  })
                }
              ]
            }
          }
        ]
      })
    );

    const first = makeMockRes();
    await smartScheduleHandler(
      { method: 'POST', headers: {}, body: { title: 'Call dentist', todayIso: '2026-06-10', isWeekendToday: false } },
      first.res
    );
    expect(first.statusCode).toBe(200);
    expect(first.body.cached).toBe(false);
    expect(first.body.available).toBe(true);
    expect((first.body.suggestion as Record<string, unknown>).timeOfDay).toBe('afternoon');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Second call hits 24h in-memory cache (0 extra Gemini calls).
    const second = makeMockRes();
    await smartScheduleHandler(
      { method: 'POST', headers: {}, body: { title: '  call   dentist ', todayIso: '2026-06-10', isWeekendToday: false } },
      second.res
    );
    expect(second.statusCode).toBe(200);
    expect(second.body.cached).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('returns available:false cleanly when no AI provider succeeds', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

    const mock = makeMockRes();
    await smartScheduleHandler(
      { method: 'POST', headers: {}, body: { title: 'Call dentist' } },
      mock.res
    );
    expect(mock.statusCode).toBe(200);
    expect(mock.body.ok).toBe(true);
    expect(mock.body.available).toBe(false);
  });
});
