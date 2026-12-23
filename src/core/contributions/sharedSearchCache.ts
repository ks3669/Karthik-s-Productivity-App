import { isVaultLockedForUser } from '../crypto/e2eeSession';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { getActiveUserScopeId, getLocalStorageJson } from '../storage/scope';
import type { SearchNote } from '../search/noteCopies';
import { groupCopies, rpc, type Inbox, type Share } from './api';

export const SHARED_NOTE_ID_PREFIX = 'shared:';
export const SHARED_NOTES_UPDATED_EVENT = 'playground:shared-notes-updated';

export interface CachedSharedNote extends Share {
  /** Plaintext body captured locally when the user actually opens/saves the note. */
  bodyText: string;
  updatedAt: number;
}

const MAX_BODY_CHARS = 96_000;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function emitUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SHARED_NOTES_UPDATED_EVENT));
  }
}

function isValidEntry(val: unknown): val is CachedSharedNote {
  return Boolean(
    val &&
      typeof val === 'object' &&
      typeof (val as CachedSharedNote).id === 'string' &&
      typeof (val as CachedSharedNote).title === 'string' &&
      (val as CachedSharedNote).state === 'accepted'
  );
}

export function readSharedNoteCacheSync(): CachedSharedNote[] {
  const uid = getActiveUserScopeId();
  if (!uid || isVaultLockedForUser(uid)) return [];
  const raw = getLocalStorageJson<unknown>(STORAGE_KEYS.SHARED_SEARCH_CACHE, []);
  return Array.isArray(raw) ? raw.filter(isValidEntry) : [];
}

export async function readSharedNoteCache(): Promise<CachedSharedNote[]> {
  const uid = getActiveUserScopeId();
  if (!uid || isVaultLockedForUser(uid)) return [];
  const raw = await localStore.get<CachedSharedNote[]>(STORAGE_KEYS.SHARED_SEARCH_CACHE, []);
  if (uid !== getActiveUserScopeId() || isVaultLockedForUser(uid)) return [];
  return Array.isArray(raw) ? raw.filter(isValidEntry) : [];
}

const REFRESH_EVERY_MS = 10 * 60_000;
const RETRY_AFTER_MS = 60_000;
let nextRefresh = { uid: '', at: 0 };

/**
 * Checks which notes are still shared when someone searches, so a note whose
 * owner stopped sharing disappears without a visit to Notes. Sends one small
 * request (names and titles, no note text or pictures) at most every ten minutes,
 * or right away when the caller knows that something changed.
 */
export async function refreshSharedNotesForSearch(changed = false): Promise<void> {
  const uid = getActiveUserScopeId();
  if (!uid || isVaultLockedForUser(uid) || navigator.onLine === false) return;
  if (!changed && nextRefresh.uid === uid && Date.now() < nextRefresh.at) return;
  nextRefresh = { uid, at: Date.now() + RETRY_AFTER_MS };
  try {
    await reconcileSharedNoteCache(uid, (await rpc<Inbox>(uid, 'inbox')).items);
  } catch {
    // Search keeps working from this device. A later search tries again.
  }
}

/**
 * Reconciles the local shared-note search cache with the authoritative `library` RPC:
 * - Drops revoked, left, or declined shares immediately so stale private text never lingers.
 * - Updates title / peer name / access for accepted shares while keeping cached `bodyText`
 *   for notes the user has already opened (zero extra Supabase reads).
 */
