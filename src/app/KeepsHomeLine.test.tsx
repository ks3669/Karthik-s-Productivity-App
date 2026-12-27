// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { HomeLine } from '../features/home';
import { KeepsHomeLine, useHomeLine } from './KeepsHomeLine';
import { wouldLoseSomething } from './newVersion';

it('holds a new version back while a sentence waits out of sight, and forgets it with the person', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let line: HomeLine | undefined;
  function Page() {
    line = useHomeLine();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  const show = (person: string) => act(() => root.render(<KeepsHomeLine key={person}><Page /></KeepsHomeLine>));
  show('ann');
  expect(wouldLoseSomething()).toBe(false);
  act(() => line!.write('Call the den'));
  expect([line!.read(), wouldLoseSomething()]).toEqual(['Call the den', true]);
  act(() => line!.write(' '));
  expect(wouldLoseSomething()).toBe(false);

  act(() => line!.write('Call the den'));
  show('ben');
  expect([line!.read(), wouldLoseSomething()]).toEqual(['', false]);
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
