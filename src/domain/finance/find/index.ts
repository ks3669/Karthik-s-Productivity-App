/** What saved lines mean together. Pure counting with rules: no model, no clock, nothing leaves the device. */
export { keyOf, kindOfKey, merchantKey, plainName } from './merchant';
export { nameToShare } from './share';
export { everySeries, findSeries } from './series';
export type { KnownSeries } from './series';
export { findDoubles } from './doubles';
export { findHigh } from './high';
export { REST, countedAs, sidesOf } from './sums';
export { monthsOf, thisMonth, whatComesBack, whereItWent } from './charts';
export { daysOf, flowOf, linesBegin, partsOf, runningOf, sidesInStep, sourcesOf, stepsOf, stretchOf, stretchSum } from './period';
export { byAccount, linesFor, lookOf } from './accounts';
export type { AccountSum, OneAccount } from './accounts';
export { applyGuesses, markFine, markSeries, teach } from './teach';
export type { Taught } from './teach';
