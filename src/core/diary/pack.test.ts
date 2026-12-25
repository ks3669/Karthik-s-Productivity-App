import { deflateSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { cleanDiaryDetails, type DiaryAction } from '../../domain/diary/actions';
import { planChange, taskFacts } from '../../domain/diary/facts';
import type { ReminderItem } from '../../domain/reminders/types';
import { countDiary, joinDiary, packDiary, unpackDiary, type DiaryEntry, type DiaryPart, type DiaryVisit } from './pack';

const START = Date.UTC(2027, 0, 5, 14);
const visit = (id: string, more: Partial<DiaryVisit> = {}): DiaryVisit =>
  ({ id, skew: 0, touch: false, wide: true, installed: false, ...more });
const line = (n: number, more: Partial<DiaryEntry> = {}): DiaryEntry =>
  ({ n, at: START + n * 1000, zone: -360, action: 'task.done', ...more });
/** Always the same "random" numbers. */
function dice(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
}

describe('a pack', () => {
  it('gives back every line as it was', () => {
    const parts: DiaryPart[] = [
      { visit: visit('v1', { skew: -5000, touch: true }), entries: [
        line(1, { action: 'app.open', details: { screen: 'home', open: 12, overdue: 3 } }),
        line(2, { item: 't1', details: { late: -45, due: '2027-01-05T09:30', category: 'health', done: false } }),
        line(3, { item: 't2', details: { late: 0, due: '2027-01-06', category: 'work', done: true } }),
        // The clock was set back, and the person flew to another time zone.
        line(4, { item: 't1', at: START - 3_600_000, zone: 60 }),
        line(9, { action: 'screen.open', zone: 60, details: { screen: 'notes', before: 'home', seconds: 12 } })
      ] },
      { visit: visit('v2'), entries: [line(501, { item: 't1', zone: 330 })] }
    ];
    expect(unpackDiary(packDiary(parts))).toEqual(parts);
    expect(countDiary(parts)).toBe(6);
  });

  it('gives back made-up visits of every size, to a tenth of a second', () => {
    const next = dice(3);
    const some = <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)];
    const parts = Array.from({ length: 40 }, (_, v): DiaryPart => ({
      visit: visit(`v${v}`),
      entries: Array.from({ length: Math.floor(next() * 30) }, (_, i) => line(i * 2 + 1, {
        at: Math.floor(START + v * 1e6 + next() * 1e6),
        ...(next() < 0.7 ? { item: `t${Math.floor(next() * 9)}` } : {}),
        ...(next() < 0.8 ? { details: { ...(next() < 0.5 ? { late: Math.floor(next() * 1e6 - 5e5) } : {}),
          category: some(['work', 'home', 'none']), again: next() < 0.5 } } : {})
      }))
    }));
    const tenths = parts.map((part) => ({ ...part, entries: part.entries.map((one) => ({ ...one, at: Math.floor(one.at / 100) * 100 })) }));
    expect(unpackDiary(packDiary(parts))).toEqual(tenths);
    expect(unpackDiary(packDiary([]))).toEqual([]);
  });

  it('says no to a pack from a newer app instead of reading it wrongly', () => {
    expect(() => unpackDiary(deflateSync(strToU8('{"v":2}')))).toThrow('newer version');
  });
});

describe('putting packs together', () => {
  it('keeps the order of each visit, and the order of the visits', () => {
    const joined = joinDiary([
      { visit: visit('late'), entries: [line(1, { at: START + 9e6 })] },
      { visit: visit('early'), entries: [line(3), line(4)] },
      { visit: visit('early'), entries: [line(1), line(2, { at: START - 5e6 })] },
      // Its clock was a day ahead, and the database knew.
      { visit: visit('wrong clock', { skew: -86_400_000 }), entries: [line(1, { at: START + 86_400_000 + 5e6 })] },
      { visit: visit('empty'), entries: [] }
    ]);
    expect(joined.map(({ visit: { id }, entries }) => [id, entries.map(({ n }) => n)]))
      .toEqual([['early', [1, 2, 3, 4]], ['wrong clock', [1]], ['late', [1]]]);
  });

  it('keeps a line once that came twice', () => {
    const parts = [{ visit: visit('v1'), entries: [line(1), line(2)] }, { visit: visit('v1'), entries: [line(1), line(2), line(3)] }];
    expect(joinDiary(parts)).toEqual([{ visit: visit('v1'), entries: [line(1), line(2), line(3)] }]);
  });
});

it('takes very little room, with the full facts of a task in each line', () => {
  const next = dice(7);
  const some = <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)];
  const hex = (length: number) => Array.from({ length }, () => some([...'0123456789abcdef'])).join('');
  const newId = () => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
  const day = (at: number) => new Date(at).toISOString().slice(0, 10);
  let now = START;
  const newTask = (): ReminderItem => ({
    id: newId(), title: 'word '.repeat(1 + next() * 7), tag: some(['General', 'Today', 'Urgent']), completed: false, createdAt: now,
    category: some(['work', 'home', 'finance', 'health', null]), subReminders: [],
    schedule: next() < 0.2 ? null : { date: day(now + next() * 5e8), time: some([null, '09:00', '13:30', '18:15']), repeat: 'none' }
  });
  const tasks = Array.from({ length: 30 }, newTask);
  // A month: six visits a day, 25 lines each.
  const month = Array.from({ length: 180 }, (): DiaryPart => {
    now += 4 * 3_600_000 + next() * 1e6;
    return { visit: visit(newId()), entries: Array.from({ length: 25 }, (_, i) => {
      now += next() * next() * 60_000;
      const at = new Date(now);
      const place = Math.floor(next() * tasks.length);
      const task = tasks[place];
      const [action, details] = ((): [DiaryAction, object] => {
        if (next() < 0.3) return ['screen.open', { screen: some(['home', 'reminder', 'notes']), before: 'home', seconds: next() * 200 }];
        if (next() < 0.6) {
          const later = { date: day(now + next() * 4e8), time: task.schedule?.time ?? null, repeat: 'none' as const };
          const change = planChange(task.schedule, later);
          task.schedule = later;
          task.postponeCount = (task.postponeCount ?? 0) + 1;
          return ['task.plan', { ...taskFacts(task, tasks, at), ...change, from: 'list', seconds: next() * 30 }];
        }
        tasks[place] = newTask();
        return ['task.done', { ...taskFacts(task, tasks, at), from: 'list' }];
      })();
      return line(i + 1, { at: now, action, ...(action === 'screen.open' ? {} : { item: task.id }), details: cleanDiaryDetails(details) });
    }) };
  });
  const lines = countDiary(month);
  const perLine = (bytes: number) => bytes / lines;
  // 100 people with 150 lines a day are 5.5 million lines a year, so each byte is 5.5 MB of the free 500.
  expect(perLine(packDiary(month).length)).toBeLessThan(20);
  expect(perLine(month.reduce((sum, part) => sum + packDiary([part]).length, 0))).toBeLessThan(50);
  expect(perLine(JSON.stringify(month).length)).toBeGreaterThan(200);
});
