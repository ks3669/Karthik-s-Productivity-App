import type { Category, Kind } from '../../domain/finance/types';

type Hue = 'green' | 'orange' | 'teal' | 'pink' | 'purple' | 'yellow' | 'blue' | 'gray';

/**
 * Which colour each kind of spending has: the one of the same meaning in Reminders and Calendar. Inside a family the
 * kinds differ by strength, and the first is the strongest. Red is left out, because there it says "Urgent".
 */
export const FAMILIES: ReadonlyArray<readonly [Hue, readonly Category[]]> = [
  ['green', ['Housing', 'Bills & Utilities', 'Home']],
  ['orange', ['Groceries', 'Shopping', 'Restaurants']],
  ['teal', ['Transport', 'Travel']],
  ['pink', ['Health', 'Personal Care & Fitness', 'Pets', 'Charity & Gifts']],
  ['purple', ['Entertainment', 'Education', 'Subscriptions']],
  ['yellow', ['Insurance', 'Loans & Debt', 'Fees & Interest', 'Government & Taxes']],
  ['blue', ['Income', 'Services']],
  ['gray', ['Cash & ATM', 'Transfer', 'Unclear']]
];

const PLACES = new Map<Kind, { hue: Hue; step: number }>(FAMILIES.flatMap(([hue, kinds]) => kinds.map((kind, step) => [kind, { hue, step }] as const)));

/** For anything that is drawn in the colour of a category. Without one it is grey. */
export function inkOf(category: Kind | undefined): { 'data-hue': Hue; 'data-step': number } {
  const { hue, step } = (category && PLACES.get(category)) ?? { hue: 'gray' as const, step: 0 };
  return { 'data-hue': hue, 'data-step': step };
}

/** The small dot before the name of a category. The word always stands beside it. */
export const KindDot = ({ category }: { category: Category | undefined }) => <i className="dot" {...inkOf(category)} aria-hidden="true" />;
