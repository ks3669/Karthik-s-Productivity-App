import { openDB, type IDBPDatabase } from 'idb';
import { getActiveDek, isVaultLockedForUser, subscribeE2eeState } from '../../../core/crypto/e2eeSession';
import { clearScopePersonalMemory } from '../../../core/storage/dejaVuCleanup';
import { PERSONAL_MEMORY_DB } from '../../../core/storage/keys';
import { openRows, rowName, sealRow } from '../../../core/storage/sealedRows';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import type {
  CategoryFeedbackAction,
  ReminderCategory,
  ReminderItem
} from '../../../domain/reminders/types';
import { embedLocalText, getCachedLocalEmbedding, isBgeOptedIn } from '../engines/bgeEngine';
import { cosineSimilarity, hashEmbeddingText } from '../../../core/search/similarity';

export type PersonalFeedbackAction = CategoryFeedbackAction;

export interface StoredPersonalMemory {
  key: string;
  scopeId: string;
  textHash: string;
  vector: Float32Array;
  category: ReminderCategory | null;
  action: PersonalFeedbackAction;
  updatedAt: number;
}

export type PersonalMemoryResolution =
  | { kind: 'override'; category: ReminderCategory; score: number }
  | { kind: 'suppress'; score: number }
  | { kind: 'none' };

const DB_NAME = PERSONAL_MEMORY_DB.NAME;
const DB_VERSION = PERSONAL_MEMORY_DB.VERSION;
const STORE_NAME = PERSONAL_MEMORY_DB.STORE;
const SCOPE_INDEX = PERSONAL_MEMORY_DB.SCOPE_INDEX;

/**
 * Local IndexedDB capacity (0 Supabase bytes, 0 extra cloud cost).
 * 2,500 float32 384-dim vectors ≈ 3.8 MB on disk max; linear scan runs in ~1 ms.
 */
const MAX_ENTRIES_PER_SCOPE = 2500;
const TOP_K = 5;
const MIN_RETRIEVAL_SIM = 0.78;
const OVERRIDE_SCORE_THRESHOLD = 0.75;
const SUPPRESS_SCORE_THRESHOLD = -0.75;
const RECENCY_HALF_LIFE_MS = 90 * 24 * 60 * 60 * 1000;
const HYDRATE_BATCH_LIMIT = 6;

/**
 * Action weights:
 * - `corrected` (+1.60) and `applied` (+1.00) strongly reinforce a category.
 * - `removed` (-1.20) and `dismissed` (-1.00) immediately suppress that category.
 * - `ignored` (-0.35) is intentionally soft: 1 ignore never blocks V2, while ~3
 *   consistent ignores gently quiet repeated unwanted suggestions.
 */
export const FEEDBACK_ACTION_WEIGHTS: Record<PersonalFeedbackAction, number> = {
  corrected: 1.6,
  applied: 1.0,
  removed: -1.2,
  dismissed: -1.0,
  ignored: -0.35
};

export { clearScopePersonalMemory };

// When a user enables E2EE, keep personal feedback strictly transient in RAM so
// nothing derived from encrypted workspace items touches IndexedDB on disk.
const transient = new Map<string, StoredPersonalMemory>();
subscribeE2eeState(({ userId, status }) => {
  for (const [key, row] of transient) {
    if (row.scopeId !== userId || status !== 'unlocked') transient.delete(key);
  }
});

let dbPromise: Promise<IDBPDatabase> | null = null;

function makeKey(scopeId: string, textHash: string): string {
  return `${scopeId}::${textHash}`;
}

function getDb(): Promise<IDBPDatabase> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex(SCOPE_INDEX, 'scopeId', { unique: false });
        }
      }
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function recencyFactor(updatedAt: number, nowMs: number): number {
  const ageMs = Math.max(0, nowMs - (updatedAt || nowMs));
  return Math.max(0.25, Math.pow(0.5, ageMs / RECENCY_HALF_LIFE_MS));
}

/**
 * Pure Top-K weighted voting over personal local feedback vectors.
 * Prevents one accidental click or typo from overriding consistent preferences,
 * and treats `ignored` softly compared to `removed` / `dismissed` / `corrected`.
 */
