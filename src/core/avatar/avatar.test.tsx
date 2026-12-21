// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId, listCloudSyncBaseKeys } from '../storage/scope';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { defaultAvatar, options, resizePhoto, validAvatar } from './avatarModel';
import { AccountAvatar, saveAvatar } from './Avatar';
import { AvatarEditor } from './AvatarEditor';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setActiveUserScopeId(null);
  localStorage.clear();
});

it('assigns stable defaults across the entire collection', () => {
  expect(new Set(options.map(o => o.name)).size).toBe(50);
  expect(new Set(Array.from({length: 2000}, (_, i) => defaultAvatar(String(i)))).size).toBe(50);
  expect(defaultAvatar('alice')).toBe(defaultAvatar('alice'));
  expect(listCloudSyncBaseKeys()).toContain(STORAGE_KEYS.AVATAR);
});

it('rejects remote URLs, active content, invalid IDs and unsupported uploads', async () => {
  for (const value of ['https://example.com', 'data:image/svg+xml;base64,AAA', -1, 50, 0.5, null])
    expect(validAvatar(value)).toBe(false);
  await expect(resizePhoto(new File(['x'], 'test.svg'))).rejects.toThrow();
});

it('center crops and releases the decoded photo', async () => {
  const bitmap = { width: 800, height: 600, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', async () => bitmap);
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({drawImage, fillRect: vi.fn()} as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AAA=');
  await resizePhoto(new File(['x'], 'test.jpg', {type:'image/jpeg'}));
  expect(drawImage).toHaveBeenCalledWith(bitmap,100,0,600,600,0,0,192,192);
  expect(bitmap.close).toHaveBeenCalled();
});

it('saves only on confirmation, updates the badge and isolates accounts', async () => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setActiveUserScopeId('alice');
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<><AccountAvatar uid="alice" /><AvatarEditor uid="alice" /></>));
    const dialog = host.querySelector('dialog')!;
    dialog.showModal = vi.fn();
    dialog.close = vi.fn();
    const before = host.firstElementChild!.outerHTML;
    const choice = (defaultAvatar('alice') + 1) % 50;
    await act(async () => host.querySelector<HTMLButtonElement>('.profile-picture')!.click());
    await act(async () => host.querySelectorAll('button[aria-pressed]')[choice].dispatchEvent(new MouseEvent('click', {bubbles:true})));
    expect(host.firstElementChild!.outerHTML).toBe(before);
    await act(async () => host.querySelector<HTMLButtonElement>('footer button:last-child')!.click());
    expect(host.firstElementChild!.outerHTML).not.toBe(before);
    expect(await localStore.get<unknown>(STORAGE_KEYS.AVATAR,null)).toBe(choice);
    await act(async () => setActiveUserScopeId('bob'));
    expect(await localStore.get(STORAGE_KEYS.AVATAR,null)).toBeNull();
    await expect(saveAvatar('alice', 2)).rejects.toThrow();
  } finally {
    await act(async () => root.unmount());
  }
});
