// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { consumeStartedNote, startNote } from './playgroundBridge';

vi.mock('./localBridge', () => ({ localBridgeFetch: vi.fn() }));

const trip = { id: '1', title: 'Trip', html: '<p>Two nights by the lake</p>', updatedAt: 1 };
const saved = () => localStore.get<Array<typeof trip>>(STORAGE_KEYS.NOTES, []);

describe('a note that is started on another page', () => {
  beforeEach(async () => {
    localStorage.clear();
    consumeStartedNote();
    await localStore.set(STORAGE_KEYS.NOTES, [trip]);
  });
  afterEach(() => void vi.restoreAllMocks());

  it('is saved with the words as its title, before the others, and handed over once', async () => {
    const told = vi.fn();
    window.addEventListener('playground:notes-updated', told, { once: true });
    const id = await startNote('  call   the plumber ');
    expect(await saved()).toEqual([expect.objectContaining({ id, title: 'Call the plumber', html: '' }), trip]);
    expect(told).toHaveBeenCalledOnce();
    expect(consumeStartedNote()).toBe(id);
    expect(consumeStartedNote()).toBeNull();
  });

  it('is nothing without words', async () => {
    expect(await startNote('   ')).toBeNull();
    expect(await saved()).toEqual([trip]);
    expect(consumeStartedNote()).toBeNull();
  });

  it('says so when it was not saved, so that the words can stay where they were typed', async () => {
    vi.spyOn(localStore, 'set').mockResolvedValue();
    expect(await startNote('call the plumber')).toBeNull();
    expect(consumeStartedNote()).toBeNull();
  });

  it('does not open out of nowhere when Notes is opened much later', async () => {
    const id = await startNote('call the plumber');
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 16_000);
    expect(consumeStartedNote()).toBeNull();
    // It is in the list, like every other note.
    expect((await saved()).map((note) => note.id)).toEqual([id, '1']);
  });
});