export function resolvePersonalCategoryMatch(
  queryVector: ArrayLike<number>,
  memories: readonly Pick<StoredPersonalMemory, 'vector' | 'category' | 'action' | 'updatedAt'>[],
  options: {
    candidateCategory?: ReminderCategory | null;
    nowMs?: number;
  } = {}
): PersonalMemoryResolution {
  if (!queryVector || queryVector.length === 0 || memories.length === 0) {
    return { kind: 'none' };
  }

  const nowMs = options.nowMs ?? Date.now();
  const scored: Array<{
    entry: (typeof memories)[number];
    sim: number;
  }> = [];

  for (const entry of memories) {
    if (!entry.category) continue;
    const sim = cosineSimilarity(queryVector, entry.vector);
    if (sim < MIN_RETRIEVAL_SIM) continue;
    scored.push({ entry, sim });
  }

  if (scored.length === 0) return { kind: 'none' };

  scored.sort((a, b) => b.sim - a.sim || b.entry.updatedAt - a.entry.updatedAt);
  const topK = scored.slice(0, TOP_K);

  const votes = new Map<ReminderCategory, number>();
  const bestPosSim = new Map<ReminderCategory, number>();

  for (const { entry, sim } of topK) {
    const cat = entry.category!;
    const weight = FEEDBACK_ACTION_WEIGHTS[entry.action];
    const decay = recencyFactor(entry.updatedAt, nowMs);
    const contrib = sim * weight * decay;
    votes.set(cat, (votes.get(cat) ?? 0) + contrib);
    if (weight > 0 && sim > (bestPosSim.get(cat) ?? 0)) {
      bestPosSim.set(cat, sim);
    }
  }

  return resolveVotes(votes, bestPosSim, options.candidateCategory);
}

function resolveVotes(
  votes: ReadonlyMap<ReminderCategory, number>,
  bestPosSim: ReadonlyMap<ReminderCategory, number>,
  cand?: ReminderCategory | null
): PersonalMemoryResolution {
  let bestCat: ReminderCategory | null = null;
  let bestScore = -Infinity;
  for (const [cat, score] of votes) {
    if (score > bestScore) {
      bestScore = score;
      bestCat = cat;
    }
  }

  if (bestCat && bestScore >= OVERRIDE_SCORE_THRESHOLD) {
    return {
      kind: 'override',
      category: bestCat,
      score: Math.min(1, bestPosSim.get(bestCat) ?? bestScore)
    };
  }

  if (cand && (votes.get(cand) ?? 0) <= SUPPRESS_SCORE_THRESHOLD) {
    return { kind: 'suppress', score: Math.abs(votes.get(cand) ?? 0) };
  }

  return { kind: 'none' };
}

export async function listPersonalMemories(scopeId: string): Promise<StoredPersonalMemory[]> {
  if (!scopeId || isVaultLockedForUser(scopeId)) return [];
  if (getActiveDek(scopeId)) {
    return [...transient.values()].filter((row) => row.scopeId === scopeId);
  }
  const promise = getDb();
  if (!promise) return [];
  try {
    const db = await promise;
    return openRows<StoredPersonalMemory>(STORE_NAME, scopeId, await db.getAllFromIndex(STORE_NAME, SCOPE_INDEX, scopeId));
  } catch {
    return [];
  }
}

export async function savePersonalMemoryEntry(
  scopeId: string,
  entry: {
    textHash: string;
    vector: ArrayLike<number>;
    category: ReminderCategory | null;
    action: PersonalFeedbackAction;
    updatedAt?: number;
  }
): Promise<void> {
  if (!scopeId || isVaultLockedForUser(scopeId) || !entry.textHash) return;
  const record: StoredPersonalMemory = {
    key: makeKey(scopeId, entry.textHash),
    scopeId,
    textHash: entry.textHash,
    vector: entry.vector instanceof Float32Array ? entry.vector : Float32Array.from(entry.vector),
    category: entry.category,
    action: entry.action,
    updatedAt: entry.updatedAt ?? Date.now()
  };

  if (getActiveDek(scopeId)) {
    transient.set(record.key, record);
    const scoped = [...transient.values()]
      .filter((row) => row.scopeId === scopeId)
      .sort((a, b) => a.updatedAt - b.updatedAt);
    while (scoped.length > MAX_ENTRIES_PER_SCOPE) {
      const oldest = scoped.shift();
      if (oldest) transient.delete(oldest.key);
    }
    return;
  }

  const promise = getDb();
  if (!promise) return;
  try {
    const db = await promise;
    const row = await sealRow(STORE_NAME, record);
    if (!row || getActiveDek(scopeId) || isVaultLockedForUser(scopeId)) return;
    await db.put(STORE_NAME, row);
    if (await db.countFromIndex(STORE_NAME, SCOPE_INDEX, scopeId) > MAX_ENTRIES_PER_SCOPE) {
      const existing = await listPersonalMemories(scopeId);
      existing.sort((a, b) => a.updatedAt - b.updatedAt);
      const excess = existing.slice(0, existing.length - MAX_ENTRIES_PER_SCOPE);
      const names = await Promise.all(excess.map(({ key }) => rowName(STORE_NAME, scopeId, key)));
      const tx = db.transaction(STORE_NAME, 'readwrite');
      for (const name of names) {
        if (name) await tx.store.delete(name);
      }
      await tx.done;
    }
  } catch {
    // Best-effort local memory; ignore quota or private-mode failures.
  }
}

