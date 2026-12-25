// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractUncheckedChecklistTasks } from '../../../core/bridge/playgroundBridge';
import { askBelow, LinePlaces, linesIn, wordsNow } from './linePlaces';
import { showText } from './noteEditor';
import { createNoteTipTapExtensions, storedHtml } from './tiptapConfig';

vi.mock('../../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));

const line = (words: string, below = '') =>
  `<li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>${words}</p>${below}</div></li>`;
const list = (...lines: string[]) => `<ul data-type="taskList">${lines.join('')}</ul>`;
const TRIP = `<p>Trip</p>${list(line('Tent'), line('Book the <strong>train</strong>', list(line('Seats'))), line(''), line('Maps'))}`;

const open: Editor[] = [];
function write(content: string, extensions = [...createNoteTipTapExtensions(), LinePlaces]) {
  const editor = new Editor({ content, extensions });
  editor.view.dispatch(editor.state.tr);
  open.push(editor);
  return editor;
}
const linesOf = (editor: Editor) => linesIn(editor.state).lines;
const words = (editor: Editor) => linesOf(editor).map((one) => one.words);
const keyOf = (editor: Editor, text: string) => linesOf(editor).find((one) => one.words === text)!.key;
/** The words that stand before each place on the page. */
const onThePage = (editor: Editor) =>
  [...editor.view.dom.querySelectorAll('.line-remind')].map((place) => place.parentElement!.textContent);
function cursorBehind(editor: Editor, text: string) {
  editor.state.doc.descendants((part, at) => {
    if (part.isText && part.text!.includes(text)) {
      const place = at + part.text!.indexOf(text) + text.length;
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, place)));
    }
  });
}
const pause = () => vi.advanceTimersByTime(400);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  open.splice(0).forEach((editor) => editor.destroy());
  vi.useRealTimers();
});

describe('a place behind each line of a checklist', () => {
  it('stands behind the last word of its own line, and not in an empty one', () => {
    const editor = write(TRIP);
    expect(words(editor)).toEqual(['Tent', 'Book the train', 'Seats', 'Maps']);
    expect(onThePage(editor)).toEqual(['Tent', 'Book the train', 'Seats', 'Maps']);
    // Behind bold words, and not bold itself.
    expect(linesOf(editor)[1].behind.previousSibling?.nodeName).toBe('STRONG');
  });

  it('is never saved, read or copied, whatever stands in it', () => {
    const plain = write(TRIP, createNoteTipTapExtensions());
    const editor = write(TRIP);
    askBelow(editor, keyOf(editor, 'Tent'));
    for (const { behind, below } of linesOf(editor)) {
      behind.textContent = 'Tomorrow';
      if (below) below.textContent = 'When';
    }
    expect(editor.view.dom.textContent).toContain('Tomorrow');
    expect(storedHtml(editor)).toBe(storedHtml(plain));
    expect(editor.getText()).toBe(plain.getText());
    const copied = editor.view.serializeForClipboard(editor.state.doc.slice(0, editor.state.doc.content.size));
    expect(copied.text).toContain('Tent');
    expect(copied.text + copied.dom.innerHTML).not.toMatch(/Tomorrow|When|line-/);
  });

  it.each([
    TRIP,
    list(line('Call  the\n plumber<br>about the sink'), line('Two</p><p>paragraphs')),
    list(line(`${'long words '.repeat(14)}`), line('With a list', '<ul><li><p>of points</p></li></ul>')),
    '<ul><li><p>No checklist</p></li></ul>'
  ])('says what "Make reminders" would read from the saved text of %s', (html) => {
    const editor = write(html);
    expect(words(editor)).toEqual(extractUncheckedChecklistTasks(storedHtml(editor)));
  });

  it('changes nothing next to the cursor while somebody types, only in the first pause', () => {
    const editor = write(list(line('Tent')));
    cursorBehind(editor, 'Tent');
    editor.commands.insertContent(' and rope');
    editor.commands.splitListItem('taskItem');
    editor.commands.insertContent('Lamp');
    vi.advanceTimersByTime(399);
    expect(words(editor)).toEqual(['Tent']);
    expect(onThePage(editor)).toEqual(['Tent and rope']);
    vi.advanceTimersByTime(1);
    expect(words(editor)).toEqual(['Tent and rope', 'Lamp']);
    expect(onThePage(editor)).toEqual(['Tent and rope', 'Lamp']);
  });

  it('waits until a word that is being put together is finished', () => {
    const editor = write(list(line('Tent')));
    let composing = true;
    Object.defineProperty(editor.view, 'composing', { get: () => composing });
    editor.commands.insertContentAt(3, 'New ');
    vi.advanceTimersByTime(4000);
    expect(words(editor)).toEqual(['Tent']);
    composing = false;
    pause();
    expect(words(editor)).toEqual(['New Tent']);
  });

  it('knows the words of this moment, before the pause', () => {
    const editor = write(list(line('Tent')));
    const key = keyOf(editor, 'Tent');
    cursorBehind(editor, 'Tent');
    editor.commands.insertContent(' and rope');
    expect(wordsNow(editor.state, key)).toBe('Tent and rope');
    editor.commands.clearContent();
    expect(wordsNow(editor.state, key)).toBe('');
  });
});

