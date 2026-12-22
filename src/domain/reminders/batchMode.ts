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
  { id: 'ctx:bank', label: 'Bank & Bills', pattern: /\b(bank|bill|tax|taxes|invoice|mortgage|rent|1099|w-?2|credit card|apr)\b/i }
];

function signatureOf(ids: Set<string>): string {
  return Array.from(ids).sort().join('|');
}

/**
 * Returns ALL qualifying active reminder batches (>= 2 items), deduped when a
 * place cluster and category cluster contain the exact same reminders.
 * Sorted by size (desc), preferring specific place/action clusters on ties.
 */
export function getBatchClusters(reminders: readonly ReminderItem[]): BatchCluster[] {
  const active = reminders.filter((r) => !r.completed);
  if (active.length < 2) return [];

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

  candidates.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.kind !== b.kind) return a.kind === 'place' ? -1 : 1;
    return a.label.localeCompare(b.label);
  });

  // Dedupe exact same sets (prefer place label which was sorted first).
  const seen = new Set<string>();
  const unique: BatchCluster[] = [];
  for (const c of candidates) {
    const sig = signatureOf(c.matchedIds);
    if (seen.has(sig)) continue;
    seen.add(sig);
    unique.push(c);
  }

  return unique;
}

export function getBestBatchCluster(reminders: readonly ReminderItem[]): BatchCluster | null {
  return getBatchClusters(reminders)[0] ?? null;
}
