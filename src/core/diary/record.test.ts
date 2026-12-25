// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const START = Date.UTC(2027, 0, 5, 20);
let diary: typeof import('./record');
let setActiveUserScopeId: (uid: string | null) => void;
/** What was written, as [account, action, seconds since the start]. */
const lines = () => take.mock.calls.map(([uid, { action, at }]) => [uid, action, (at - START) / 1000]);
const take = vi.fn<(uid: string, line: import('./record').DiaryLine) => void>();
const keeper = { take, settle: vi.fn(async () => undefined) };

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: START });
  ({ setActiveUserScopeId } = await import('../storage/scope'));
  diary = await import('./record');
  setActiveUserScopeId('ann');
});
afterEach(() => {
  setActiveUserScopeId(null);
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('one line', () => {
  it('holds when, what, about what, and the facts', () => {
    diary.setDiaryKeeper(keeper);
    diary.record('task.done', 't1', { category: 'health', late: 12.4, due: null });
    expect(take).toHaveBeenCalledExactlyOnceWith('ann', {
      at: START, zone: -new Date(START).getTimezoneOffset(), action: 'task.done', item: 't1', details: { category: 'health', late: 12 }
    });
    diary.record('command.open');
    expect(take.mock.lastCall![1]).toEqual({ at: START, zone: expect.any(Number), action: 'command.open' });
  });

  it('never holds words of a person', () => {
    diary.setDiaryKeeper(keeper);
    diary.record('task.add', 'Call the doctor about the results', { title: 'Call the doctor', category: 'My health' } as object);
    expect(Object.keys(take.mock.lastCall![1])).toEqual(['at', 'zone', 'action']);
  });

  it('is not written for guests', () => {
    diary.setDiaryKeeper(keeper);
    setActiveUserScopeId(null);
    const timers = vi.getTimerCount();
    diary.record('task.done', 't1');
    diary.recordWhenQuiet('list', () => diary.record('list.filter'));
    expect(vi.getTimerCount()).toBe(timers);
    diary.finishOpenLines('leave');
    expect(take).not.toHaveBeenCalled();
  });

  it('never gets in the way, whatever goes wrong', () => {
    const broken = () => { throw new Error('Something is broken'); };
    diary.setDiaryKeeper({ take: broken, settle: broken });
    expect(() => diary.record('task.done', 't1')).not.toThrow();
    diary.recordWhenQuiet('list', broken);
    diary.onDiaryBreak(broken);
    const other = vi.fn();
    diary.onDiaryBreak(other);
    expect(() => diary.finishOpenLines('hide')).not.toThrow();
    expect(other).toHaveBeenCalledWith('hide');
    const strange = Object.defineProperty({}, 'category', { enumerable: true, get: broken });
    expect(() => diary.record('task.done', 't1', strange)).not.toThrow();
  });
});

describe('before the part that saves lines is there', () => {
  it('keeps them, each for its own account, and hands them over in order', () => {
    diary.record('app.open');
    diary.record('task.done', 't1');
    setActiveUserScopeId('bob');
    diary.record('app.open');
    diary.setDiaryKeeper(keeper);
    diary.record('task.done', 't2');
    expect(lines()).toEqual([['ann', 'app.open', 0], ['ann', 'task.done', 0], ['bob', 'app.open', 0], ['bob', 'task.done', 0]]);
  });

  it('does not collect them without end when it never comes', () => {
    for (let i = 0; i < 2000; i++) diary.record('task.done', `t${i}`);
    diary.setDiaryKeeper(keeper);
    expect(take).toHaveBeenCalledTimes(500);
  });
});

describe('many small steps', () => {
  const typing = (key = 'title') => diary.recordWhenQuiet(key, () => diary.record('task.rename', 't1'));
  beforeEach(() => diary.setDiaryKeeper(keeper));

  it('are one line, with the time of the last step', () => {
    typing();
    vi.advanceTimersByTime(1000);
    typing();
    vi.advanceTimersByTime(1199);
    expect(take).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(lines()).toEqual([['ann', 'task.rename', 1]]);
    vi.runAllTimers();
    expect(take).toHaveBeenCalledTimes(1);
  });

  it('come before the next line, also when that comes at once', () => {
    typing();
    vi.advanceTimersByTime(300);
    diary.recordWhenQuiet('list', () => diary.record('list.filter'));
    vi.advanceTimersByTime(300);
    diary.record('task.done', 't1');
    expect(lines()).toEqual([['ann', 'task.rename', 0], ['ann', 'list.filter', 0.3], ['ann', 'task.done', 0.6]]);
    vi.runAllTimers();
    expect(take).toHaveBeenCalledTimes(3);
  });

  it('stay in the order in which they ended', () => {
    typing('one');
    vi.advanceTimersByTime(100);
    diary.recordWhenQuiet('two', () => diary.record('list.filter'));
    vi.advanceTimersByTime(100);
    typing('one');
    diary.finishOpenLines('leave');
    expect(lines()).toEqual([['ann', 'list.filter', 0.1], ['ann', 'task.rename', 0.2]]);
  });

  it('are dropped when they came to nothing, or when the account changed', () => {
    typing();
    diary.forgetQuiet('title');
    typing('other');
    setActiveUserScopeId('bob');
    vi.runAllTimers();
    diary.record('app.open');
    expect(lines()).toEqual([['bob', 'app.open', expect.any(Number)]]);
  });
});

describe('a press with more to say', () => {
  /** What was written, as [action, details]. */
  const said = () => take.mock.calls.map(([, { action, details }]) => [action, details]);
  beforeEach(() => diary.setDiaryKeeper(keeper));

  it('says it in every line that it leads to, and in none after that', () => {
    const answer = diary.withDetails({ from: 'card', how: 'undo' }, () => {
      diary.record('task.done', 't1', { from: 'list', words: 2 });
      diary.withDetails({ from: 'help' }, () => diary.record('step.add', 't1'));
      return 7;
    });
    diary.record('task.done', 't1', { from: 'list' });
    expect(answer).toBe(7);
    expect(said()).toEqual([
      ['task.done', { from: 'card', how: 'undo', words: 2 }], ['step.add', { from: 'help', how: 'undo' }], ['task.done', { from: 'list' }]
    ]);
  });

  it('is over when it fails, and has nothing to do with a quiet line from before', () => {
    diary.recordWhenQuiet('list', () => diary.record('list.filter'));
    expect(() => diary.withDetails({ from: 'card' }, () => {
      diary.record('task.done', 't1');
      throw new Error('No room');
    })).toThrow('No room');
    diary.record('task.done', 't2');
    expect(said()).toEqual([['list.filter', undefined], ['task.done', { from: 'card' }], ['task.done', undefined]]);
  });

  it('can say it also for what comes a moment later', () => {
    let later = () => {};
    diary.withDetails({ how: 'undo' }, () => { later = diary.keepDetails(() => diary.record('step.add', 't1')); });
    later();
    expect(said()).toEqual([['step.add', { how: 'undo' }]]);
    expect(diary.detailsJustNow()).toEqual({ how: 'undo' });
    vi.advanceTimersByTime(1000);
    expect(diary.detailsJustNow()).toEqual({});
  });

  it('can have the one line for all that it leads to', () => {
    expect(diary.withoutLines(() => {
      diary.record('task.done', 't1');
      return diary.withDetails({ from: 'card' }, () => { diary.record('alert.close', 't1'); return 7; });
    })).toBe(7);
    diary.record('alert.open', 't1');
    expect(said()).toEqual([['alert.open', undefined]]);
  });
});

describe('before someone signs out or locks', () => {
  it('writes what is still open, then saves it', async () => {
    diary.setDiaryKeeper(keeper);
    const order: string[] = [];
    diary.onDiaryBreak((why) => { order.push(why); diary.record('note.close', 'n1'); });
    keeper.settle.mockImplementationOnce(async () => { order.push('saved'); });
    await diary.settleDiary();
    expect(order).toEqual(['close', 'saved']);
    expect(lines()).toEqual([['ann', 'note.close', 0]]);
  });

  it('never holds anyone up for long', async () => {
    await diary.settleDiary(); // Nothing is there yet.
    diary.setDiaryKeeper(keeper);
    const done = vi.fn();
    keeper.settle.mockImplementationOnce(() => new Promise(() => {}));
    void diary.settleDiary().then(done);
    await vi.advanceTimersByTimeAsync(1999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalled();
    keeper.settle.mockRejectedValueOnce(new Error('offline'));
    await expect(diary.settleDiary()).resolves.toBeUndefined();
  });
});
