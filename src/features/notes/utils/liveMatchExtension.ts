import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface LiveMatchPluginState {
  terms: string[];
  decos: DecorationSet;
}

export const LIVE_MATCH_PLUGIN_KEY = new PluginKey<LiveMatchPluginState>('liveMatchHighlight');

/** Marks these words. That only draws, so the cursor stays where the person has just put it. */
export function markWords(editor: Editor, terms: string[]) {
  // A press moves the cursor on the page first, and the editor hears of it a moment later. Drawing in between would
  // put it back, and the next letters would land in the old place. So the editor hears of it now.
  document.dispatchEvent(new Event('selectionchange'));
  editor.view.dispatch(editor.state.tr.setMeta(LIVE_MATCH_PLUGIN_KEY, terms));
}

function buildDecorations(doc: Parameters<typeof DecorationSet.create>[0], terms: string[]): DecorationSet {
  const cleanTerms = Array.from(
    new Set(
      terms
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
    )
  ).sort((a, b) => b.length - a.length);

  if (cleanTerms.length === 0) {
    return DecorationSet.empty;
  }

  const escaped = cleanTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`\\b(?:${escaped.join('|')})[\\w'-]*`, 'gi');
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(node.text)) !== null) {
      decorations.push(
        Decoration.inline(pos + m.index, pos + m.index + m[0].length, {
          class: 'note-live-match-word'
        })
      );
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Non-destructive ProseMirror plugin that highlights keywords currently linking
 * to related notes in real time without altering HTML, cursor, or undo history.
 */
export const LiveMatchHighlight = Extension.create({
  name: 'liveMatchHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin<{ terms: string[]; decos: DecorationSet }>({
        key: LIVE_MATCH_PLUGIN_KEY,
        state: {
          init: () => ({ terms: [], decos: DecorationSet.empty }),
          apply: (tr, value) => {
            const incoming = tr.getMeta(LIVE_MATCH_PLUGIN_KEY) as string[] | undefined;
            const nextTerms = Array.isArray(incoming) ? incoming : value.terms;
            if (!tr.docChanged && !Array.isArray(incoming)) {
              return value;
            }
            return {
              terms: nextTerms,
              decos: buildDecorations(tr.doc, nextTerms)
            };
          }
        },
        props: {
          decorations(state) {
            return LIVE_MATCH_PLUGIN_KEY.getState(state)?.decos ?? DecorationSet.empty;
          }
        }
      })
    ];
  }
});
