import { useContext, useEffect, useState } from 'react';
import { Avatar, useAvatar } from '../avatar/Avatar';
import { defaultAvatar, validAvatar } from '../avatar/avatarModel';
import { names, rpc, type Share } from './api';
import { reconcileSharedNoteCache } from './sharedSearchCache';
import { SharedWorkspace } from './workspace';

interface Library {
  items: (Share & { peer: string })[];
  avatars: Record<string, unknown>;
}

export type SharedItem = Library['items'][number];

export function useSharedLibrary(enabled: boolean) {
  const workspace = useContext(SharedWorkspace);
  const uid = enabled ? workspace?.uid : undefined;
  const refresh = workspace?.refresh;
  const photos = workspace?.photos;
  const mine = useAvatar(uid ?? '');
  const [result, setResult] = useState<{ uid: string; library?: Library }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!uid) {
      setResult(undefined);
      return;
    }
    let active = true;
    // Recheck membership every visit. Only reuse recent pictures of current peers.
    const known = Array.from(photos ?? [])
      .filter(([, photo]) => photo.expires > Date.now())
      .map(([peer]) => peer);
    rpc<Library>(uid, 'library', { known })
      .then((data) => {
        if (!active) return;
        const peers = new Set(data.items.map((note) => note.peer));
        const avatars = { ...data.avatars };
        if (photos) {
          for (const id of photos.keys()) if (!peers.has(id)) photos.delete(id);
          for (const id of known) if (peers.has(id)) avatars[id] = photos.get(id)?.value;
          for (const [id, value] of Object.entries(data.avatars)) {
            if (!validAvatar(value)) continue;
            photos.set(id, { value, expires: Date.now() + 300000 });
            if (photos.size > 16) photos.delete(photos.keys().next().value!);
          }
        }
        setResult({ uid, library: { ...data, avatars } });
        void reconcileSharedNoteCache(uid, data.items);
      })
      .catch(() => {
        if (active) setResult({ uid });
      });
    return () => {
      active = false;
    };
  }, [uid, refresh, retry, photos]);

  const current = uid && result?.uid === uid ? result : undefined;
  return {
    library: current?.library,
    mine,
    loading: Boolean(uid && !current),
    failed: Boolean(current && !current.library),
    retry: () => setRetry((i) => i + 1),
  };
}

export function SharedAvatars({ items, library, mine }: {
  items: SharedItem[];
  library: Library;
  mine: ReturnType<typeof useAvatar>;
}) {
  const peers = [...new Map(items.map(item => [item.peer, item])).values()];
  // A guest sees the owner's picture and how many others there are.
  const first = items[0];
  if (!first) return null;
  const others = first.owner ? 0 : (first.people ?? 2) - 2;
  const hidden = Math.max(peers.length - 3, 0) + others;
  const label = 'Shared with ' + names(peers) + (others > 0 ? ` and ${others} more` : '');
  return (
    <span className="shared-pair" role="img" aria-label={label} title={label}>
      <Avatar size={20} value={mine} />
      {peers.slice(0, 3).map(({ peer }) => {
        const photo = library.avatars[peer];
        return <Avatar key={peer} size={20} value={validAvatar(photo) ? photo : defaultAvatar(peer)} />;
      })}
      {hidden > 0 && <span>+{hidden}</span>}
    </span>
  );
}
