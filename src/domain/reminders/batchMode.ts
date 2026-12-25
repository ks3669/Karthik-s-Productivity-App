import { thingsToDo } from './overdue';
import { REMINDER_CATEGORY_LABELS, type ReminderCategory, type ReminderItem } from './types';

export interface BatchCluster {
  id: string;
  label: string;
  kind: 'place' | 'category' | 'fuzzy' | 'semantic';
  matchedIds: Set<string>;
  count: number;
}

export interface BatchClusterOptions {
  /** Optional on-device Déjà Vu embeddings keyed by reminder id (100% local, zero cloud). */
  semanticVectors?: ReadonlyMap<string, ArrayLike<number>>;
  /** Cosine similarity threshold for semantic vector grouping (default 0.72). */
  semanticThreshold?: number;
}

const CONTEXT_GROUPS: Array<{ id: string; label: string; pattern: RegExp }> = [
  { id: 'ctx:pharmacy', label: 'Pharmacy', pattern: /\b(walgreens|cvs|pharmacy|rx|prescription|rite aid)\b/i },
  { id: 'ctx:grocery', label: 'Grocery Run', pattern: /\b(grocery|groceries|costco|target|walmart|trader joe|whole foods|aldi|kroger)\b/i },
  { id: 'ctx:mail', label: 'Post & Returns', pattern: /\b(post office|ups|fedex|usps|mail |return |drop off|package)\b/i },
  { id: 'ctx:calls', label: 'Quick Calls', pattern: /\b(call |phone |ring )\b/i },
  { id: 'ctx:bank', label: 'Bank & Bills', pattern: /\b(bank|bill|tax|taxes|invoice|mortgage|rent|1099|w-?2|credit card|apr)\b/i }
];

const KIND_PRIORITY: Record<BatchCluster['kind'], number> = {
  place: 0,
  category: 1,
  fuzzy: 2,
  semantic: 3
};

const FUZZY_STOPWORDS = new Set([
  'about', 'above', 'after', 'again', 'also', 'always', 'around', 'back', 'been',
  'before', 'build', 'calls', 'check', 'close', 'could', 'days', 'does', 'done',
  'down', 'each', 'even', 'every', 'find', 'first', 'form', 'from', 'general',
  'give', 'good', 'great', 'have', 'here', 'home', 'into', 'just', 'keep', 'last',
  'later', 'like', 'list', 'look', 'made', 'make', 'many', 'meet', 'month', 'more',
  'most', 'move', 'much', 'must', 'need', 'next', 'note', 'notes', 'only', 'open',
  'other', 'outline', 'over', 'part', 'pick', 'plan', 'please', 'read', 'reminder',
  'reminders', 'review', 'right', 'same', 'save', 'send', 'should', 'some', 'soon',
  'start', 'still', 'stuff', 'such', 'take', 'task', 'tasks', 'than', 'that',
  'their', 'them', 'then', 'there', 'these', 'they', 'thing', 'things', 'this',
  'time', 'today', 'tomorrow', 'under', 'update', 'urgent', 'very', 'want', 'week',
  'weekly', 'well', 'were', 'what', 'when', 'where', 'which', 'while', 'will',
  'with', 'work', 'would', 'write', 'year', 'your', 'download', 'focus', 'sprint'
]);

function isSubset(sub: Set<string>, sup: Set<string>): boolean {
  if (sub.size > sup.size) return false;
  for (const id of sub) {
    if (!sup.has(id)) return false;
  }
  return true;
}

function titleCase(word: string): string {
  if (!word) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function extractFuzzyTokens(title: string): string[] {
  const raw = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/);
  const unique = new Set<string>();
  for (const tok of raw) {
    if (tok.length < 4 || /^\d+$/.test(tok) || FUZZY_STOPWORDS.has(tok)) continue;
    unique.add(tok);
  }
  return Array.from(unique);
}

/**
 * Bounded Levenshtein distance: returns true when `a` and `b` are within `maxDist` edits.
 */
function levenshteinWithin(a: string, b: string, maxDist: number): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return false;
  if (Math.min(la, lb) <= 4 && a[0] !== b[0]) return false;

  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j += 1) prev[j] = j;

  for (let i = 1; i <= la; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return false;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb] <= maxDist;
}

function areTokensFuzzyMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const minLen = Math.min(a.length, b.length);
  if (minLen < 4) return false;
  // Simple plural/prefix match for shared roots (e.g. "report" <-> "reports", "gift" <-> "gifts")
  if (Math.abs(a.length - b.length) === 1 && (a.startsWith(b) || b.startsWith(a))) return true;
  const maxDist = minLen >= 7 ? 2 : 1;
  return levenshteinWithin(a, b, maxDist);
}

