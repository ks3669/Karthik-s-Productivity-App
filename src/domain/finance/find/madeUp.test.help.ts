import type { Category, Transaction } from '../types';
import { dayOf, monthOf, monthPlus, numberOf, onDay } from './days';

/** Made-up accounts for the tests. The same seed always gives the same account, and no name in it is a real person. */
export function dice(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const whole = (from: number, to: number): number => from + Math.floor(next() * (to - from + 1));
  const bell = (): number => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, whole, bell, pick: <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)]!, chance: (part: number) => next() < part };
}
export type Dice = ReturnType<typeof dice>;

let count = 0;
export function line(date: string, description: string, amount: number, category?: Category, more: Partial<Transaction> = {}): Transaction {
  return { id: `r${++count}`, accountId: 'a', importId: 'i', date, description, amount, ...(category ? { category, categoryBy: 'list' as const } : {}), ...more };
}

/** Saturday and Sunday move to Monday, as banks do it. Now and then a holiday takes one more day. */
export function booked(day: number, roll: Dice): number {
  const weekday = (day + 4) % 7;
  const moved = day + (weekday === 6 ? 2 : weekday === 0 ? 1 : 0);
  return roll.chance(0.04) ? moved + 1 : moved;
}

export interface Planned { name: string; out: boolean; rowIds: string[]; over: boolean }
export interface MadeUp { rows: Transaction[]; planned: Planned[]; doubled: string[][]; high: string[] }

const near = (roll: Dice, usual: number, spread: number): number => Math.max(100, Math.round(usual * Math.exp(roll.bell() * spread)));

