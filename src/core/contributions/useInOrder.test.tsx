// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useInOrder } from './useInOrder';

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => vi.unstubAllGlobals());

/** Who may write, and how often another device changed that. */
type Rights = Record<string, { mayWrite: boolean; elsewhere: number }>;
/** The same numbers for the same seed, so that a story can be told again. */
const dice = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;

/**
 * One story: somebody gives and takes rights on a slow connection and loads the list again in between, while
 * another device changes the same rights. The server does a change some time before its answer is here, and it
 * reads a list some time before that is here.
 */
async function play(seed: number) {
  const roll = dice(seed);
  const pick = <T,>(all: T[]) => all[Math.floor(roll() * all.length)];
  const story: string[] = [];
  let rights: Rights = { ann: { mayWrite: true, elsewhere: 0 }, ben: { mayWrite: true, elsewhere: 0 } };
  let screen = rights;
  let lists = 0;
  let newest = 0;
  let asked: { read?: Rights; comes(): void }[] = [];
  let change: { isDone?: boolean; does(): void; ends(isGood: boolean): void } | undefined;
  /** What has to be true at the end: the last press on a list that knew of every change from elsewhere. */
  const wishes = new Map<string, boolean>();
  const through: string[] = [];
  const count = { presses: 0, repeated: 0, told: 0 };

  let line!: ReturnType<typeof useInOrder>;
  const look = () => new Promise<void>((resolve) => {
    const ticket = ++newest;
    const list: (typeof asked)[number] = { comes() {
      if (ticket === newest) {
        screen = list.read!;
        lists += 1;
        line.newListCame();
      }
      resolve();
    } };
    asked.push(list);
  });
  const Line = () => {
    line = useInOrder(look, (news) => news.forEach(({ at }) => {
      count.told += 1;
      wishes.delete(at);
    }));
    return null;
  };

  function press(at: string) {
    const mayWrite = !screen[at].mayWrite;
    const name = String(mayWrite);
    const words = `${at} ${mayWrite} on list ${lists}`;
    if (screen[at].elsewhere === rights[at].elsewhere) wishes.set(at, mayWrite);
    else wishes.delete(at);
    count.presses += 1;
    if (line.onTheirWay.filter((one) => one.at === at).at(-1)?.name === name) count.repeated += 1;
    void line.add({ at, name, send: () => new Promise<void>((good, bad) => {
      expect(change, 'two at once').toBeUndefined();
      change = {
        does: () => { rights = { ...rights, [at]: { ...rights[at], mayWrite } }; },
        ends(isGood) {
          change = undefined;
          if (!isGood) return bad(new Error('refused'));
          through.push(words);
          good();
        }
      };
    }) });
  }

  const steps: Record<string, (at: string) => void> = {
    press,
    refresh: () => void (asked.length || look()),
    elsewhere(at) {
      rights = { ...rights, [at]: { mayWrite: !rights[at].mayWrite, elsewhere: rights[at].elsewhere + 1 } };
      wishes.delete(at);
    },
    change() {
      if (change?.isDone) return change.ends(roll() < 0.9);
      change?.does();
      if (change) change.isDone = true;
    },
    list() {
      const list = asked.length ? pick(asked) : undefined;
      if (!list?.read) return void (list && (list.read = rights));
      asked = asked.filter((one) => one !== list);
      list.comes();
    }
  };
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Line />));
  for (let n = 0; n < 60 || change || asked.length; n += 1) {
    const what = pick(n < 60 ? ['press', 'press', 'refresh', 'elsewhere', 'change', 'change', 'list', 'list'] : ['change', 'list']);
    const at = pick(['ann', 'ben']);
    story.push(`${what} ${at}`);
    await act(async () => steps[what](at));
  }
  await act(async () => root.unmount());
  const ignored = count.presses - through.length - count.told;
  return { rights, wishes, through, ignored, again: count.repeated - ignored, story: `seed ${seed}: ${story.join(', ')}` };
}

it('leaves everybody with the right that was pressed last, and does nothing twice for one list', async () => {
  let [ignored, again] = [0, 0];
  for (let seed = 1; seed <= 200; seed += 1) {
    const one = await play(seed);
    for (const [at, mayWrite] of one.wishes) expect(one.rights[at].mayWrite, `${at} in ${one.story}`).toBe(mayWrite);
    expect(new Set(one.through).size, one.story).toBe(one.through.length);
    ignored += one.ignored;
    again += one.again;
  }
  // The stories have both: the same press that is no second wish, and the same press that is one.
  expect(ignored).toBeGreaterThan(100);
  expect(again).toBeGreaterThan(100);
});