/**
 * Records a local user category choice without storing raw reminder text.
 * Reuses the cached 384-dim embedding when available (zero extra CPU work).
 */
export async function recordPersonalCategoryFeedback(input: {
  title: string;
  category: ReminderCategory | null;
  action: PersonalFeedbackAction;
  updatedAt?: number;
}): Promise<void> {
  const cleanTitle = (input.title || '').trim();
  if (!cleanTitle || !isBgeOptedIn()) return;
  const scopeId = getActiveUserScopeId() || 'guest';
  if (isVaultLockedForUser(scopeId)) return;

  try {
    const cached = getCachedLocalEmbedding(cleanTitle);
    const vector = cached ?? (await embedLocalText(cleanTitle));
    if (!vector || vector.length === 0) return;
    await savePersonalMemoryEntry(scopeId, {
      textHash: hashEmbeddingText(cleanTitle),
      vector,
      category: input.category,
      action: input.action,
      updatedAt: input.updatedAt
    });
  } catch {
    // Never interrupt user actions if local memory fails.
  }
}

function missingMemories(
  reminders: readonly ReminderItem[],
  activeScope: string,
  existing: readonly StoredPersonalMemory[]
) {
  const existingByKey = new Map(existing.map((e) => [e.key, e]));

  const pending: Array<{
    title: string;
    textHash: string;
    category: ReminderCategory;
    action: PersonalFeedbackAction;
    updatedAt: number;
  }> = [];

  for (const rem of reminders) {
    const clean = (rem.title || '').trim();
    if (!clean) continue;
    const fb = rem.categoryFeedback;
    if (!fb?.c || !fb?.s) continue;
    const textHash = hashEmbeddingText(clean);
    const key = makeKey(activeScope, textHash);
    const prev = existingByKey.get(key);
    if (prev && prev.updatedAt >= fb.t && prev.action === fb.s && prev.category === fb.c) {
      continue;
    }
    pending.push({
      title: clean,
      textHash,
      category: fb.c,
      action: fb.s,
      updatedAt: fb.t
    });
    if (pending.length >= HYDRATE_BATCH_LIMIT) break;
  }
  return pending;
}

/**
 * Hybrid cross-device hydration: rebuilds missing local vectors from the tiny
 * (~40-byte) `categoryFeedback` signals synced inside existing ReminderItem rows.
 * Zero vectors ever touch Supabase; strictly RAM-only while an E2EE vault is unlocked.
 */
export async function syncPersonalMemoriesFromReminders(
  reminders: readonly ReminderItem[],
  scopeId?: string
): Promise<number> {
  if (!isBgeOptedIn()) return 0;
  const activeScope = scopeId || getActiveUserScopeId() || 'guest';
  if (!activeScope || isVaultLockedForUser(activeScope)) return 0;

  const existing = await listPersonalMemories(activeScope);
  const pending = missingMemories(reminders, activeScope, existing);

  let hydrated = 0;
  for (const item of pending) {
    if ((getActiveUserScopeId() || 'guest') !== activeScope || isVaultLockedForUser(activeScope)) {
      break;
    }
    const cached = getCachedLocalEmbedding(item.title);
    const vector = cached ?? (await embedLocalText(item.title));
    if (!vector || vector.length === 0) break;
    await savePersonalMemoryEntry(activeScope, {
      textHash: item.textHash,
      vector,
      category: item.category,
      action: item.action,
      updatedAt: item.updatedAt
    });
    hydrated++;
  }
  return hydrated;
}

export function buildPersonalMemoryKey(scopeId: string, textHash: string): string {
  return makeKey(scopeId, textHash);
}
