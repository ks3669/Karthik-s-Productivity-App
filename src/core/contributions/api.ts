import { getValidSupabaseAccessToken } from '../auth/supabaseAuthAdapter';
import { getCloudSyncConfig } from '../storage/cloudSyncAdapter';
import { getActiveUserScopeId } from '../storage/scope';

export type Access = 'read' | 'write';
export type Invitation = { title: string; summary: string; lines: string[]; onSent?: (id: string) => void };
export interface Share {
  id: string;
  title: string;
  owner: boolean;
  name: string;
  access: Access;
  state: 'pending' | 'accepted' | 'declined' | 'revoked' | 'left';
  unread: boolean;
}
export interface Inbox {
  items: Share[];
}
export interface Line {
  id: number;
  version: number;
  body: string;
  mine: boolean;
}
export interface Snapshot extends Pick<Share, 'state' | 'access'> {
  partial: boolean;
  revision: number;
  lines: Line[];
  peer: string;
  avatar: unknown;
}
export const inviteEvent = 'playground:invite';
const messages: Record<string, string> = {
  verified_account_required: 'Verify your email before sharing.',
  invalid_invite: 'This account changed. Search again before sending.',
  lookup_limit: 'Search limit reached. Try again in an hour.',
  invite_limit: 'You can send ten invitations a day. Try tomorrow.',
  share_limit: 'Remove an old shared note to make room for another.',
  inbox_full: 'This person has too many pending requests.',
  too_large: 'Keep the note under 96 KB and 400 lines.',
  stale_line: 'This line changed. Compare your draft with the latest version below.',
  unavailable: 'This contribution is no longer available.',
  read_only: 'You now have read-only access.',
  '22P02': 'Check the account and try again.',
  '23514': 'Use a shorter line (up to 8 KB), without line breaks.',
  PGRST202: 'Note invitations have not been enabled on this server yet.',
};

export async function rpc<T>(uid: string, action: string, args: object = {}): Promise<T> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  const token = await getValidSupabaseAccessToken();
  if (!token || !supabaseAnonKey || !supabaseUrl || uid !== getActiveUserScopeId())
    throw new Error('Sign in again to use invitations.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(supabaseUrl + '/rest/v1/rpc/contribution', {
      method: 'POST',
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        apikey: supabaseAnonKey,
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action, args }),
    });
    const data = await response.json();
    if (uid !== getActiveUserScopeId()) throw new Error('Account changed.');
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
  if (!old || !next.partial) return next;
  const lines = new Map(old.lines.map((line) => [line.id, line]));
  for (const line of next.lines) lines.set(line.id, line);
  return { ...next, avatar: old.avatar, lines: Array.from(lines.values()) };
}
