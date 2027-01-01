/** What saved lines mean together. Pure counting with rules: no model, no clock, nothing leaves the device. */
export { keyOf, kindOfKey, merchantKey, plainName } from './merchant';
export { nameToShare } from './share';
export { everySeries, findSeries } from './series';
export type { KnownSeries } from './series';
export { findDoubles } from './doubles';
export { findHigh } from './high';
export { REST, countedAs, monthSums, sidesOf } from './sums';
export { dayByDay, monthByMonth, monthsOf, thisMonth, whatComesBack, whereItWent } from './charts';
export { daysOf, flowOf, partsOf, runningOf, sidesInStep, sourcesOf, stepsOf, stretchOf, stretchSum } from './period';
export { applyGuesses, markFine, markSeries, teach } from './teach';
export type { Taught } from './teach';