export async function reconcileSharedNoteCache(
  uid: string,
  items: Share[]
): Promise<void> {
  if (!uid || uid !== getActiveUserScopeId() || isVaultLockedForUser(uid)) return;
  nextRefresh = { uid, at: Date.now() + REFRESH_EVERY_MS };
  const accepted = items.filter((item) => item.state === 'accepted');
  const existing = await readSharedNoteCache();
  if (uid !== getActiveUserScopeId() || isVaultLockedForUser(uid)) return;

  const byId = new Map(existing.map((entry) => [entry.id, entry]));
  // Text saved through one person's share serves everyone on the same copy.
  // Copies from before the upgrade use the share id as the id of their text.
  const byDoc = new Map<string, CachedSharedNote>();
  for (const entry of existing) {
    const doc = entry.doc ?? entry.id;
    const best = byDoc.get(doc);
    if (entry.bodyText && (!best || entry.updatedAt > best.updatedAt)) byDoc.set(doc, entry);
  }
  const next: CachedSharedNote[] = accepted.map((share) => {
    const prev = share.doc ? byDoc.get(share.doc) : byId.get(share.id);
    // The two lists add different extras. Keep only what search uses, so
    // switching between them never looks like a change.
    const { id, title, owner, name, access, state, doc, people, source } = share;
    return {
      id, title, owner, name, access, state, unread: false, doc, people, source,
      bodyText: prev?.bodyText ?? '',
      updatedAt: prev?.updatedAt ?? byId.get(share.id)?.updatedAt ?? Date.now()
    };
  });

  if (JSON.stringify(next) === JSON.stringify(existing)) return;
  await localStore.set(STORAGE_KEYS.SHARED_SEARCH_CACHE, next);
  emitUpdated();
}

/**
 * Stores the plaintext body of an opened/saved shared note strictly inside this
 * account's local private store (E2EE-encrypted when vault is enabled, never synced to cloud).
 */
export async function upsertSharedNoteBodyCache(
  uid: string,
  share: Share,
  bodyText: string
): Promise<void> {
  if (!uid || uid !== getActiveUserScopeId() || isVaultLockedForUser(uid)) return;
  if (share.state !== 'accepted') {
    await removeSharedNoteCache(uid, share.id);
    return;
  }
  const cleanBody = bodyText.slice(0, MAX_BODY_CHARS);
  const existing = await readSharedNoteCache();
  if (uid !== getActiveUserScopeId() || isVaultLockedForUser(uid)) return;

  const idx = existing.findIndex((entry) => entry.id === share.id);
  const prev = idx >= 0 ? existing[idx] : undefined;
  if (
    prev &&
    prev.title === share.title &&
    prev.name === share.name &&
    prev.access === share.access &&
    prev.bodyText === cleanBody
  ) {
    return;
  }

  const record: CachedSharedNote = {
    ...share,
    bodyText: cleanBody,
    updatedAt: Date.now()
  };
  const next = idx >= 0
    ? existing.map((entry, i) => (i === idx ? record : entry))
    : [record, ...existing];
  await localStore.set(STORAGE_KEYS.SHARED_SEARCH_CACHE, next);
  emitUpdated();
}

export async function removeSharedNoteCache(uid: string, shareId: string): Promise<void> {
  if (!uid || uid !== getActiveUserScopeId() || isVaultLockedForUser(uid)) return;
  const existing = await readSharedNoteCache();
  const next = existing.filter((entry) => entry.id !== shareId);
  if (next.length === existing.length) return;
  await localStore.set(STORAGE_KEYS.SHARED_SEARCH_CACHE, next);
  emitUpdated();
}

/**
 * Converts cached accepted shared notes into synthetic `NoteItem` entries so
 * keyword search and on-device semantic indexing handle them through one pipeline.
 */
export function sharedEntriesToSearchNotes(
  entries: CachedSharedNote[],
  findOriginal?: (share: Share) => string | undefined
): {
  notes: SearchNote[];
  shareById: Map<string, Share>;
} {
  const notes: SearchNote[] = [];
  const shareById = new Map<string, Share>();

  // People on one shared copy have the same text, so it is one thing to find.
  for (const group of groupCopies(entries.filter((entry) => entry.state === 'accepted'))) {
    const entry = group.reduce((best, next) =>
      next.bodyText && (!best.bodyText || next.updatedAt > best.updatedAt) ? next : best);
    const synthId = `${SHARED_NOTE_ID_PREFIX}${entry.id}`;
    const { bodyText, updatedAt, ...share } = entry;
    shareById.set(synthId, share);

    const ownerTag = group.filter(({ name }) => name).map(({ name }) => `@${name}`).join(' ');

    notes.push({
      id: synthId,
      title: share.title || 'Shared Note',
      // Empty until the note is opened on this device.
      html: bodyText ? `<p>${escapeHtml(bodyText).replace(/\n+/g, '</p><p>')}</p>` : '',
      people: ownerTag && `Shared with ${ownerTag}`,
      sharedWith: group.length,
      copyOf: findOriginal?.(share),
      updatedAt,
      createdAt: updatedAt
    });
  }

  return { notes, shareById };
}
