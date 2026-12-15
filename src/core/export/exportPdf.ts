import { jsPDF } from 'jspdf';
import type { ExportBundle } from './types';

function toPdfSafeText(input: string): string {
  return String(input ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, '|')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

export function generatePdfBlob(bundle: ExportBundle): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 44;
  const maxWidth = pageW - marginX * 2;
  let y = 0;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 48) {
      doc.addPage();
      y = 48;
    }
  };

  // Ocean Blue top banner with subtle muted-red accent bar
  doc.setFillColor(7, 58, 83);
  doc.rect(0, 0, pageW, 74, 'F');
  doc.setFillColor(176, 70, 72);
  doc.rect(0, 74, pageW, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(toPdfSafeText(bundle.documentTitle), marginX, 38);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(185, 220, 232);
  doc.text(toPdfSafeText(`Exported on ${bundle.exportedAtLabel}`), marginX, 56);

  y = 104;

  if (bundle.reminders) {
    ensureSpace(32);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(6, 52, 75);
    doc.text('Reminders', marginX, y);
    y += 8;
    doc.setDrawColor(11, 82, 112);
    doc.setLineWidth(1);
    doc.line(marginX, y, pageW - marginX, y);
    y += 18;

    if (bundle.reminders.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(10.5);
      doc.setTextColor(107, 132, 145);
      doc.text('No reminders saved.', marginX, y);
      y += 22;
    } else {
      const renderGroup = (label: string, items: typeof bundle.reminders) => {
        if (!items || items.length === 0) return;
        ensureSpace(24);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(11, 82, 112);
        doc.text(label, marginX, y);
        y += 16;

        items.forEach((rem) => {
          const metaParts: string[] = [];
          if (rem.tag && rem.tag !== 'General') metaParts.push(`[${rem.tag}]`);
          if (rem.scheduleSummary) metaParts.push(`(${toPdfSafeText(rem.scheduleSummary)})`);
          const fullLine = `${rem.completed ? '[x]' : '[ ]'}  ${toPdfSafeText(rem.title)}${
            metaParts.length > 0 ? '  ' + metaParts.join(' ') : ''
          }`;

          const wrapped = doc.splitTextToSize(fullLine, maxWidth - 8) as string[];
          ensureSpace(wrapped.length * 14 + 8);
          doc.setFont('helvetica', rem.completed ? 'normal' : 'bold');
          doc.setFontSize(10.5);
          if (rem.completed) {
            doc.setTextColor(107, 132, 145);
          } else {
            doc.setTextColor(6, 52, 75);
          }
          doc.text(wrapped, marginX + 4, y);
          y += wrapped.length * 14 + 3;

          rem.subReminders.forEach((sub) => {
            const subLine = `-> ${sub.completed ? '[x]' : '[ ]'}  ${toPdfSafeText(sub.title)}`;
            const subWrapped = doc.splitTextToSize(subLine, maxWidth - 28) as string[];
            ensureSpace(subWrapped.length * 13 + 4);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9.5);
            if (sub.completed) {
              doc.setTextColor(125, 150, 163);
            } else {
              doc.setTextColor(22, 68, 91);
            }
            doc.text(subWrapped, marginX + 22, y);
            y += subWrapped.length * 13 + 2;
          });

          y += 4;
        });

        y += 8;
      };

      renderGroup(
        `Active (${bundle.reminders.filter((r) => !r.completed).length})`,
        bundle.reminders.filter((r) => !r.completed)
      );
      renderGroup(
        `Completed (${bundle.reminders.filter((r) => r.completed).length})`,
        bundle.reminders.filter((r) => r.completed)
      );
    }
  }

  if (bundle.notes) {
    ensureSpace(36);
    y += 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(6, 52, 75);
    doc.text('Notes', marginX, y);
    y += 8;
    doc.setDrawColor(11, 82, 112);
    doc.setLineWidth(1);
    doc.line(marginX, y, pageW - marginX, y);
    y += 18;

    if (bundle.notes.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(10.5);
      doc.setTextColor(107, 132, 145);
      doc.text('No notes saved.', marginX, y);
    } else {
      bundle.notes.forEach((note) => {
        ensureSpace(30);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(11, 82, 112);
        doc.text(toPdfSafeText(note.title), marginX, y);
        y += 6;
        doc.setDrawColor(213, 229, 238);
        doc.setLineWidth(0.6);
        doc.line(marginX, y, pageW - marginX, y);
        y += 14;

        if (note.lines.length === 0) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(10);
          doc.setTextColor(140, 165, 179);
          doc.text('(Blank note)', marginX + 4, y);
          y += 18;
        } else {
          note.lines.forEach((line) => {
            const xOffset = marginX + 6 + line.indent * 18;
            const availW = pageW - marginX - xOffset;
            const prefix =
              line.kind === 'ul'
                ? '- '
                : line.prefix
                  ? `${toPdfSafeText(line.prefix)} `
                  : '';
            const txt = `${prefix}${toPdfSafeText(line.text)}`;

            if (line.kind === 'h1') {
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(12.5);
              doc.setTextColor(6, 52, 75);
            } else if (line.kind === 'h2') {
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(11);
              doc.setTextColor(11, 82, 112);
            } else {
              doc.setFont('helvetica', 'normal');
              doc.setFontSize(10);
              if (line.checked) {
                doc.setTextColor(125, 150, 163);
              } else {
                doc.setTextColor(26, 45, 56);
              }
            }

            const wrapped = doc.splitTextToSize(txt, Math.max(120, availW)) as string[];
            const lineH = line.kind === 'h1' ? 16 : 14;
            ensureSpace(wrapped.length * lineH + 4);
            doc.text(wrapped, xOffset, y);
            y += wrapped.length * lineH + 3;
          });
          y += 12;
        }
      });
    }
  }

  return doc.output('blob');
}
