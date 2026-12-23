// Versions before private account storage listen on the old name. They would write
// readable copies again, so they only ever hear that they are signed out.
const OLD_CHANNEL_NAME = 'playground-auth-session';
const CHANNEL_NAME = 'playground-auth-session-v2';

export interface AuthSessionEvent {
  type: 'signed-in' | 'signed-out' | 'session-expired';
  userId?: string | null;
  /** The account no longer exists. Tabs on an older version treat this as an ordinary sign-out. */
  deleted?: boolean;
}

function openChannel(name = CHANNEL_NAME): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}

export function endOldVersionSessions(): void {
  send({ type: 'signed-out' }, OLD_CHANNEL_NAME);
}

export function broadcastAuthEvent(event: AuthSessionEvent): void {
  send(event);
}

function send(event: AuthSessionEvent, name?: string): void {
  const channel = openChannel(name);
  if (!channel) return;
  try {
    channel.postMessage(event);
  } finally {
    channel.close();
  }
}

export function subscribeAuthEvents(listener: (event: AuthSessionEvent) => void): () => void {
  const channel = openChannel();
  if (!channel) return () => {};

  const onMessage = (ev: MessageEvent) => {
    const data = ev.data as Partial<AuthSessionEvent> | null;
    if (
      data &&
      (data.type === 'signed-in' ||
        data.type === 'signed-out' ||
        data.type === 'session-expired')
    ) {
      listener({
        type: data.type,
        userId: typeof data.userId === 'string' ? data.userId : null,
        ...(data.deleted === true ? { deleted: true } : {})
      });
    }
  };
  channel.addEventListener('message', onMessage);
  return () => {
    channel.removeEventListener('message', onMessage);
    channel.close();
  };
}
