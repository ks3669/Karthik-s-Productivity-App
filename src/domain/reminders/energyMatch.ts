import { isReminderOverdue, thingsToDo } from './overdue';
import { REMINDER_CATEGORY_LABELS, type ReminderCategory, type ReminderItem } from './types';

export type EnergyWindow = 'morning' | 'afternoon' | 'evening' | 'night';

export const MIN_ENERGY_SAMPLES = 5;

const WINDOW_LABELS: Record<EnergyWindow, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Night'
};

export function getEnergyWindow(hour: number): EnergyWindow {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h <= 11) return 'morning';
  if (h >= 12 && h <= 16) return 'afternoon';
  if (h >= 17 && h <= 21) return 'evening';
  return 'night';
}

export function getEnergyWindowLabel(window: EnergyWindow): string {
  return WINDOW_LABELS[window];
}

export interface EnergyProfile {
  sampleCount: number;
  byWindow: Record<EnergyWindow, Partial<Record<ReminderCategory, number>>>;
  windowTotals: Record<EnergyWindow, number>;
  categoryTotals: Partial<Record<ReminderCategory, number>>;
}

export interface EnergyMatchResult {
  window: EnergyWindow;
  windowLabel: string;
  topCategories: ReminderCategory[];
  topLabels: string[];
  sampleCount: number;
  windowSampleCount: number;
  matchedIds: Set<string>;
  matchedReminders: ReminderItem[];
}

/**
 * Learns which reminder categories a user actually completes in each time-of-day
 * window using real `completedAt` timestamps (zero cloud requests, zero ML overhead).
 */
export function buildEnergyProfile(reminders: ReminderItem[]): EnergyProfile {
  const byWindow: Record<EnergyWindow, Partial<Record<ReminderCategory, number>>> = {
    morning: {},
    afternoon: {},
    evening: {},
    night: {}
  };
  const windowTotals: Record<EnergyWindow, number> = {
    morning: 0,
    afternoon: 0,
    evening: 0,
    night: 0
  };
  const categoryTotals: Partial<Record<ReminderCategory, number>> = {};
  let sampleCount = 0;

  for (const rem of reminders) {
    if (!rem.completed || !rem.completedAt || !rem.category) continue;
    const d = new Date(rem.completedAt);
    if (Number.isNaN(d.getTime())) continue;
    const win = getEnergyWindow(d.getHours());
    byWindow[win][rem.category] = (byWindow[win][rem.category] ?? 0) + 1;
    windowTotals[win] += 1;
    categoryTotals[rem.category] = (categoryTotals[rem.category] ?? 0) + 1;
    sampleCount += 1;
  }

  return { sampleCount, byWindow, windowTotals, categoryTotals };
}

function rankCategoriesForWindow(
  profile: EnergyProfile,
  window: EnergyWindow,
  maxCategories = 2
): ReminderCategory[] {
  const winCounts = profile.byWindow[window];
  const entries = Object.entries(winCounts) as Array<[ReminderCategory, number]>;
  if (entries.length === 0) return [];

  // Score by count + affinity share (how strongly this category prefers this window).
  const scored = entries
    .map(([category, count]) => {
      const catTotal = profile.categoryTotals[category] ?? count;
      const affinity = catTotal > 0 ? count / catTotal : 0;
      return { category, count, score: count * (0.5 + affinity) };
    })
    .sort((a, b) => b.score - a.score || b.count - a.count || a.category.localeCompare(b.category));

  return scored.slice(0, maxCategories).map((e) => e.category);
}

/**
 * Suggests active reminders whose category matches what this user genuinely finishes
 * best during the current time window. Returns null until enough real history exists.
 */
export function getEnergyMatches(
  reminders: ReminderItem[],
  now: Date = new Date(),
  limit = 4
): EnergyMatchResult | null {
  const profile = buildEnergyProfile(reminders);
  if (profile.sampleCount < MIN_ENERGY_SAMPLES) return null;

  const window = getEnergyWindow(now.getHours());
  const windowSampleCount = profile.windowTotals[window];
  if (windowSampleCount < 2) return null;

  const topCategories = rankCategoriesForWindow(profile, window, 2);
  if (topCategories.length === 0) return null;

  const catRank = new Map<ReminderCategory, number>();
  topCategories.forEach((cat, idx) => catRank.set(cat, idx));

  const fitting = thingsToDo(reminders).filter((rem) => rem.category && catRank.has(rem.category));
  // Asked once for each of them, because sorting compares every one many times.
  const late = new Set(fitting.filter((rem) => isReminderOverdue(rem, now)));
  const candidates = fitting
    .sort((a, b) => {
      const aRank = catRank.get(a.category!) ?? 99;
      const bRank = catRank.get(b.category!) ?? 99;
      if (aRank !== bRank) return aRank - bRank;
      const aUrg = a.tag === 'Urgent' ? 0 : a.tag === 'Today' ? 1 : 2;
      const bUrg = b.tag === 'Urgent' ? 0 : b.tag === 'Today' ? 1 : 2;
      if (aUrg !== bUrg) return aUrg - bUrg;
      const aOver = late.has(a) ? 0 : 1;
      const bOver = late.has(b) ? 0 : 1;
      if (aOver !== bOver) return aOver - bOver;
      return (a.createdAt ?? 0) - (b.createdAt ?? 0);
    })
    .slice(0, Math.max(1, limit));

  return {
    window,
    windowLabel: getEnergyWindowLabel(window),
    topCategories,
    topLabels: topCategories.map((c) => REMINDER_CATEGORY_LABELS[c]),
    sampleCount: profile.sampleCount,
    windowSampleCount,
    matchedIds: new Set(candidates.map((r) => r.id)),
    matchedReminders: candidates
  };
}
