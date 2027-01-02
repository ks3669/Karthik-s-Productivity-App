import type { Cents, Rhythm } from '../types';
import { dayOf, monthOf, monthPlus, onDay } from './days';

/** One payment, with its day as a number. */
export interface Event { day: number; amount: Cents; row: number }

interface Step {
  rhythm: Rhythm;
  days?: number;
  months?: number;
  /** So many days a weekend, a holiday or a slow bank moves a payment. */
  slack: number;
}
export const STEPS: readonly Step[] = [
  { rhythm: 'weekly', days: 7, slack: 1 },
  { rhythm: 'every two weeks', days: 14, slack: 3 },
  { rhythm: 'monthly', months: 1, slack: 3 },
  { rhythm: 'every three months', months: 3, slack: 5 },
  { rhythm: 'yearly', months: 12, slack: 5 }
];

/** The day that lies so many periods away. */
export function away(day: number, step: Step, periods: number): number {
  if (step.days) return day + periods * step.days;
  const from = dayOf(day);
  return onDay(monthPlus(monthOf(from), periods * (step.months ?? 1)), +from.slice(8, 10));
}

/** Payments that follow each other in one rhythm. */
export interface Chain {
  step: Step;
  events: Event[];
  /** How many periods lie between the first one and each of them. */
  at: number[];
  /** Periods without a payment. */
  missed: number;
}

/** Walks back from one payment to the one a period earlier, as long as there is one. */
function chainBack(events: readonly Event[], from: number, step: Step): Chain {
  let current = events[from]!;
  const found = [current];
  const back = [0];
  let missed = 0;
  let index = from - 1;
  for (let going = true; going;) {
    going = false;
    for (let periods = 1; periods <= 2 && !going; periods++) {
      const target = away(current.day, step, -periods);
      while (index >= 0 && events[index]!.day > target + step.slack) index--;
      let best: Event | undefined;
      let bestAt = index;
      for (let look = index; look >= 0 && events[look]!.day >= target - step.slack; look--) {
        const event = events[look]!;
        const far = (one: Event) => Math.abs(one.day - target) + (one.amount === current.amount ? 0 : 4);
        if (!best || far(event) < far(best)) [best, bestAt] = [event, look];
      }
      if (!best) continue;
      missed += periods - 1;
      back.push((back[back.length - 1] ?? 0) + periods);
      found.push(best);
      [current, index, going] = [best, bestAt - 1, true];
    }
  }
  const whole = back[back.length - 1] ?? 0;
  return { step, events: found.reverse(), at: back.reverse().map(one => whole - one), missed };
}

/** The longest chain that ends with one of the last three payments. */
export function longestChain(events: readonly Event[], step: Step): Chain | null {
  let best: Chain | null = null;
  for (let from = events.length - 1; from >= 0 && from >= events.length - 3; from--) {
    const chain = chainBack(events, from, step);
    if (!best || chain.events.length > best.events.length) best = chain;
  }
  return best;
}

export interface Evenness {
  /** The most days that one payment lies away from the plan. */
  off: number;
  /** The day the plan has for the one after the last. */
  next: number;
}

/** Days between a payment and its plan. A plan on a weekend is also kept on the Monday after it and the Friday before. */
function daysOff(day: number, planned: number): number {
  const off = Math.abs(day - planned);
  // day 0 was a Thursday, so 2 is a Saturday and 3 a Sunday
  const weekday = ((planned % 7) + 7) % 7;
  if (weekday === 2) return Math.min(off, Math.abs(day - planned - 2), Math.abs(day - planned + 1));
  if (weekday === 3) return Math.min(off, Math.abs(day - planned - 1), Math.abs(day - planned + 2));
  return off;
}

/** Compares a chain with a plan that starts from each of its payments, and keeps the plan that fits best. */
function evenByPlan(chain: Chain): Evenness {
  let best: Evenness & { sum: number } = { off: Infinity, next: 0, sum: Infinity };
  const last = chain.at[chain.at.length - 1] ?? 0;
  const tried = new Set<string>();
  chain.events.forEach((from, index) => {
    const start = chain.at[index] ?? 0;
    const name = chain.step.days ? String(from.day - start * chain.step.days) : `${dayOf(from.day).slice(8)}`;
    if (tried.has(name) || tried.size > 12) return;
    tried.add(name);
    let [off, sum] = [0, 0];
    chain.events.forEach((event, other) => {
      const days = daysOff(event.day, away(from.day, chain.step, (chain.at[other] ?? 0) - start));
      off = Math.max(off, days);
      sum += days;
    });
    if (off < best.off || (off === best.off && sum < best.sum)) best = { off, sum, next: away(from.day, chain.step, last + 1 - start) };
  });
  return best;
}

/** Some charges come every 28 or 30 days, whatever the month is called. */
function evenByDays(chain: Chain): Evenness | null {
  const [first, last] = [chain.events[0]!, chain.events[chain.events.length - 1]!];
  const periods = chain.at[chain.at.length - 1] ?? 0;
  if (chain.step.months !== 1 || periods < 2) return null;
  const every = Math.round((last.day - first.day) / periods);
  const off = Math.max(...chain.events.map((event, index) => Math.abs(event.day - first.day - (chain.at[index] ?? 0) * every)));
  return { off, next: last.day + every };
}

/** A salary on the 15th and on the last day of the month is no rhythm of 14 days, but it is just as even. */
function evenTwiceAMonth(chain: Chain): Evenness | null {
  if (chain.step.days !== 14 || chain.events.length < 4) return null;
  const last = chain.events[chain.events.length - 1]!;
  const dates = [...new Set(chain.events.slice(-8).map(event => +dayOf(event.day).slice(8, 10)))];
  let best: Evenness | null = null;
  for (const one of dates) for (const two of dates) {
    if (two - one < 12 || two - one > 18) continue;
    const planned = (day: number): number[] => [-1, 0, 1].flatMap(more => {
      const month = monthPlus(monthOf(dayOf(day)), more);
      return [onDay(month, one), onDay(month, two)];
    });
    const off = Math.max(...chain.events.map(event => Math.min(...planned(event.day).map(day => daysOff(event.day, day)))));
    const next = planned(last.day).find(day => day > last.day + 7) ?? last.day + 15;
    if (!best || off < best.off) best = { off, next };
  }
  return best;
}

/** How well a chain keeps its days, and when the next payment is due. */
export function evenness(chain: Chain): Evenness {
  const plans = [evenByPlan(chain), evenByDays(chain), evenTwiceAMonth(chain)].filter((plan): plan is Evenness => !!plan);
  // the usual plan stays, unless another one is clearly closer to the days
  return plans.reduce((best, plan) => (plan.off + 1 < best.off ? plan : best));
}

/** The first planned day that is not over yet. It can be a few days ago, as long as the payment may only be late. */
export function rollOn(next: number, step: Step, today: number): number {
  let [day, periods] = [next, 0];
  while (day + step.slack < today && periods < 600) day = away(next, step, ++periods);
  return day;
}

/** How long to wait after the planned day before a series counts as over: a good part of its period. */
export const PATIENCE: Readonly<Record<Rhythm, number>> = {
  weekly: 8, 'every two weeks': 9, monthly: 10, 'every three months': 20, yearly: 30
};
