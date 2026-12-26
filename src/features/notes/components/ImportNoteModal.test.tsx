// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { announceWorkspace, setActiveUserScopeId } from '../../../core/storage/scope';
import { ImportNoteModal } from './ImportNoteModal';

let root: Root;
const onClose = vi.fn();
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  onClose.mockClear();
  setActiveUserScopeId('first');
  root = createRoot(document.body.appendChild(document.createElement('div')));
  act(() => root.render(<ImportNoteModal onClose={onClose} onImported={() => {}} />));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  setActiveUserScopeId(null);
  vi.unstubAllGlobals();
});

it('stays open with its words when another device saves something', () => {
  act(() => announceWorkspace('first'));
  expect(onClose).not.toHaveBeenCalled();
});

it.each(['second', null])('closes when somebody else is here now (%s), so that nothing gets into their notes', (next) => {
  act(() => setActiveUserScopeId(next));
  expect(onClose).toHaveBeenCalled();
});
