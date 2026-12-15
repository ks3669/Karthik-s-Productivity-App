import type { ExportBundle } from './types';

function csvCell(value: string | number | boolean): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateCsvBlob(bundle: ExportBundle): Blob {
  const rows: string[][] = [
    ['Section', 'Group / Title', 'Status', 'Tag', 'Schedule', 'Indent', 'Marker', 'Content']
  ];

  if (bundle.reminders && bundle.reminders.length > 0) {
    bundle.reminders.forEach((rem) => {
      rows.push([
        'Reminders',
        rem.completed ? 'Completed' : 'Active',
        rem.completed ? 'Done' : 'Active',
        rem.tag,
        rem.scheduleSummary,
        '0',
        rem.completed ? '[x]' : '[ ]',
        rem.title
      ]);

      rem.subReminders.forEach((sub) => {
        rows.push([
          'Reminders',
          rem.title,
          sub.completed ? 'Done' : 'Active',
          rem.tag,
          '',
          '1',
          sub.completed ? '-> [x]' : '-> [ ]',
          sub.title
        ]);
      });
    });
  }

  if (bundle.notes && bundle.notes.length > 0) {
    bundle.notes.forEach((note) => {
      if (note.lines.length === 0) {
        rows.push(['Notes', note.title, 'Blank', '', '', '0', '', '(Blank note)']);
      } else {
        note.lines.forEach((line) => {
          rows.push([
            'Notes',
            note.title,
            line.kind === 'check' ? (line.checked ? 'Done' : 'Open') : line.kind.toUpperCase(),
            '',
            '',
            String(line.indent),
            line.prefix,
            line.text
          ]);
        });
      }
    });
  }

  const csvBody = rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  // UTF-8 BOM for clean Excel compatibility.
  return new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8;' });
}
