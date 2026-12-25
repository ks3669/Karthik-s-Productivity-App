// @vitest-environment jsdom
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closePage, openPage, pass, press, writing, written } from '../../../core/diary/testPage';
import type { DejaVuMatch } from '../../../core/search/similarity';
import { useDejaVuMatches } from '../memory/useDejaVuMatches';
import { SuggestionLine } from '../SuggestionLine';
import { useSmartSchedule } from '../useSmartSchedule';

vi.mock('../useSmartSchedule', () => ({ useSmartSchedule: vi.fn() }));
vi.mock('../memory/useDejaVuMatches', () => ({ useDejaVuMatches: vi.fn() }));

const TAXES: DejaVuMatch = { kind: 'reminder', itemId: 'tax1', title: 'File taxes', score: 0.86, meta: { completed: false } };
const NOTE: DejaVuMatch = { kind: 'note', itemId: 'note2', title: 'Tax checklist', score: 0.8 };
const SMART = { suggestion: null, downloadProgress: 0, canEnable: false, enableModel: vi.fn() };
/** What the two models say. `null`: the small one is not there yet, and can be loaded. */
function say(matches: DejaVuMatch[], category: 'finance' | null) {
  vi.mocked(useDejaVuMatches).mockReturnValue({ matches, answered: true });
  vi.mocked(useSmartSchedule).mockReturnValue(category ? {
    ...SMART, status: 'ready',
    suggestion: { source: 'local-ml', schedule: null, displayLabel: null, category, dayType: null, confidence: 0.9 }
  } : { ...SMART, status: 'needs-opt-in' });
}
const words = (title: string) => (
  <SuggestionLine title={title} reminders={[]} schedule={null} category={null} onTakeCategory={() => {}} onLinkNote={() => {}} />
);
let show: (title: string) => Promise<string[]>;

beforeEach(async () => {
  say([], null);
  const { useState } = await import('react');
  function Page() {
    const [title, setTitle] = useState('');
    show = (next) => writing(() => setTitle(next));
    return words(title);
  }
  await openPage(new Date(2027, 0, 5, 10), 'reminder', <Page />, () => {});
});
afterEach(() => closePage(/tax(es| checklist)|1099/i));

it('says which suggestion they had before them, and which ones they closed', async () => {
  say([TAXES, NOTE], 'finance');
  expect(await show('Download 1099 form')).toEqual([]);
  await pass(1);
  expect(written()).toEqual(['seen.tip other=tax1 tip=related_task']);
  expect(await press('Dismiss suggestion')).toEqual(['tip.refuse other=tax1 tip=related_task']);
  await pass(1);
  expect(written()).toEqual(['seen.tip note=note2 tip=related_note']);
  expect(await press('Dismiss suggestion')).toEqual(['tip.refuse note=note2 tip=related_note']);
  await pass(1);
  expect(written()).toEqual(['seen.tip category=finance tip=category']);
});

it('leaves out what was gone again before anybody could read it', async () => {
  say([], 'finance');
  await show('Pay');
  await pass(0.8);
  expect(await show('')).toEqual([]);
  await pass(3);
  expect(written()).toEqual([]);
});

it('says only once in a visit that the model could be loaded', async () => {
  await show('Download 1099 form');
  await pass(1);
  expect(written()).toEqual(['seen.tip tip=smart_model']);
  await show('');
  await show('Something else');
  await pass(1);
  expect(written()).toEqual([]);
  expect(await press('Dismiss suggestion')).toEqual(['tip.refuse tip=smart_model']);
});

it('says that they let the app load the model', async () => {
  const { useSmartSchedule: real } = await vi.importActual<typeof import('../useSmartSchedule')>('../useSmartSchedule');
  let schedule!: ReturnType<typeof real>;
  function Line() {
    schedule = real('Download 1099 form', true);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await writing(() => root.render(<Line />));
  expect(await writing(() => schedule.enableModel())).toEqual(['tip.take tip=smart_model']);
  await writing(() => root.unmount());
});
