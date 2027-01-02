/**
 * The words of the Finance section. Everything here is plain data, so it can be saved, tested and exported as it is.
 *
 * Money is always counted in cents as a whole number: $12.34 is 1234. Sums of decimals drift (0.1 + 0.2 is not 0.3),
 * sums of whole cents never do. Below zero is money that left the account, above zero is money that came in.
 */
export type Cents = number;

/** A day as the calendar writes it: '2026-12-31'. */
export type Day = string;

/**
 * The kinds of spending and income. `Unclear` means: nobody can tell from the line, so we say nothing.
 * The model that reads the lines and the list of companies know them only by their place here. So each of the first 24
 * keeps its place, and a new one comes at the end.
 */
export const CATEGORIES = [
  'Groceries', 'Restaurants', 'Shopping', 'Home', 'Transport', 'Travel', 'Entertainment', 'Subscriptions',
  'Bills & Utilities', 'Housing', 'Health', 'Insurance', 'Personal Care & Fitness', 'Education', 'Pets',
  'Charity & Gifts', 'Government & Taxes', 'Services', 'Fees & Interest', 'Loans & Debt', 'Cash & ATM',
  'Transfer', 'Income', 'Unclear', 'Immigration'
] as const;
export type Category = (typeof CATEGORIES)[number];

/**
 * What a chart can show as one kind of spending. 'Credit card' is no category of a line: it is a payment to a card whose own
 * lines are not here, so nobody knows what was bought with it.
 */
export type Kind = Category | 'Credit card';

/**
 * Who said what a line is. Only `model` gets the pink stars.
 *  - `you`: the person chose it. Nothing ever overrules that.
 *  - `list`: the company stands in our list and no model had a hand in it. Nothing says this today.
 *  - `rule`: a line the bank writes itself, like 'MONTHLY SERVICE FEE'.
 *  - `model`: one of our models read the line. It can be wrong, so it is only an offer.
 */
export type SaidBy = 'you' | 'list' | 'rule' | 'model';

/** One line of a statement, as the file has it. Nothing is worked out yet. */
export interface StatementLine {
  date: Day;
  /** The bank's own words, unchanged. */
  description: string;
  amount: Cents;
  /** A second text of the file, if it has one (memo, note, details). */
  memo?: string;
  checkNumber?: string;
  /** What the bank says was left in the account after this line. */
  balance?: Cents;
  /** The bank's own number for this line (FITID in a QFX file). Two lines with the same one are the same line. */
  bankId?: string;
}

export type AccountKind = 'checking' | 'savings' | 'card' | 'other';

/** What a file says about itself. All of it is a guess the person can change before saving. */
export interface FileAccount {
  bank?: string;
  name?: string;
  kind?: AccountKind;
  /** The last digits of the account number, never more than four. */
  lastDigits?: string;
}

/** A file after reading. `lines` are sorted by day, oldest first. */
export interface StatementFile {
  /** For the person: 'Chase card, CSV'. */
  format: string;
  account: FileAccount;
  lines: StatementLine[];
  /** Rows of the file that are no line of the statement, with the reason in simple words. */
  skipped: Array<{ row: number; why: string }>;
}

/** A file that could not be read, with words the person can act on. */
export interface FileProblem {
  problem: string;
}

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  lastDigits?: string;
}

/** One file that was taken in. Removing it removes its lines. */
export interface ImportRecord {
  id: string;
  accountId: string;
  fileName: string;
  /** When it was taken in, in milliseconds. */
  at: number;
  lines: number;
  from: Day;
  to: Day;
  /** True once the list and the models have read its lines. One without it is read the next time Finance is open. */
  read?: boolean;
  /** Which guesser read them (`GUESSER_VERSION`). Missing when it was one from before they were counted. */
  readBy?: number;
}

/**
 * What somebody can say is fine about a line: that it was taken twice, that it is high, its new price, that it is a new charge
 * that comes back, or a fee of the bank. It is saved, so a word never changes, and `read/backup.ts` has to know each of them.
 */
export type Fine = 'duplicate' | 'unusual' | 'price' | 'new' | 'fee';

/** A saved line: what the bank wrote, plus what was worked out and what the person added. */
export interface Transaction extends StatementLine {
  id: string;
  accountId: string;
  importId: string;
  /** Other imports that had this line as well, in the order they came. It goes only with the last of them. */
  alsoIn?: string[];
  /** The company as people call it: 'Netflix'. Empty when nobody knows. */
  company?: string;
  companyBy?: SaidBy;
  category?: Category;
  categoryBy?: SaidBy;
  /** What the person wrote about it. */
  note?: string;
  /** A note of the Notes page that belongs to it. */
  noteId?: string;
  /** What the person looked at and said is fine, so it is not asked again. */
  fine?: Fine[];
}

/** What the person taught the app: every line of this merchant is this company and category. */
export interface OwnRule {
  /** `merchantKey` of the lines it counts for. */
  key: string;
  company?: string;
  category?: Category;
  at: number;
}

/** What the person decided about a charge that comes back: the reminder made for it, or 'do not offer again'. */
export interface SeriesMark {
  /** `merchantKey` of the series. */
  key: string;
  reminderId?: string;
  quiet?: boolean;
}

/** Everything Finance saves. It stays on the device. */
export interface FinanceData {
  version: 1;
  accounts: Account[];
  imports: ImportRecord[];
  rows: Transaction[];
  rules: OwnRule[];
  series: SeriesMark[];
}

export const EMPTY_FINANCE: FinanceData = { version: 1, accounts: [], imports: [], rows: [], rules: [], series: [] };

