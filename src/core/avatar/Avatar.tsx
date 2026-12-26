import { useEffect, useState } from 'react';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { getActiveUserScopeId } from '../storage/scope';
import { defaultAvatar, palettes, scenes, validAvatar, type AvatarValue } from './avatarModel';

const changed = 'playground:avatar-changed';

export async function saveAvatar(uid: string, value: AvatarValue) {
  if (getActiveUserScopeId() !== uid || !validAvatar(value)) throw new Error();
  await localStore.set(STORAGE_KEYS.AVATAR, value);
  if (getActiveUserScopeId() !== uid || await localStore.get<unknown>(STORAGE_KEYS.AVATAR, null) !== value)
    throw new Error();
  window.dispatchEvent(new Event(changed));
}

export function useAvatar(uid: string) {
  const [saved, setSaved] = useState<{uid: string; value: AvatarValue}>();
  useEffect(() => {
    let version = 0;
    async function load() {
      const current = ++version;
      if (getActiveUserScopeId() !== uid) return setSaved(undefined);
      const value = await localStore.get<unknown>(STORAGE_KEYS.AVATAR, null);
      if (current === version && getActiveUserScopeId() === uid)
        setSaved({ uid, value: validAvatar(value) ? value : defaultAvatar(uid) });
    }
    void load();
    const events = [changed, 'playground:storage-scope-changed'];
    events.forEach(event => window.addEventListener(event, load));
    return () => {
      version++;
      events.forEach(event => window.removeEventListener(event, load));
    };
  }, [uid]);
  return saved?.uid === uid ? saved.value : defaultAvatar(uid);
}

export function AccountAvatar({ uid, size = 22 }: { uid: string; size?: number }) {
  return <Avatar value={useAvatar(uid)} size={size} />;
}

export function Avatar({ value, size }: { value: AvatarValue; size: number }) {
  const style = { borderRadius: '50%', flexShrink: 0, width: size, height: size };
  if (typeof value === 'string') return <img src={value} alt="" style={style} />;
  const [, sky, middle, front] = palettes[Math.floor(value / scenes.length)] ?? palettes[0];
  const [, far, near] = scenes[value % scenes.length] ?? scenes[0];
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" style={style}>
      <rect width="48" height="48" fill={sky} />
      <circle cx={value % scenes.length === 4 ? 17 : 30} cy="13" r="6" fill="#fff7df" />
      <path d={far} fill={middle} />
      <path d={near} fill={front} />
    </svg>
  );
}
