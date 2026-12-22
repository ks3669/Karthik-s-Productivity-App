import { REMINDER_CATEGORY_LABELS, type ReminderCategory, type ReminderItem } from './types';

export interface BatchCluster {
  id: string;
  label: string;
  kind: 'place' | 'category';
  matchedIds: Set<string>;
  count: number;
}

const CONTEXT_GROUPS: Array<{ id: string; label: string; pattern: RegExp }> = [
  { id: 'ctx:pharmacy', label: 'Pharmacy', pattern: /\b(walgreens|cvs|pharmacy|rx|prescription|rite aid)\b/i },
  { id: 'ctx:grocery', label: 'Grocery Run', pattern: /\b(grocery|groceries|costco|target|walmart|trader joe|whole foods|aldi|kroger)\b/i },
  { id: 'ctx:mail', label: 'Post & Returns', pattern: /\b(post office|ups|fedex|usps|mail |return |drop off|package)\b/i },
  { id: 'ctx:calls', label: 'Quick Calls', pattern: /\b(call |phone |ring )\b/i },
  { id: 'ctx:bank', label: 'Bank & Bills', pattern: /\b(bank|bill|tax|taxes|invoice|mortgage|rent|1099|w-?2)\b/i }
];

/**
 * Finds the highest-value group of active reminders the user can knock out together.
 * 100% deterministic and offline (reuses existing titles & local categories; $0 cost).
 */
export function getBestBatchCluster(reminders: readonly ReminderItem[]): BatchCluster | null {
  const active = reminders.filter((r) => !r.completed);
  if (active.length < 2) return null;

  const candidates: BatchCluster[] = [];

  for (const group of CONTEXT_GROUPS) {
    const ids = new Set<string>();
    for (const rem of active) {
      if (group.pattern.test(rem.title)) ids.add(rem.id);
    }
    if (ids.size >= 2) {
      candidates.push({
        id: group.id,
        label: group.label,
        kind: 'place',
        matchedIds: ids,
        count: ids.size
      });
    }
  }

  const byCategory = new Map<ReminderCategory, Set<string>>();
  for (const rem of active) {
    if (!rem.category) continue;
    let set = byCategory.get(rem.category);
    if (!set) {
      set = new Set();
      byCategory.set(rem.category, set);
    }
    set.add(rem.id);
  }
  for (const [cat, ids] of byCategory) {
    if (ids.size >= 2) {
      candidates.push({
        id: `cat:${cat}`,
        label: REMINDER_CATEGORY_LABELS[cat],
        kind: 'category',
        matchedIds: ids,
        count: ids.size
      });
    }
  }

  if (candidates.length === 0) return null;

  // Prefer specific place/action clusters slightly over broad categories when tied or close.
  candidates.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.kind !== b.kind) return a.kind === 'place' ? -1 : 1;
    return a.label.localeCompare(b.label);
  });

  return candidates[0];
}
