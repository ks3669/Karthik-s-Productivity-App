export type DejaVuItemKind = 'note' | 'reminder';

export interface DejaVuCandidate {
  kind: DejaVuItemKind;
  itemId: string;
  title: string;
  snippet?: string;
  vector: ArrayLike<number>;
  meta?: {
    completed?: boolean;
    postponeCount?: number;
    completedAt?: number | null;
  };
}

export interface DejaVuMatch {
  kind: DejaVuItemKind;
  itemId: string;
  title: string;
  snippet?: string;
  score: number;
  meta?: DejaVuCandidate['meta'];
}

/**
 * Cosine similarity between two embedding vectors.
 * Returns 0 on mismatched lengths, empty vectors, or zero-norm vectors.
 */
export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const len = Math.min(a.length, b.length);
  if (len === 0 || a.length !== b.length) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const x = a[i];
    const y = b[i];
    if (x === undefined || y === undefined) return 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA <= 0 || normB <= 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Fast deterministic string hash (FNV-1a 32-bit) to skip re-embedding unchanged items.
 */
export function hashEmbeddingText(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/**
 * How alike a search and an item must be before the item is shown. Notes cover
 * several topics, so a right answer scores lower. Short reminders score higher
 * by chance, so they need a stricter limit. Lower values add unrelated results,
 * which searchAccuracy.test.ts counts.
 */
export const SEARCH_LIMITS = {
  minScore: { note: 0.58, reminder: 0.61 },
  /** An item this much less alike than the best one of its kind is left out. */
  maxGap: 0.08,
  /** Search cuts notes and reminders to size itself, so neither crowds out the other. */
  limit: Infinity
};
/** Suggestions nobody asked for, shown while writing a reminder, stay stricter. */
export const SUGGESTION_MIN_SCORE = 0.68;

/**
 * Ranks local semantic matches at or above `minScore`, skipping exact same title/IDs.
 */
export function findDejaVuMatches(
  queryVector: ArrayLike<number>,
  candidates: DejaVuCandidate[],
  options: {
    minScore?: number | Readonly<Record<DejaVuItemKind, number>>;
    maxGap?: number;
    limit?: number;
    excludeIds?: Set<string>;
    queryTitle?: string;
  } = {}
): DejaVuMatch[] {
  const minScore = options.minScore ?? SUGGESTION_MIN_SCORE;
  const maxGap = options.maxGap ?? Infinity;
  const limit = options.limit ?? 2;
  const excludeIds = options.excludeIds;
  const queryTitleLower = (options.queryTitle || '').trim().toLowerCase();

  const matches: DejaVuMatch[] = [];
  for (const item of candidates) {
    if (excludeIds?.has(item.itemId)) continue;
    if (queryTitleLower && item.title.trim().toLowerCase() === queryTitleLower) continue;
    const score = cosineSimilarity(queryVector, item.vector);
    if (score >= (typeof minScore === 'number' ? minScore : minScore[item.kind])) {
      matches.push({
        kind: item.kind,
        itemId: item.itemId,
        title: item.title,
        snippet: item.snippet,
        score,
        meta: item.meta
      });
    }
  }

  matches.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  // The closest of its kind sets the bar, but a finished reminder never hides an open one.
  const closest = (item: DejaVuMatch) => matches.find((other) =>
    other.kind === item.kind && (item.meta?.completed || !other.meta?.completed))!;
  const unique = new Map<string, DejaVuMatch>();
  for (const match of matches) {
    if (match.score < closest(match).score - maxGap) continue;
    const key = match.kind + ':' + match.itemId;
    if (!unique.has(key)) unique.set(key, match);
    if (unique.size >= limit) break;
  }
  return [...unique.values()].slice(0, limit);
}
