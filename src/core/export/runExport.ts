import { recordExport } from '../diary/presses';
import { collectExportBundle } from './collectExportData';
import { missingInPdf, wordsIn } from './pdfLetters';
import type { ExportFormat, ExportScope } from './types';

function buildFileName(scope: ExportScope, format: ExportFormat, customBase?: string): string {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const slug = (customBase || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

  if (scope === 'all') {
    return `productivity-hub-${dateStamp}.${format}`;
  }
  if (scope === 'reminders') {
    return `reminders-${dateStamp}.${format}`;
  }
  if (scope === 'note-single' && slug) {
    return `note-${slug}-${dateStamp}.${format}`;
  }
  return `notes-${dateStamp}.${format}`;
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface Exported {
  name: string;
  /** Signs that are not in the file, the first two of them. Only a PDF ever leaves some out. */
  missing: string[];
}

export async function runExport(
  scope: ExportScope,
  format: ExportFormat,
  options?: { singleNoteId?: string; singleNoteTitle?: string }
): Promise<Exported> {
  const bundle = await collectExportBundle(scope, options?.singleNoteId);

  let blob: Blob;
  if (format === 'csv') {
    const { generateCsvBlob } = await import('./exportCsv');
    blob = generateCsvBlob(bundle);
  } else if (format === 'docx') {
    const { generateDocxBlob } = await import('./exportDocx');
    blob = await generateDocxBlob(bundle);
  } else if (format === 'md') {
    const { generateMarkdownBlob } = await import('./exportMarkdown');
    blob = generateMarkdownBlob(bundle);
  } else if (format === 'json') {
    blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  } else {
    const { generatePdfBlob } = await import('./exportPdf');
    blob = generatePdfBlob(bundle);
  }

  const name = buildFileName(scope, format, options?.singleNoteTitle);
  triggerDownload(blob, name);
  recordExport(scope, format, options?.singleNoteId);
  return { name, missing: format === 'pdf' ? missingInPdf(wordsIn(bundle)) : [] };
}