/** A busy life: bills, subscriptions, a salary, and shops where somebody goes again and again. */
export function madeUpAccount(seed: number, from: string, to: string, options: { visits?: number; known?: number } = {}): MadeUp {
  const roll = dice(seed);
  const [first, last] = [numberOf(from), numberOf(to)];
  const rows: Transaction[] = [];
  const planned: Planned[] = [];
  const known = options.known ?? 1;
  const add = (day: number, description: string, amount: number, category: Category): Transaction => {
    const row = line(dayOf(day), description, amount, roll.chance(known) ? category : undefined);
    if (day >= first && day <= last) rows.push(row);
    return row;
  };
  const series = (name: string, category: Category, dates: number[], amountOf: (index: number) => number, endsEarly = false): void => {
    const until = endsEarly ? first + Math.floor((last - first) * 0.5) : last;
    const rowIds = dates.filter(day => day >= first && day <= until).map((day, index) => add(day, name, amountOf(index), category).id);
    planned.push({ name, out: amountOf(0) < 0, rowIds, over: endsEarly });
  };
  const monthly = (dayInMonth: number, every = 1): number[] => {
    const dates: number[] = [];
    for (let month = monthOf(from); month <= monthOf(to); month = monthPlus(month, every)) dates.push(booked(onDay(month, dayInMonth), roll));
    return dates;
  };
  const stepped = (every: number): number[] => Array.from({ length: Math.ceil((last - first) / every) + 1 }, (_, index) => first + (5 - ((first + 4) % 7) + 7) % 7 + index * every);
  const fixed = (cents: number) => () => cents;

  series('BROOKSIDE APTS WEB PMTS', 'Housing', monthly(1), index => (index < 14 ? -145000 : -152500));
  series('NETFLIX.COM 866-579-7172 CA', 'Subscriptions', monthly(roll.whole(2, 28)), index => (index < 9 ? -1549 : -1799));
  series('SPOTIFY USA 877-7781161 NY', 'Subscriptions', monthly(roll.whole(2, 28)), fixed(-1199), true);
  series('PLANET FIT CLUB FEES', 'Personal Care & Fitness', monthly(17), fixed(-2499));
  series('STATE FARM INSURANCE 800-956-6310 IL', 'Insurance', monthly(roll.whole(2, 28)), fixed(-11840));
  series('CITY POWER AND LIGHT UTIL PYMT', 'Bills & Utilities', monthly(roll.whole(5, 25)), index => -near(roll, 9500 + 3500 * Math.cos(index), 0.12));
  series('T-MOBILE*AUTO PAY 800-937-8997 WA', 'Bills & Utilities', monthly(roll.whole(2, 28)), () => -8500 - roll.whole(0, 3) * 125);
  series('WATER DISTRICT UTIL PYMT', 'Bills & Utilities', monthly(20, 3), () => -near(roll, 7000, 0.15));
  series('NAMEHAVEN DOMAINS', 'Subscriptions', monthly(9, 12), fixed(-1998));
  series('ACME ROBOTICS DES:PAYROLL ID:123 INDN:JANE DOE CO ID:123456 PPD', 'Income', stepped(14), () => 231450 + (roll.chance(0.3) ? roll.whole(-9000, 9000) : 0));

  // habits: groceries every Saturday, lunch at the same price, fuel for a round amount, a haircut every few weeks
  const visits = options.visits ?? 1;
  const saturdays = stepped(7).map(day => day + 1);
  for (const day of saturdays) add(day, `H-E-B #${roll.whole(100, 700)} AUSTIN TX`, -near(roll, 11000, 0.35), 'Groceries');
  for (const day of saturdays) if (roll.chance(0.6)) add(day + 1, `SHELL OIL 5744421${roll.whole(1000, 9999)} AUSTIN TX`, -roll.pick([3000, 4000, 4000, 4000, 5000]), 'Transport');
  for (let day = first + 12; day < last; day += roll.whole(25, 45)) add(day, 'SQ *CORNER BARBER AUSTIN TX', -roll.pick([3500, 3500, 4000]), 'Personal Care & Fitness');
  const places: Array<[string, Category, number, number]> = [
    ['TST* THE SALTY ANCHOR', 'Restaurants', 3200, 0.5], ['CHIPOTLE 1234 AUSTIN TX', 'Restaurants', 1285, 0.15], ['TARGET 00012345 AUSTIN TX', 'Shopping', 4200, 0.8],
    ['AMZN Mktp US*2X3AB45C0 Amzn.com/bill WA', 'Shopping', 2900, 0.9], ['UBER *TRIP HELP.UBER.COM CA', 'Transport', 1900, 0.5],
    ['CVS/PHARMACY #01234 AUSTIN TX', 'Health', 1800, 0.7], ['THE HOME DEPOT 6543 AUSTIN TX', 'Home', 5200, 1], ['WALMART SUPERCENTER 4321 AUSTIN TX', 'Shopping', 6100, 0.6],
    ['PETCO 2233 AUSTIN TX', 'Pets', 4500, 0.4], ['AMC 9876 AUSTIN TX', 'Entertainment', 2800, 0.3], ['BLUE KETTLE COFFEE AUSTIN TX', 'Restaurants', 575, 0.05]
  ];
  for (const [name, category, usual, spread] of places) {
    const often = roll.whole(8, 45) / 365 * visits * (name.startsWith('BLUE') ? 4 : 1);
    for (let day = first; day <= last; day++) {
      if (!roll.chance(Math.min(0.9, often))) continue;
      const amount = name.startsWith('CHIPOTLE') ? roll.pick([1085, 1285, 1285, 1445]) : name.startsWith('BLUE') ? roll.pick([525, 575, 575]) : near(roll, usual, spread);
      add(day, name, -amount, category);
    }
  }
  // the long tail: places where somebody was only a few times, at prices that repeat
  const placesEver = 20 + Math.round((last - first) / 365 * 45);
  for (let place = 0; place < placesEver; place++) {
    const name = `${roll.pick(['GOLDEN', 'COPPER', 'NORTH', 'LITTLE', 'RIVER', 'SILVER', 'OLD', 'HAPPY', 'TWIN', 'GREEN'])} ${roll.pick(['SPOON', 'LANTERN', 'ANCHOR', 'BARREL', 'OAK', 'MILL', 'GATE', 'FOX', 'STONE', 'HARBOR'])} ${roll.pick(['CO', 'SHOP', 'HOUSE', 'STUDIO', 'WORKS'])}`;
    const category = roll.pick(['Restaurants', 'Restaurants', 'Shopping', 'Entertainment', 'Health', 'Services', 'Home', 'Personal Care & Fitness', 'Charity & Gifts', 'Unclear'] as const);
    const prices = [roll.whole(5, 90) * 100 + 99, roll.whole(5, 90) * 100];
    for (let visit = roll.whole(1, 5); visit > 0; visit--) add(roll.whole(first, last), `${name} AUSTIN TX`, -roll.pick(prices), category);
  }
  // right although it is a lot: flights, a hotel, two tickets for one flight
  for (let year = 0; year <= (last - first) / 365; year++) {
    const day = first + year * 365 + roll.whole(60, 300);
    const fare = -near(roll, 38000, 0.4);
    add(day, 'UNITED 0162345678901 UNITED.COM TX', fare, 'Travel');
    add(day, 'UNITED 0162345678902 UNITED.COM TX', fare, 'Travel');
    add(day + 30, 'MARRIOTT DENVER CO', -near(roll, 64000, 0.5), 'Travel');
  }
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { rows, planned, doubled: [], high: [] };
}