/** What the list, the rules and the models say about one line. Any part can be missing. */
export interface Guess {
  company?: string;
  companyBy?: Exclude<SaidBy, 'you'>;
  category?: Category;
  categoryBy?: Exclude<SaidBy, 'you'>;
}

export type Rhythm = 'weekly' | 'every two weeks' | 'monthly' | 'every three months' | 'yearly';

/** A charge or an income that comes back: rent, a subscription, a salary. */
export interface Series {
  /** `merchantKey` of its lines. */
  key: string;
  /** For the person: 'Netflix'. */
  name: string;
  rhythm: Rhythm;
  /** The usual amount. Below zero is money out. */
  amount: Cents;
  /** True when the amount is not the same every time, like a power bill. */
  varies: boolean;
  category?: Category;
  /** Ids of its lines, oldest first. */
  rowIds: string[];
  last: Day;
  /** The day the next one is expected. */
  next: Day;
  /** False when there are only two so far, or the days are uneven: then it is offered more quietly. */
  sure: boolean;
}

/** Lines that look like the same payment taken twice. */
export interface DoubleCharge {
  rowIds: string[];
  /** In simple words: 'Same amount at the same shop on the same day'. */
  why: string;
}

/** A payment much higher than what this merchant or category usually takes. */
export interface HighPayment {
  rowId: string;
  /** What is usual there. */
  usual: Cents;
}

/** One month: what came in, what went out (as a positive number) and what is left of the two. */
export interface ThisMonth {
  month: string;
  in: Cents;
  out: Cents;
  left: Cents;
}

/** One category of spending. `share` is its part of all spending of the month, from 0 to 1. */
export interface Slice {
  label: string;
  /** Missing for 'Everything else' and for lines without a category. */
  category?: Kind;
  amount: Cents;
  share: number;
}

/** One recurring charge of a month. `amount` is a positive number. */
export interface FixedCost {
  key: string;
  name: string;
  amount: Cents;
  /** The day it was taken this month, or is expected. */
  day: Day;
  /** True when it was really taken already, false when it is only expected. */
  taken: boolean;
  varies: boolean;
}

/** How much time the page shows: the chosen month alone, or the 3, 6 or 12 months that end with it. */
export type Period = 'month' | '3m' | '6m' | 'year';

/** The time the page shows, and the same length of time right before it, to compare with. */
export interface Stretch {
  period: Period;
  /** The months it covers, oldest first: ['2026-10', '2026-11', '2026-12']. */
  months: string[];
  /** Its first and its last day. The last day can lie after today. */
  from: Day;
  to: Day;
  before: { months: string[]; from: Day; to: Day };
}

/** One side by side of money: what came in, what went out, what is left of it. `left` can be below zero. */
export interface InOut {
  in: Cents;
  out: Cents;
  left: Cents;
}

/**
 * The three numbers on top of the page. `before` is missing when the two times cannot be compared: when the time before has
 * no line, when an account only begins later, when one ends too early, and when the stretch is still going on.
 */
export interface StretchSum extends InOut {
  before?: InOut;
}

/** Chart 'Where it went': one category of spending with the companies inside it, all biggest first. */
export interface Part {
  label: string;
  /** Missing for 'Everything else' and for lines without a category. */
  category?: Kind;
  amount: Cents;
  /** Its part of all that went out in the stretch, from 0 to 1. */
  share: number;
  /** How many payments. Money that came back is no payment, but it is taken off the amount. */
  count: number;
  inside: PartInside[];
}

/** One company inside a category, or 'Everything else' of it (then without a key). */
export interface PartInside {
  label: string;
  /** The merchant key that `keyOf` gives, to lead to its lines. */
  key?: string;
  amount: Cents;
  /** Its part of the category, from 0 to 1. */
  share: number;
  count: number;
}

/** Chart 'In and out': one week (Monday to Sunday, but never a day outside of the stretch) or one month of the stretch. */
export interface Step extends InOut {
  from: Day;
  to: Day;
  /** True when the step is a whole month, false when it is a week. */
  isMonth: boolean;
}

/** What the line of 'Over time' follows. */
export type Follow = 'out' | 'in' | 'left';

/** Chart 'Over time': the running sum up to and with one day, and the same for the time before. */
export interface RunningDay {
  day: Day;
  /** Missing for the days that have not come yet. */
  total?: Cents;
  /**
   * As far into the time before as this day is into the stretch. Missing when that time cannot be compared, and once the
   * stretch is over, also when the numbers on top have no time before.
   */
  before?: Cents;
  /** What this day alone changed. */
  added: Cents;
}

/** Chart 'Money flow': one end of the flow. */
export interface FlowEnd {
  label: string;
  amount: Cents;
  /**
   * 'source' is money that came in, 'use' is spending, 'left' is what stays when more came in than went out, and
   * 'from before' fills the gap when more went out than came in.
   */
  kind: 'source' | 'use' | 'left' | 'from before';
  /** For a use: its category, as in `Part`. For a source only when a whole category is one: more came back in it than was spent. */
  category?: Kind;
  /** For a source: what tells it from the others. Mostly the merchant key that `keyOf` gives. */
  key?: string;
}

/** Both sides add up to `total`. */
export interface Flow {
  total: Cents;
  sources: FlowEnd[];
  uses: FlowEnd[];
}

/** Chart 'Day by day': one day. `level` goes from 0, nothing went out, to 4, more than half of the biggest day of the stretch. */
export interface DaySquare {
  day: Day;
  /** Below zero when more came back on this day than went out. The level is 0 then. */
  out: Cents;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}
