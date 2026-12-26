import { Extension, type Editor } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/** Nothing changes next to the cursor while somebody types. New lines are looked at in the first pause. */
const PAUSE_MS = 400;

/** A line of a checklist that says something, with room for what belongs to it but not to the text. */
export interface Line {
  /** Stays the same while the note is open, also when the line moves or its words change. */
  key: number;
  words: string;
  /** Right behind the last word. */
  behind: HTMLElement;
  /** Below the line, once something was asked there. */
  below?: HTMLElement;
}

export interface Lines {
  lines: Line[];
  /** The key of the line that something is asked about. */
  asked: number | null;
}

interface Places {
  now: Lines;
  /** Where the words of each line end. */
  ends: number[];
  shown: DecorationSet;
}

type Order = { look: true } | { ask: number | null };

const PLACES = new PluginKey<Places>('linePlaces');
let lastKey = 0;

const place = (tag: 'span' | 'div', className: string) => Object.assign(document.createElement(tag), { className });

/** What the line says, without the lines below it: the words that `extractUncheckedChecklistTasks` reads. */
function wordsOf(item: Node): string {
  let words = '';
  item.forEach((part) => {
    if (!part.type.name.endsWith('List')) words += part.textContent;
  });
  return words.replace(/\s+/g, ' ').trim();
}

/** Where the words of the line at this position end, or null when it is not in a checklist. */
function endOfLine(doc: Node, position: number): number | null {
  const at = doc.resolve(position);
  const isLine = at.depth > 1 && at.node(-1).type.name === 'taskItem' && at.index(-1) === 0;
  return isLine ? at.end() : null;
}

/**
 * Reads every line. One that was there before keeps its key and its places: first who says the same in the
 * same place, then who says the same somewhere else now, and then whose words have changed.
 */
function look(doc: Node, known: Map<number, Line>, lost: Line[], asked: number | null) {
  const found: Array<{ end: number; words: string; line?: Line }> = [];
  doc.descendants((item, at) => {
    if (item.type.name !== 'taskItem' || !item.firstChild) return;
    const words = wordsOf(item);
    if (words) found.push({ end: at + 2 + item.firstChild.content.size, words });
  });

  const free = new Set([...known.values(), ...lost]);
  const give = (choose: (end: number, words: string) => Line | undefined) => {
    for (const one of found) {
      const line = one.line ? undefined : choose(one.end, one.words);
      if (line && free.delete(line)) one.line = line;
    }
  };
  give((end, words) => (known.get(end)?.words === words ? known.get(end) : undefined));
  give((_, words) => [...free].find((line) => line.words === words));
  give((end) => known.get(end));

  const lines = found.map(({ words, line }): Line => {
    if (!line) return { key: ++lastKey, words, behind: place('span', 'line-remind') };
    // What was asked is over, so its place goes too.
    const isDone = Boolean(line.below) && line.key !== asked;
    return line.words === words && !isDone ? line : { ...line, words, below: isDone ? undefined : line.below };
  });
  return { lines, ends: found.map(({ end }) => end) };
}

function draw(doc: Node, lines: Line[], ends: number[]): DecorationSet {
  // The editor leaves alone what happens in these places, and what is changed there.
  const own = { stopEvent: () => true, ignoreSelection: true };
  return DecorationSet.create(
    doc,
    lines.flatMap(({ key, behind, below }, i) => {
      const end = ends[i];
      if (end === undefined) return [];
      const widgets = [Decoration.widget(end, behind, { ...own, key: `behind ${key}`, side: 1 })];
      if (below) widgets.push(Decoration.widget(end + 1, below, { ...own, key: `below ${key}`, side: -1 }));
      return widgets;
    })
  );
}

function follow(was: Places, change: Transaction): Places {
  const order = change.getMeta(PLACES) as Order | undefined;
  if (!change.docChanged && !order) return was;

  let { asked } = was.now;
  const known = new Map<number, Line>();
  const lost: Line[] = [];
  was.now.lines.forEach((line, i) => {
    const before = was.ends[i];
    if (before === undefined) {
      lost.push(line);
      return;
    }
    const end = change.docChanged ? endOfLine(change.doc, change.mapping.map(before, -1)) : before;
    if (end === null || known.has(end)) lost.push(line);
    else known.set(end, line);
  });

  let [lines, ends] = [[...known.values()], [...known.keys()]];
  // A text that came from another tab or device is there at once, and nobody typed it here.
  if ((order && 'look' in order) || change.getMeta('preventUpdate')) {
    ({ lines, ends } = look(change.doc, known, lost, asked));
  }
  if (order && 'ask' in order) {
    asked = order.ask;
    lines = lines.map((line) =>
      line.key === asked && !line.below ? { ...line, below: place('div', 'line-below') } : line
    );
  }
  if (!lines.some((line) => line.key === asked)) asked = null;

  const isSame = asked === was.now.asked && lines.length === was.now.lines.length
    && lines.every((line, i) => line === was.now.lines[i]);
  return { now: isSame ? was.now : { lines, asked }, ends, shown: draw(change.doc, lines, ends) };
}

/**
 * Gives every line of a checklist a place behind its words. It is only shown: what is saved, copied,
 * shared or downloaded never knows of it. `LineBells` puts the bells there.
 */
export const LinePlaces = Extension.create({
  name: 'linePlaces',

  addProseMirrorPlugins() {
    return [
      new Plugin<Places>({
        key: PLACES,
        state: {
          init: (_, { doc }) => {
            const { lines, ends } = look(doc, new Map(), [], null);
            return { now: { lines, asked: null }, ends, shown: draw(doc, lines, ends) };
          },
          apply: (change, was) => follow(was, change)
        },
        props: { decorations: (state) => PLACES.getState(state)?.shown },
        view: () => {
          let pause = 0;
          return {
            update(view, before) {
              if (view.state.doc === before.doc) return;
              const lookAgain = () => {
                // A letter that is still being put together must not be disturbed, on phones a whole word.
                if (view.composing) pause = window.setTimeout(lookAgain, PAUSE_MS);
                else view.dispatch(view.state.tr.setMeta(PLACES, { look: true } satisfies Order));
              };
              window.clearTimeout(pause);
              pause = window.setTimeout(lookAgain, PAUSE_MS);
            },
            destroy: () => window.clearTimeout(pause)
          };
        }
      })
    ];
  }
});

const NONE: Lines = { lines: [], asked: null };

/** The same object until a line is new, gone or says something else. */
export const linesIn = (state: EditorState): Lines => PLACES.getState(state)?.now ?? NONE;

/** What the line says at this moment, also right after a letter. Empty when it is gone. */
export function wordsNow(state: EditorState, key: number): string {
  const places = PLACES.getState(state);
  const i = places?.now.lines.findIndex((line) => line.key === key) ?? -1;
  const end = places?.ends[i];
  return end === undefined ? '' : wordsOf(state.doc.resolve(end).node(-1));
}

/** Makes room below a line to ask something there, one line at a time. With null the question is over. */
export function askBelow(editor: Editor, key: number | null) {
  if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(PLACES, { ask: key } satisfies Order));
}
