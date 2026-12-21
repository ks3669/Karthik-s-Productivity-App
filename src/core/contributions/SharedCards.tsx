import { useContext, useEffect, useState } from 'react';
import { UsersRound } from 'lucide-react';
import { Avatar, useAvatar } from '../avatar/Avatar';
import { defaultAvatar, validAvatar } from '../avatar/avatarModel';
import { rpc, type Share } from './api';
import { type PhotoCache, SharedWorkspace } from './workspace';

interface Library {
  items: (Share & { peer: string })[];
  avatars: Record<string, unknown>;
}

export function SharedCards({ query }: { query: string }) {
  const workspace = useContext(SharedWorkspace);
  if (!workspace) return null;
  return <Cards key={workspace.uid} {...workspace} query={query} />;
}
function Cards({
  uid,
  openNote,
  refresh,
  photos,
  setSharedCount,
  query,
}: {
  uid: string;
  openNote: (share: Share) => void;
  refresh: number;
  photos?: PhotoCache;
  setSharedCount?: (count: number) => void;
  query: string;
}) {
  const mine = useAvatar(uid);
  const [library, setLibrary] = useState<Library>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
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
        setSharedCount?.(data.items.length);
        setLibrary({ ...data, avatars });
      })
      .catch(() => {
        if (active) {
          setSharedCount?.(0);
          setLibrary(undefined);
          setFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [uid, refresh, retry, photos, setSharedCount]);
  if (failed)
    return (
      <button onClick={() => setRetry((i) => i + 1)}>Couldn’t load shared notes. Retry</button>
    );
  const term = query.trim().toLowerCase();
  return (
    <>
      {library?.items
        .filter((note) => (note.title + ' @' + note.name).toLowerCase().includes(term))
        .map((note) => {
          const avatar = library.avatars[note.peer];
          return (
            <div role="listitem" key={note.id} className="note-library-card shared-card">
              <button onClick={() => openNote(note)}>
                <span className="shared-pair" aria-hidden="true">
                  <Avatar size={32} value={mine} />
                  <Avatar
                    size={32}
                    value={validAvatar(avatar) ? avatar : defaultAvatar(note.peer)}
                  />
                </span>
                <span>
                  <strong>{note.title}</strong>
                  <small>
                    Shared with <bdi>@{note.name}</bdi> ·{' '}
                    {note.owner ? 'Owner' : note.access === 'write' ? 'Editor' : 'Viewer'}
                  </small>
                </span>
                <UsersRound size={17} aria-hidden="true" />
              </button>
            </div>
          );
        })}
    </>
  );
}
