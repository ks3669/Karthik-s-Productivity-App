import { onAccountLeft } from '../storage/scope';

/** So long the calendar still shows what was planned elsewhere, for example with the bell in a note. */
const FRESH_MS = 60_000;

let planned: { id: string; day: string; at: number } | null = null;

/** A reminder got its day on another page. The calendar turns to it and lights it when it is opened soon after that. */
export function rememberPlanned(id: string, day: string): void {
  planned = { id, day, at: Date.now() };
}

export function plannedJustNow(): { id: string; day: string } | null {
  return planned && Date.now() - planned.at < FRESH_MS ? { id: planned.id, day: planned.day } : null;
}

/** It was seen, so the next look at the calendar is a usual one. */
export function forgetPlanned(): void {
  planned = null;
}
onAccountLeft(forgetPlanned);
