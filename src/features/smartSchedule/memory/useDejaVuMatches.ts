import { useEffect, useRef, useState } from 'react';
import { localStore } from '../../../core/storage/localStore';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import type { ReminderItem } from '../../../domain/reminders/types';
import { embedLocalText, isBgeOptedIn, subscribeBgeState, type ModelLoadState } from '../engines/bgeEngine';
import {
  buildDejaVuKey,
  listDejaVuVectors,
  pruneDejaVuVectors,
  upsertDejaVuVector
} from './dejaVuStore';
import {
  findDejaVuMatches,
  hashEmbeddingText,
  type DejaVuItemKind,
  type DejaVuMatch
} from './similarity';

const MIN_QUERY_LEN = 5;
const QUERY_DEBOUNCE_MS = 320;
const INDEX_BATCH_LIMIT = 8;

interface MinimalNote {
  id: string;
  title?: string;
  html?: string;
}

interface IndexCandidate {
  kind: DejaVuItemKind;
  itemId: string;
  title: string;
  snippet: string;
  embedText: string;
  textHash: string;
  meta?: DejaVuMatch['meta'];
}

function stripHtmlSnippet(html = '', maxChars = 180): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
}

function buildCandidates(reminders: ReminderItem[], notes: MinimalNote[]): IndexCandidate[] {
  const items: IndexCandidate[] = [];

  if (Array.isArray(notes)) {
    for (const note of notes) {
      const title = (note.title || '').trim();
      if (!note.id || !title) continue;
      const snippet = stripHtmlSnippet(note.html || '', 180);
      const embedText = snippet ? `${title}. ${snippet}` : title;
      items.push({
        kind: 'note',
        itemId: note.id,
        title,
        snippet: snippet.slice(0, 100),
        embedText,
        textHash: hashEmbeddingText(embedText)
      });
    }
  }

  for (const rem of reminders) {
    const title = (rem.title || '').trim();
    if (!rem.id || !title) continue;
    items.push({
      kind: 'reminder',
      itemId: rem.id,
      title,
      snippet: '',
      embedText: title,
      textHash: hashEmbeddingText(title),
      meta: {
        completed: rem.completed,
        postponeCount: rem.postponeCount ?? 0,
        completedAt: rem.completedAt ?? null
      }
    });
  }

  return items;
}

/**
 * Private on-device "Déjà Vu" semantic matcher.
 * Reuses the opted-in BGE-small WebWorker and keeps all vectors strictly scoped
 * inside IndexedDB on the user's device (zero cloud requests, zero Supabase storage).
 */
export function useDejaVuMatches(
  query: string,
  reminders: ReminderItem[],
  enabled = true
): DejaVuMatch[] {
  const [matches, setMatches] = useState<DejaVuMatch[]>([]);
  const [modelState, setModelState] = useState<ModelLoadState>({ status: 'disabled' });
  const [indexTick, setIndexTick] = useState(0);
  const seqRef = useRef(0);
  const indexingRef = useRef(false);

  useEffect(() => subscribeBgeState(setModelState), []);

  const optedIn = isBgeOptedIn() && modelState.status !== 'error';

  // Background lazy indexer (batches up to 8 unindexed/changed items, never blocks typing).
  useEffect(() => {
    if (!enabled || !optedIn || indexingRef.current) return;
    let cancelled = false;
    const scopeId = getActiveUserScopeId() || 'guest';

    const timerId = window.setTimeout(() => {
      if (cancelled || indexingRef.current) return;
      indexingRef.current = true;
      void (async () => {
        try {
          const notes = await localStore.get<MinimalNote[]>(STORAGE_KEYS.NOTES, []);
          if (cancelled || scopeId !== (getActiveUserScopeId() || 'guest')) return;
          const candidates = buildCandidates(reminders, notes);
          const validKeys = new Set(candidates.map((c) => buildDejaVuKey(scopeId, c.kind, c.itemId)));
          const existing = await listDejaVuVectors(scopeId);
          const existingHashByKey = new Map(existing.map((e) => [e.key, e.textHash]));

          await pruneDejaVuVectors(scopeId, validKeys);

          const toEmbed = candidates
            .filter((c) => existingHashByKey.get(buildDejaVuKey(scopeId, c.kind, c.itemId)) !== c.textHash)
            .slice(0, INDEX_BATCH_LIMIT);

          let updated = false;
          for (const item of toEmbed) {
            if (cancelled) break;
            const vec = await embedLocalText(item.embedText);
            if (!vec || cancelled) break;
            await upsertDejaVuVector(scopeId, {
              kind: item.kind,
              itemId: item.itemId,
              title: item.title,
              snippet: item.snippet,
              textHash: item.textHash,
              vector: vec,
              meta: item.meta
            });
            updated = true;
          }
          if (updated && !cancelled) {
            setIndexTick((n) => n + 1);
          }
        } catch {
          // Best-effort local index; ignore worker errors silently.
        } finally {
          indexingRef.current = false;
        }
      })();
    }, 900);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [enabled, optedIn, reminders]);

  // Live debounced semantic query as the user types a new reminder title.
  useEffect(() => {
    const reqId = ++seqRef.current;
    const trimmed = query.trim();

    if (!enabled || !optedIn || trimmed.length < MIN_QUERY_LEN) {
      setMatches([]);
      return;
    }

    const timerId = window.setTimeout(() => {
      void (async () => {
        try {
          const scopeId = getActiveUserScopeId() || 'guest';
          const vectors = await listDejaVuVectors(scopeId);
          if (vectors.length === 0 || reqId !== seqRef.current) {
            if (reqId === seqRef.current) setMatches([]);
            return;
          }
          const queryVec = await embedLocalText(trimmed);
          if (!queryVec || reqId !== seqRef.current) return;
          const ranked = findDejaVuMatches(queryVec, vectors, {
            minScore: 0.68,
            limit: 2,
            queryTitle: trimmed
          });
          setMatches(ranked);
        } catch {
          if (reqId === seqRef.current) setMatches([]);
        }
      })();
    }, QUERY_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [enabled, optedIn, query, indexTick]);

  return matches;
}
