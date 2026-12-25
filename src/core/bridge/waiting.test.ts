// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { setActiveUserScopeId } from '../storage/scope';
import {
  askToOpenNote,
  consumeNoteToOpen,
  consumePendingFocusTask,
  consumePendingHighlightTarget,
  setPendingFocusTask,
  setPendingHighlightTarget
} from './playgroundBridge';

afterEach(() => setActiveUserScopeId(null));

it('forgets what one person asked another page for when the next one comes', () => {
  const ask = () => {
    setPendingFocusTask('Paint the shed');
    setPendingHighlightTarget('notes', 'shed');
    askToOpenNote('shed');
  };
  const waits = () => [consumePendingFocusTask(), consumePendingHighlightTarget('notes'), consumeNoteToOpen(() => true)];
  ask();
  expect(waits()).toEqual(['Paint the shed', { id: 'shed' }, { id: 'shed', isWriting: false }]);
  for (const next of ['ann', 'ben', null]) {
    ask();
    setActiveUserScopeId(next);
    expect(waits()).toEqual([null, null, null]);
  }
});
