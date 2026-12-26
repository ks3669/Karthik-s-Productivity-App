import { checkAccountStillExists, readToken } from '../auth/accountDeletion';
import { getValidSupabaseAccessToken } from '../auth/supabaseAuthAdapter';
import { getCloudSyncConfig, jsonForDatabase } from '../storage/cloudSyncAdapter';
import { getActiveUserScopeId } from '../storage/scope';

export type Access = 'read' | 'write';
export interface Invitation {
  title: string;
  summary: string;
  lines: string[];
  onSent?: (id: string) => void;
  /** The owner's own note. Lets the server refuse a second shared copy of it. */
  source?: string;
  /** Picks out the shares made from this note. */
  copiesOf?: (items: Share[]) => Share[];
  /** Start with combining separate copies instead of inviting. */
  combine?: boolean;
}
export interface Share {
  id: string;
  title: string;
  owner: boolean;
  name: string;
  access: Access;
  state: 'pending' | 'accepted' | 'declined' | 'revoked' | 'left';
  unread: boolean;
  /** The shared text. Everyone on it has their own share id but the same doc. */
  doc?: string;
  /** People on it, including the owner. */
  people?: number;
  /** The owner's own note behind it. Always empty for a guest. */
  source?: string | null;
}
export interface Person {
  key: string;
  /** Empty until this guest was told that others see their name. */
  name: string | null;
  role: 'owner' | Access;
  state: Share['state'];
  me: boolean;
  avatar?: unknown;
}
/** Someone on the owner's shared note whose account was deleted or blocked. */
export interface Notice {
  id: string;
  /** The place that person had. */
  share: string;
  doc: string;
  title: string;
  source: string | null;
  name: string;
  reason: 'deleted' | 'blocked';
  /** People still on the note or invited to it, without the owner. */
  others: number;
  /** Nobody is listed on the shared text, so reading the notice ends it. */
  last: boolean;
  /** The shared text was changed after it was first shared. */
  edited: boolean;
  earlier: number;
}
export interface Inbox {
  items: Share[];
  /** Only when asked for, and missing on an older server. */
  notices?: Notice[];
}
export interface Line {
  id: number;
  version: number;
  body: string;
  mine: boolean;
  /** The key of the person who last changed this line, if still on the note. */
  by?: string | null;
}
export interface Snapshot extends Pick<Share, 'state' | 'access'> {
  partial: boolean;
  revision: number;
  lines: Line[];
  peer: string;
  avatar: unknown;
  // Missing on a server without one shared copy per note.
  doc?: string;
  people?: Person[];
  told?: boolean;
  earlier?: number;
}
export const inviteEvent = 'playground:invite';
export const copyChanged = 'One of the copies just changed. Check the latest versions, then combine again.';
const messages: Record<string, string> = {
  verified_account_required: 'Verify your email before sharing.',
  invalid_invite: 'This account changed. Search again before sending.',
  lookup_limit: 'Search limit reached. Try again in an hour.',
  invite_limit: 'You can send ten invitations a day. Try tomorrow.',
  share_limit: 'Remove an old shared note to make room for another.',
  inbox_full: 'This person has too many pending requests.',
  already_shared: 'This note was just shared from another device. Close this and choose Invite again.',
  already_invited: 'This person is already on this note.',
  people_limit: 'A shared note can have up to 20 people, including you.',
  changed_copy: copyChanged,
  too_large: 'Keep the note under 96 KB and 400 lines.',
  stale_line: 'This line changed. Compare your draft with the latest version below.',
  unavailable: 'This contribution is no longer available.',
  read_only: 'You now have read-only access.',
  '22P02': 'Check the account and try again.',
  '23514': 'Use a shorter line (up to 8 KB), without line breaks.',
  PGRST202: 'Note invitations have not been enabled on this server yet.',
};

/** With `keepalive` a message gets there even if the page is closed before the answer comes. */
export async function rpc<T>(uid: string, action: string, args: object = {}, { keepalive = false } = {}): Promise<T> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  const token = await getValidSupabaseAccessToken();
  // The token is new when somebody else has signed in beside this page, which may not know that yet.
  const { sub = uid } = readToken(token);
  if (!token || !supabaseAnonKey || !supabaseUrl || uid !== getActiveUserScopeId() || sub !== uid)
    throw new Error('Sign in again to use invitations.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  const body = jsonForDatabase({ action, args });
  const send = (keepalive: boolean) => fetch(supabaseUrl + '/rest/v1/rpc/contribution', {
    method: 'POST',
    cache: 'no-store',
    keepalive,
    signal: controller.signal,
    headers: {
      apikey: supabaseAnonKey,
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body,
  });
  try {
    // Browsers allow 64 KB for this, together with everything else that is on its way like that.
    const response = !keepalive || new Blob([body]).size > 60000 ? await send(false)
      : await send(true).catch((error) => {
          if (controller.signal.aborted) throw error;
          return send(false);
        });
    const data = await response.json();
    if (uid !== getActiveUserScopeId()) throw new Error('Account changed.');
    if (data?.message === 'verified_account_required') void checkAccountStillExists(uid);
    if (!response.ok)
      throw new Error(
        messages[data.message] ||
          messages[data.code] ||
          'Could not complete this request. Refresh and try again.',
      );
    return data;
  } finally {
    clearTimeout(timeout);
  }
}
export function explain(error: unknown) {
  return error instanceof Error && error.name === 'Error'
    ? error.message
    : 'Connection interrupted. Check your network and refresh.';
}

// New lines are append-only. Deletions always trigger a complete snapshot.
export function mergeSnapshot(old: Snapshot | undefined, next: Snapshot): Snapshot {
  if (old?.people && next.people) {
    // Pictures are sent once. Keep them, but never for someone who is unnamed.
    const pictures = new Map(old.people.map((person) => [person.key, person.avatar]));
    next = { ...next, people: next.people.map((person) =>
      person.name && person.avatar === undefined ? { ...person, avatar: pictures.get(person.key) } : person) };
  }
  if (!old || !next.partial) return next;
  const lines = new Map(old.lines.map((line) => [line.id, line]));
  for (const line of next.lines) lines.set(line.id, line);
  return { ...next, avatar: old.avatar, lines: Array.from(lines.values()) };
}

export type CopyGroup<T = Share> = [T, ...T[]];

/** Groups shares by the text they open. People on one shared copy form one group. */
export function groupCopies<T extends Pick<Share, 'id' | 'doc'>>(items: T[]): CopyGroup<T>[] {
  const groups = new Map<string, CopyGroup<T>>();
  for (const item of items) {
    const key = item.doc ?? item.id;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.values()];
}
/** Still on the note, or invited to it. */
export const isActive = ({ state }: Pick<Share, 'state'>) => state === 'accepted' || state === 'pending';
export const names = (items: Pick<Share, 'name'>[]) =>
  [...new Set(items.map((item) => '@' + item.name))].join(', ');
export const roleLabel = (role: Person['role']) =>
  role === 'owner' ? 'Owner' : role === 'write' ? 'Editor' : 'Viewer';
