import type { ExportBundle, ExportNoteLine } from './types';

function formatNoteLineAsMarkdown(line: ExportNoteLine): string {
  const indent = '  '.repeat(Math.max(0, line.indent));
  if (line.kind === 'h1') {
    return `# ${line.text}`;
  }
  if (line.kind === 'h2') {
    return `## ${line.text}`;
  }
  if (line.kind === 'check') {
    return `${indent}- [${line.checked ? 'x' : ' '}] ${line.text}`;
  }
  if (line.kind === 'ol') {
    const marker = line.prefix || '1.';
    return `${indent}${marker} ${line.text}`;
  }
  if (line.kind === 'ul') {
    return `${indent}- ${line.text}`;
  }
  return line.text;
}

export function generateMarkdownString(bundle: ExportBundle): string {
  const parts: string[] = [];
  parts.push(`# ${bundle.documentTitle}`);
  parts.push(`_Exported ${bundle.exportedAtLabel}_`);
  parts.push('');

  if (bundle.reminders && bundle.reminders.length > 0) {
    parts.push('## Reminders');
    parts.push('');
    for (const rem of bundle.reminders) {
      const box = rem.completed ? '[x]' : '[ ]';
      const meta = [rem.tag !== 'none' ? `[${rem.tag.toUpperCase()}]` : '', rem.scheduleSummary]
        .filter(Boolean)
        .join(' · ');
      parts.push(`- ${box} **${rem.title}**${meta ? ` — _${meta}_` : ''}`);
      for (const sub of rem.subReminders) {
        parts.push(`  - [${sub.completed ? 'x' : ' '}] ${sub.title}`);
      }
    }
    parts.push('');
  } else if (bundle.reminders) {
    parts.push('## Reminders');
    parts.push('');
    parts.push('_No active reminders._');
    parts.push('');
  }

  if (bundle.notes && bundle.notes.length > 0) {
    if (bundle.scope !== 'note-single') {
      parts.push('## Notes');
      parts.push('');
    }
    for (const note of bundle.notes) {
      if (bundle.scope !== 'note-single') {
        parts.push(`### ${note.title}`);
        parts.push('');
      }
      if (note.lines.length === 0) {
        parts.push('_Empty note_');
      } else {
        for (const line of note.lines) {
          parts.push(formatNoteLineAsMarkdown(line));
        }
      }
      parts.push('');
    }
  } else if (bundle.notes) {
    parts.push('## Notes');
    parts.push('');
    parts.push('_No notes found._');
    parts.push('');
  }

  return parts.join('\n').trimEnd() + '\n';
}

export function generateMarkdownBlob(bundle: ExportBundle): Blob {
  const content = generateMarkdownString(bundle);
  return new Blob([content], { type: 'text/markdown;charset=utf-8' });
}
