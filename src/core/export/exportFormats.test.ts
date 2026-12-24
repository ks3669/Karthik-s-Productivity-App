// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../storage/keys';
import { collectExportBundle, parseNoteHtmlToLines } from './collectExportData';
import { generateMarkdownString } from './exportMarkdown';
import type { ExportBundle } from './types';

describe('export parsing and Markdown generation', () => {
  it('parses nested ordered sub-numbering and TipTap task items', () => {
    const html =
      '<h1>Architecture</h1>' +
      '<ol><li><p>Core layer</p><ol><li><p>Storage keys</p></li></ol></li></ol>' +
      '<ul data-type="taskList">' +
      '<li data-type="taskItem" data-checked="true"><p>Setup tests</p></li>' +
      '<li data-type="taskItem" data-checked="false"><p>Deploy online</p></li>' +
      '</ul>';

    const lines = parseNoteHtmlToLines(html);
    expect(lines).toEqual([
      { kind: 'h1', indent: 0, prefix: '', text: 'Architecture' },
      { kind: 'ol', indent: 0, prefix: '1.', text: 'Core layer' },
      { kind: 'ol', indent: 1, prefix: '1.1.', text: 'Storage keys' },
      { kind: 'check', indent: 0, prefix: '[x]', text: 'Setup tests', checked: true },
      { kind: 'check', indent: 0, prefix: '[ ]', text: 'Deploy online', checked: false }
    ]);
  });

  it('renders clean Markdown document with reminders and notes', () => {
    const bundle: ExportBundle = {
      documentTitle: "Karthik's Playground",
      exportedAtIso: '2026-05-10T10:00:00.000Z',
      exportedAtLabel: 'May 10, 2026',
      scope: 'all',
      reminders: [
        {
          title: 'Review PR',
          tag: 'Urgent',
          completed: false,
          scheduleSummary: 'Today · 5:00 PM',
          subReminders: [{ title: 'Check tests', completed: true }]
        }
      ],
      notes: [
        {
          id: 'n1',
          title: 'Roadmap',
          updatedAt: 1,
          lines: [
            { kind: 'h1', indent: 0, prefix: '', text: 'Goals' },
            { kind: 'ol', indent: 0, prefix: '1.', text: 'Ship v2' },
            { kind: 'ol', indent: 1, prefix: '1.1.', text: 'Verify TipTap' },
            { kind: 'check', indent: 0, prefix: '[ ]', text: 'Push release', checked: false }
          ]
        }
      ]
    };

    const md = generateMarkdownString(bundle);
    expect(md).toContain("# Karthik's Playground");
    expect(md).toContain('- [ ] **Review PR** (_[URGENT] · Today · 5:00 PM_)');
    expect(md).toContain('  - [x] Check tests');
    expect(md).toContain('### Roadmap');
    expect(md).toContain('  1.1. Verify TipTap');
    expect(md).toContain('- [ ] Push release');
  });

  it('never puts other notes into the download of one note', async () => {
    const note = (id: string) => ({ id, title: `Note ${id}`, html: `<p>Words of ${id}</p>`, createdAt: 1, updatedAt: 1 });
    localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify([note('a'), note('b')]));
    const titles = async (scope: 'note-single' | 'notes-all', id?: string) =>
      (await collectExportBundle(scope, id)).notes?.map(({ title }) => title);
    expect(await titles('note-single', 'b')).toEqual(['Note b']);
    expect(await titles('note-single', 'gone')).toEqual([]);
    // It is not known which one. That once gave all of them.
    expect(await titles('note-single')).toEqual([]);
    expect(await titles('notes-all')).toEqual(['Note a', 'Note b']);
  });
});
