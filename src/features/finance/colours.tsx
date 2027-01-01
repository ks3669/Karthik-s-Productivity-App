import type { Category } from '../../domain/finance/types';

/** What a line can be called in a chart. A payment to a card whose own lines are not here has a name, but is no category. */
type Kind = Category | 'Credit card';
type Hue = 'green' | 'orange' | 'teal' | 'pink' | 'purple' | 'yellow' | 'blue' | 'gray';

/**
 * Which colour each category has: the one that means the same in Reminders and Calendar. Those of one colour are a family,
 * and every next one is a little lighter. Red is left out, because there it says "Urgent".
 */
export const FAMILIES: ReadonlyArray<readonly [Hue, readonly Kind[]]> = [
  ['green', ['Housing', 'Bills & Utilities', 'Home']],
  ['orange', ['Groceries', 'Shopping', 'Restaurants']],
  ['teal', ['Transport', 'Travel']],
  ['pink', ['Health', 'Personal Care & Fitness', 'Pets', 'Charity & Gifts']],
  ['purple', ['Entertainment', 'Education', 'Subscriptions']],
  ['yellow', ['Insurance', 'Loans & Debt', 'Fees & Interest', 'Government & Taxes']],
  ['blue', ['Income', 'Services']],
  ['gray', ['Cash & ATM', 'Credit card', 'Transfer', 'Unclear']]
];

/** What `finance.css` makes a colour from. */
export interface Ink {
  'data-hue': Hue;
  'data-step': number;
}

const INKS = new Map<Kind, Ink>(FAMILIES.flatMap(([hue, all]) => all.map((one, step) => [one, { 'data-hue': hue, 'data-step': step }] as const)));
const GRAY: Ink = { 'data-hue': 'gray', 'data-step': 0 };

/** For whatever is drawn in the colour of a category. 'Everything else' and what has no category are grey. */
export const inkOf = (category: Kind | undefined): Ink => (category && INKS.get(category)) ?? GRAY;

/** The small dot in front of the name of a category. The name always stands beside it, so nobody needs the colour. */
export const KindDot = ({ category }: { category: Kind | undefined }) => <i className="dot" {...inkOf(category)} aria-hidden="true" />;
