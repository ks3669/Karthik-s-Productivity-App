import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
// @ts-expect-error ESM server handler without .d.ts
import smartScheduleHandler, { clearSmartScheduleCacheForTest } from '../../../api/smart-schedule.js';
// @ts-expect-error ESM server helper without .d.ts
import { parseSmartScheduleJson } from '../../../local-notifier/smartSchedule.mjs';
import {
  l2Normalize,
  normalizeForBge,
  scoreEmbedding,
  validateBgeHeads
} from './engines/bgeHeads';
import { isBgeOptedIn, setBgeOptIn, terminateIdleBgeWorker, warmupBgeModel } from './engines/bgeEngine';
import {
  getActiveModelId,
  loadActivePredictor,
  predictLocalSchedule,
  resetActivePredictorCache,
  setActivePredictorOverride
} from './registry';
import {
  buildSuggestedSchedule,
  extractExplicitSchedule,
  resolveSuggestedDate
} from './scheduleMapper';
import type { BgeHeadsArtifact, SchedulePredictor } from './types';

function loadHeads(): BgeHeadsArtifact {
  const headsPath = path.resolve(__dirname, 'models', 'bge-small-heads-v2.json');
  return JSON.parse(readFileSync(headsPath, 'utf-8')) as BgeHeadsArtifact;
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

describe('explicit date/time detection (canonical domain parser)', () => {
  it('parses "Work on home page by 10pm" as 22:00 today (or tomorrow if past 10 PM)', () => {
    const afternoon = new Date(2026, 5, 10, 14, 0); // Wed 2:00 PM
    const res1 = extractExplicitSchedule('Work on home page by 10pm', afternoon);
    expect(res1?.time).toBe('22:00');
    expect(res1?.date).toBe('2026-06-10');
    expect(res1?.displayLabel).toBe('Today · 10:00 PM');

    const lateNight = new Date(2026, 5, 10, 22, 30); // Wed 10:30 PM
    const res2 = extractExplicitSchedule('Work on home page by 10pm', lateNight);
    expect(res2?.time).toBe('22:00');
    expect(res2?.date).toBe('2026-06-11');
    expect(res2?.displayLabel).toBe('Tomorrow · 10:00 PM');
  });

  it('parses weekdays, tonight, this weekend, and relative offsets cleanly', () => {
    const wed = new Date(2026, 5, 10, 10, 0); // Wed Jun 10, 2026
    expect(extractExplicitSchedule('Pay bills tonight', wed)).toMatchObject({
      date: '2026-06-10',
      time: '19:00'
    });
    expect(extractExplicitSchedule('Submit report friday', wed)).toMatchObject({
      date: '2026-06-12',
      time: null
    });
    expect(extractExplicitSchedule('Clean closet this weekend', wed)).toMatchObject({
      date: '2026-06-13',
      time: null
    });
    expect(extractExplicitSchedule('Call mom in 2 hours', wed)).toMatchObject({
      date: '2026-06-10',
      time: '12:00'
    });
    expect(extractExplicitSchedule('Buy groceries', wed)).toBeNull();
  });
});

describe('bgeHeads validator & scorer', () => {
  const heads = loadHeads();

  it('validates the shipped bge-small-heads-v2.json artifact and scores embeddings cleanly', () => {
    expect(() => validateBgeHeads(heads)).not.toThrow();
    expect(heads.dim).toBe(384);
    expect(heads.heads.category.classes).toEqual([
      'work',
      'home',
      'errands',
      'finance',
      'health',
      'study',
      'travel'
    ]);
    expect(heads.heads.day.classes).toEqual(['weekday', 'weekend']);

    const unit = l2Normalize(Array.from({ length: 384 }, (_, i) => (i === 0 ? 3 : 0)));
    expect(unit[0]).toBeCloseTo(1, 5);

    const pred = scoreEmbedding(heads, unit, 'bge-small-v2');
    expect(pred.modelId).toBe('bge-small-v2');
    const catSum = Object.values(pred.category.probabilities).reduce((a, b) => a + b, 0);
    const daySum = pred.day.probabilities.weekday + pred.day.probabilities.weekend;
    expect(catSum).toBeCloseTo(1, 5);
    expect(daySum).toBeCloseTo(1, 5);
  });

  it('loads V2 categories and preserves the existing day classifier', async () => {
    expect(getActiveModelId()).toBe('bge-small-v2');
    expect((await loadActivePredictor()).id).toBe('bge-small-v2');
    expect(heads.heads.category.threshold).toBe(0.7);
    const original = JSON.parse(readFileSync(
      path.resolve(__dirname, 'models', 'bge-small-heads-v1.json'), 'utf-8'
    ));
    expect(heads.heads.day).toEqual(original.heads.day);
  });

  it.each([0.6999, 0.7001])('filters V2 category scores around 70%% (%f)', score => {
    // A zero vector leaves only the biases. Give the other six labels equal weight.
    const fixture = structuredClone(heads);
    fixture.heads.category.bias.fill(0);
    fixture.heads.category.bias[0] = Math.log(6 * score / (1 - score));
    const { category } = scoreEmbedding(fixture, new Float32Array(heads.dim));
    expect(category.confidence).toBeCloseTo(score, 6);
    expect(category.confident).toBe(score >= 0.7);
  });

  it('normalizes text identically to Python training', () => {
    expect(normalizeForBge('Pay 2 bills https://example.com!')).toBe('pay num bills');
  });

  it('rejects incompatible, wrong-dim, reordered, or NaN head artifacts', () => {
    expect(() => validateBgeHeads(null)).toThrow(/JSON object/i);
    expect(() => validateBgeHeads({ version: 99 })).toThrow(/Unsupported BGE heads version/i);

    const badDim = structuredClone(heads);
    badDim.dim = 128;
    expect(() => validateBgeHeads(badDim)).toThrow(/category/i);

    const badOrder = structuredClone(heads);
    badOrder.heads.day.classes = ['weekend', 'weekday'];
    expect(() => validateBgeHeads(badOrder)).toThrow(/day/i);

    const nanBias = structuredClone(heads);
    nanBias.heads.category.bias[0] = Number.NaN;
    expect(() => validateBgeHeads(nanBias)).toThrow(/category/i);
  });
});

describe('plug-and-play model registry', () => {
  afterEach(() => {
    setActivePredictorOverride(null);
    resetActivePredictorCache();
  });

  it('does not persist opt-in when model warmup fails', async () => {
    setBgeOptIn(false);
    // jsdom has no Worker constructor, so warmup fails cleanly.
    await expect(warmupBgeModel()).rejects.toThrow();
    expect(isBgeOptedIn()).toBe(false);
  });

  it('terminates idle BGE worker after 5 minutes to free WASM RAM', async () => {
    vi.useFakeTimers();
    const terminate = vi.fn();
    class FakeWorker {
      private listeners = new Map<string, Array<(ev: { data: unknown }) => void>>();
      addEventListener(type: string, cb: (ev: { data: unknown }) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(cb);
        this.listeners.set(type, list);
      }
      postMessage(msg: { id: number; type: string }) {
        const cbs = this.listeners.get('message') ?? [];
        for (const cb of cbs) cb({ data: { id: msg.id, type: 'ready' } });
      }
      terminate() {
        terminate();
      }
    }
    vi.stubGlobal('Worker', FakeWorker);
    try {
      await warmupBgeModel();
      expect(terminate).not.toHaveBeenCalled();

      // Still alive before idle TTL
      vi.advanceTimersByTime(4 * 60 * 1000);
      expect(terminate).not.toHaveBeenCalled();

      // Terminated after 5 minutes of inactivity
      vi.advanceTimersByTime(60 * 1000 + 10);
      expect(terminate).toHaveBeenCalledTimes(1);
    } finally {
      terminateIdleBgeWorker();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('swaps in any async SchedulePredictor seamlessly without touching callers', async () => {
    const fakePredictor: SchedulePredictor = {
      id: 'bge-v2-mock',
      engine: 'mock-encoder',
      predict: async () => ({
        modelId: 'bge-v2-mock',
        category: {
          label: 'finance',
          confidence: 0.94,
          probabilities: {
            work: 0.01,
            home: 0.01,
            errands: 0.01,
            finance: 0.94,
            health: 0.01,
            study: 0.01,
            travel: 0.01
          },
          confident: true
        },
        day: {
          label: 'weekday',
          confidence: 0.88,
          probabilities: { weekday: 0.88, weekend: 0.12 },
          confident: true
        },
        isConfident: true
      })
    };

    setActivePredictorOverride(fakePredictor);
    expect(getActiveModelId()).toBe('bge-v2-mock');
    const pred = await predictLocalSchedule('Pay rent');
    expect(pred.category.label).toBe('finance');
    expect(pred.day.label).toBe('weekday');
    expect(pred.isConfident).toBe(true);
  });
});

describe('scheduleMapper', () => {
  it('advances weekday suggestions across the weekend and weekend suggestions to Saturday', () => {
    const fridayNight = new Date(2026, 5, 12, 20, 0);
    expect(resolveSuggestedDate('weekday', 'morning', fridayNight).iso).toBe('2026-06-15');
    expect(buildSuggestedSchedule('weekend', 'morning', fridayNight)).toEqual({
      schedule: { date: '2026-06-13', time: '09:00', repeat: 'none' },
      displayLabel: 'Tomorrow · 9:00 AM'
    });
  });
});

describe('smartSchedule Gemini fallback backend', () => {
  afterEach(() => {
    clearSmartScheduleCacheForTest();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('validates structured LLM JSON strictly including category enum', () => {
    expect(
      parseSmartScheduleJson(
        '```json\n{"timeOfDay":"morning","dayType":"weekday","category":"health","reason":"Call clinic early"}\n```'
      )
    ).toEqual({
      timeOfDay: 'morning',
      dayType: 'weekday',
      category: 'health',
      reason: 'Call clinic early'
    });

    expect(
      parseSmartScheduleJson('{"timeOfDay":"afternoon","dayType":"weekend","category":"invalid"}')
    ).toEqual({
      timeOfDay: 'afternoon',
      dayType: 'weekend'
    });

    expect(parseSmartScheduleJson('{"timeOfDay":"midnight","dayType":"weekday"}')).toBeNull();
  });

  it('rejects cross-site, GET, invalid dates, and caches valid responses', async () => {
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
                    category: 'health',
                    reason: 'Clinic is open then'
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
    expect((first.body.suggestion as Record<string, unknown>).category).toBe('health');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const second = makeMockRes();
    await smartScheduleHandler(
      { method: 'POST', headers: {}, body: { title: '  call   dentist ', todayIso: '2026-06-10', isWeekendToday: false } },
      second.res
    );
    expect(second.statusCode).toBe(200);
    expect(second.body.cached).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