describe('the place of a line', () => {
  const start = () => {
    const editor = write(list(line('Tent'), line('Maps')));
    return { editor, tent: linesOf(editor)[0], maps: linesOf(editor)[1] };
  };
  const at = (editor: Editor, text: string) => linesOf(editor).find((one) => one.words === text);

  it('goes along with its words when a new line comes before or after them', () => {
    const { editor, maps } = start();
    cursorBehind(editor, 'Maps');
    editor.commands.splitListItem('taskItem');
    editor.commands.insertContent('Lamp');
    editor.commands.setTextSelection(editor.state.doc.textContent.indexOf('Maps') + 7);
    pause();
    expect(at(editor, 'Maps')).toBe(maps);

    let before = -1;
    editor.state.doc.descendants((part, place) => {
      if (part.text === 'Maps') before = place;
    });
    editor.commands.setTextSelection(before);
    editor.commands.splitListItem('taskItem');
    pause();
    expect(words(editor)).toEqual(['Tent', 'Maps', 'Lamp']);
    expect(at(editor, 'Maps')).toBe(maps);
  });

  it('stays the same when its line is ticked, moved into the list, made bold or taken back', () => {
    const { editor, maps } = start();
    cursorBehind(editor, 'Maps');
    editor.commands.updateAttributes('taskItem', { checked: true });
    editor.commands.sinkListItem('taskItem');
    editor.commands.selectParentNode();
    editor.commands.toggleBold();
    editor.commands.undo();
    pause();
    expect(at(editor, 'Maps')).toBe(maps);
    expect(maps.behind.isConnected || editor.view.dom.contains(maps.behind)).toBe(true);
  });

  it('is gone with its line', () => {
    const { editor, tent } = start();
    editor.commands.deleteRange({ from: 1, to: 9 });
    expect(words(editor)).toEqual(['Maps']);
    expect(editor.view.dom.contains(tent.behind)).toBe(false);
  });

  it('is kept when the text was changed in another tab, and new lines have one at once', () => {
    const { editor, tent, maps } = start();
    showText(editor, list(line('Lamp'), line('Tent'), line('Rope'), line('Maps')));
    expect(words(editor)).toEqual(['Lamp', 'Tent', 'Rope', 'Maps']);
    expect(at(editor, 'Tent')?.behind).toBe(tent.behind);
    expect(at(editor, 'Maps')?.behind).toBe(maps.behind);
  });
});

describe('the place below a line', () => {
  const below = (editor: Editor) =>
    [...editor.view.dom.querySelectorAll('.line-below')].map((place) => place.previousElementSibling?.textContent);

  it('is made when something is asked there, right below the words, for one line at a time', () => {
    const editor = write(TRIP);
    expect(below(editor)).toEqual([]);
    askBelow(editor, keyOf(editor, 'Book the train'));
    expect(linesIn(editor.state).asked).toBe(keyOf(editor, 'Book the train'));
    expect(below(editor)).toEqual(['Book the train']);

    // The first one may still be closing. It is taken away the next time somebody has written.
    askBelow(editor, keyOf(editor, 'Maps'));
    expect(below(editor)).toEqual(['Book the train', 'Maps']);
    cursorBehind(editor, 'Tent');
    editor.commands.insertContent('s');
    pause();
    expect(below(editor)).toEqual(['Maps']);
    askBelow(editor, null);
    expect(linesIn(editor.state).asked).toBeNull();
  });

  it('is over when the line is deleted', () => {
    const editor = write(list(line('Tent'), line('Maps')));
    askBelow(editor, keyOf(editor, 'Tent'));
    editor.commands.deleteRange({ from: 1, to: 9 });
    expect(linesIn(editor.state)).toMatchObject({ asked: null, lines: [{ words: 'Maps' }] });
  });
});
