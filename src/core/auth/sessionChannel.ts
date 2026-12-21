const CHANNEL_NAME = 'playground-auth-session';

export interface AuthSessionEvent {
  type: 'signed-in' | 'signed-out' | 'session-expired';
  userId?: string | null;
}

function openChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  try {
    return new BroadcastChannel(CHANNEL_NAME);
  } catch {
    return null;
  }
}

export function broadcastAuthEvent(event: AuthSessionEvent): void {
  const channel = openChannel();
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
      listener({ type: data.type, userId: typeof data.userId === 'string' ? data.userId : null });
    }
  };
  channel.addEventListener('message', onMessage);
  return () => {
    channel.removeEventListener('message', onMessage);
    channel.close();
  };
}