function cosineSim(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const len = Math.min(a.length, b.length);
  if (len === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA <= 0 || normB <= 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function buildFuzzyKeywordClusters(active: readonly ReminderItem[]): BatchCluster[] {
  const tokenDocs = active.map((rem) => ({
    id: rem.id,
    tokens: extractFuzzyTokens(rem.title)
  }));

  // Count canonical tokens to pick natural labels and skip overly generic words in large lists.
  const vocabFreq = new Map<string, number>();
  for (const doc of tokenDocs) {
    for (const tok of doc.tokens) {
      vocabFreq.set(tok, (vocabFreq.get(tok) ?? 0) + 1);
    }
  }

  const maxAllowed = active.length >= 10 ? Math.floor(active.length * 0.6) : active.length;
  const vocab = Array.from(vocabFreq.keys())
    .filter((tok) => (vocabFreq.get(tok) ?? 0) <= maxAllowed)
    .sort((a, b) => (vocabFreq.get(b) ?? 0) - (vocabFreq.get(a) ?? 0) || b.length - a.length || a.localeCompare(b));

  // Group near-duplicate vocabulary words (typos, plurals) under the most frequent canonical spelling.
  const assigned = new Set<string>();
  const clusters: BatchCluster[] = [];

  for (const anchor of vocab) {
    if (assigned.has(anchor)) continue;
    const family = [anchor];
    for (const other of vocab) {
      if (other === anchor || assigned.has(other)) continue;
      if (areTokensFuzzyMatch(anchor, other)) {
        family.push(other);
      }
    }

    const ids = new Set<string>();
    for (const doc of tokenDocs) {
      if (doc.tokens.some((tok) => family.includes(tok))) {
        ids.add(doc.id);
      }
    }

    if (ids.size >= 2) {
      for (const word of family) assigned.add(word);
      clusters.push({
        id: `fuzzy:${anchor}`,
        label: `“${titleCase(anchor)}”`,
        kind: 'fuzzy',
        matchedIds: ids,
        count: ids.size
      });
    }
  }

  return clusters;
}

function buildSemanticClusters(
  active: readonly ReminderItem[],
  vectors: ReadonlyMap<string, ArrayLike<number>>,
  threshold: number
): BatchCluster[] {
  const embedded = active.filter((rem) => vectors.has(rem.id));
  if (embedded.length < 2) return [];

  // Disjoint-set (union-find) merges reminders whose on-device Déjà Vu embeddings are close.
  const parent = embedded.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < embedded.length; i += 1) {
    const vecA = vectors.get(embedded[i].id)!;
    for (let j = i + 1; j < embedded.length; j += 1) {
      const vecB = vectors.get(embedded[j].id)!;
      if (cosineSim(vecA, vecB) >= threshold) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, ReminderItem[]>();
  for (let i = 0; i < embedded.length; i += 1) {
    const root = find(i);
    const list = groups.get(root) ?? [];
    list.push(embedded[i]);
    groups.set(root, list);
  }

  const clusters: BatchCluster[] = [];
  for (const items of groups.values()) {
    if (items.length < 2) continue;
    const ids = new Set(items.map((r) => r.id));

    // Pick a crisp label: shared meaningful word if any, otherwise short phrase from shortest title.
    const counts = new Map<string, number>();
    for (const item of items) {
      for (const tok of extractFuzzyTokens(item.title)) {
        counts.set(tok, (counts.get(tok) ?? 0) + 1);
      }
    }
    const shared = Array.from(counts.entries())
      .filter(([, n]) => n >= 2)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];

    const fallbackWords = items
      .slice()
      .sort((a, b) => a.title.length - b.title.length)[0]
      .title.trim()
      .split(/\s+/)
      .slice(0, 2)
      .join(' ');

    const label = shared ? `Similar: ${titleCase(shared)}` : `Similar: ${fallbackWords}`;
    const sortedIds = Array.from(ids).sort();
    clusters.push({
      id: `sem:${sortedIds[0]}`,
      label,
      kind: 'semantic',
      matchedIds: ids,
      count: ids.size
    });
  }

  return clusters;
}

/**
 * Returns ALL qualifying active reminder batches (>= 2 items), combining:
 * 1) Place/action context regexes (`Pharmacy`, `Quick Calls`, `Bank & Bills`, etc.)
 * 2) Local category groups
 * 3) Fuzzy shared-word matching (literal repeated words & typos; 100% offline, $0)
 * 4) Optional on-device Déjà Vu semantic vectors (no extra inference, $0)
 *
 * Deduped when two clusters contain the exact same reminders, preferring:
 * `place` > `category` > `fuzzy` > `semantic`.
 */
export function getBatchClusters(
  reminders: readonly ReminderItem[],
  options: BatchClusterOptions = {}
): BatchCluster[] {
  const active = thingsToDo(reminders);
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
        // One this version does not know, from another device for example, keeps its own word.
        label: REMINDER_CATEGORY_LABELS[cat] ?? cat,
        kind: 'category',
        matchedIds: ids,
        count: ids.size
      });
    }
  }

  candidates.push(...buildFuzzyKeywordClusters(active));

  if (options.semanticVectors && options.semanticVectors.size >= 2) {
    candidates.push(
      ...buildSemanticClusters(active, options.semanticVectors, options.semanticThreshold ?? 0.72)
    );
  }

  candidates.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (KIND_PRIORITY[a.kind] !== KIND_PRIORITY[b.kind]) {
      return KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind];
    }
    return a.label.localeCompare(b.label);
  });

  // Dedupe exact same reminder sets AND drop noisy fuzzy/semantic subsets already
  // completely covered by a larger kept cluster (e.g. `2 Similar: Call` inside `3 Quick Calls`).
  const unique: BatchCluster[] = [];
  for (const c of candidates) {
    const exactDup = unique.some(
      (kept) => kept.count === c.count && isSubset(c.matchedIds, kept.matchedIds)
    );
    if (exactDup) continue;
    if (
      (c.kind === 'fuzzy' || c.kind === 'semantic') &&
      unique.some((kept) => isSubset(c.matchedIds, kept.matchedIds))
    ) {
      continue;
    }
    unique.push(c);
  }

  return unique;
}

export function getBestBatchCluster(
  reminders: readonly ReminderItem[],
  options: BatchClusterOptions = {}
): BatchCluster | null {
  return getBatchClusters(reminders, options)[0] ?? null;
}
