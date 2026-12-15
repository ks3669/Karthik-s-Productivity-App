import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun
} from 'docx';
import type { ExportBundle } from './types';

export async function generateDocxBlob(bundle: ExportBundle): Promise<Blob> {
  const children: Paragraph[] = [
    new Paragraph({
      text: bundle.documentTitle,
      heading: HeadingLevel.TITLE,
      spacing: { after: 80 }
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Exported on ${bundle.exportedAtLabel}`,
          italics: true,
          color: '547585',
          size: 20
        })
      ],
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 6, color: '0B5270' }
      },
      spacing: { after: 280 }
    })
  ];

  if (bundle.reminders) {
    children.push(
      new Paragraph({
        text: 'Reminders',
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 160, after: 140 }
      })
    );

    if (bundle.reminders.length === 0) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: 'No reminders saved.', italics: true, color: '6B8491' })],
          spacing: { after: 200 }
        })
      );
    } else {
      const active = bundle.reminders.filter((r) => !r.completed);
      const completed = bundle.reminders.filter((r) => r.completed);

      const renderReminderGroup = (groupLabel: string, items: typeof bundle.reminders) => {
        if (!items || items.length === 0) return;
        children.push(
          new Paragraph({
            text: groupLabel,
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 120, after: 100 }
          })
        );

        items.forEach((rem) => {
          const runs: TextRun[] = [
            new TextRun({
              text: `${rem.completed ? '☑' : '☐'}  `,
              bold: true,
              color: rem.completed ? 'B04648' : '0B5270'
            }),
            new TextRun({
              text: rem.title,
              bold: !rem.completed,
              strike: rem.completed,
              color: rem.completed ? '6B8491' : '06344B'
            })
          ];

          if (rem.tag && rem.tag !== 'General') {
            runs.push(
              new TextRun({
                text: `   [${rem.tag}]`,
                bold: true,
                size: 18,
                color: rem.tag === 'Urgent' ? 'B04648' : '0B5270'
              })
            );
          }

          if (rem.scheduleSummary) {
            runs.push(
              new TextRun({
                text: `   (${rem.scheduleSummary})`,
                size: 19,
                color: '4F7080'
              })
            );
          }

          children.push(
            new Paragraph({
              children: runs,
              spacing: { before: 80, after: rem.subReminders.length > 0 ? 40 : 100 }
            })
          );

          rem.subReminders.forEach((sub) => {
            children.push(
              new Paragraph({
                indent: { left: 480 },
                children: [
                  new TextRun({
                    text: `↳ ${sub.completed ? '☑' : '☐'}  `,
                    color: '0B5270'
                  }),
                  new TextRun({
                    text: sub.title,
                    strike: sub.completed,
                    color: sub.completed ? '6B8491' : '16445B'
                  })
                ],
                spacing: { after: 40 }
              })
            );
          });
        });
      };

      renderReminderGroup(`Active (${active.length})`, active);
      renderReminderGroup(`Completed (${completed.length})`, completed);
    }
  }

  if (bundle.notes) {
    children.push(
      new Paragraph({
        text: 'Notes',
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 280, after: 140 }
      })
    );

    if (bundle.notes.length === 0) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: 'No notes saved.', italics: true, color: '6B8491' })]
        })
      );
    } else {
      bundle.notes.forEach((note, idx) => {
        children.push(
          new Paragraph({
            text: note.title,
            heading: HeadingLevel.HEADING_2,
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D5E5EE' }
            },
            spacing: { before: idx === 0 ? 80 : 240, after: 120 }
          })
        );

        if (note.lines.length === 0) {
          children.push(
            new Paragraph({
              children: [new TextRun({ text: '(Blank note)', italics: true, color: '8CA5B3' })],
              spacing: { after: 120 }
            })
          );
        } else {
          note.lines.forEach((line) => {
            if (line.kind === 'h1') {
              children.push(
                new Paragraph({
                  children: [new TextRun({ text: line.text, bold: true, size: 28, color: '06344B' })],
                  spacing: { before: 120, after: 60 }
                })
              );
              return;
            }
            if (line.kind === 'h2') {
              children.push(
                new Paragraph({
                  children: [new TextRun({ text: line.text, bold: true, size: 24, color: '0B5270' })],
                  spacing: { before: 100, after: 40 }
                })
              );
              return;
            }

            const leftIndent = line.indent * 360 + (line.prefix ? 240 : 0);
            const prefixText =
              line.kind === 'check'
                ? `${line.checked ? '☑' : '☐'}  `
                : line.prefix
                  ? `${line.prefix}  `
                  : '';

            children.push(
              new Paragraph({
                indent: leftIndent > 0 ? { left: leftIndent } : undefined,
                children: [
                  ...(prefixText
                    ? [
                        new TextRun({
                          text: prefixText,
                          bold: line.kind === 'ol',
                          color: line.indent > 0 && line.kind === 'ol' ? 'B04648' : '0B5270'
                        })
                      ]
                    : []),
                  new TextRun({
                    text: line.text,
                    strike: Boolean(line.checked),
                    color: line.checked ? '6B8491' : '1A2D38'
                  })
                ],
                spacing: { after: 60 }
              })
            );
          });
        }
      });
    }
  }

  const doc = new Document({
    sections: [{ children }]
  });

  return Packer.toBlob(doc);
}
