import type { ReminderCategory } from '../../domain/reminders/types';

// Only resolve unambiguous phrases that the current model confuses with Home or Work.
const STUDY = /\b(?:homework|coursework|class notes|lab report|study for|study group|(?:submit|finish|complete|upload|turn in) (?:my |the )?assignment|(?:study|prepare|revise|review)\b.{0,35}\b(?:exam|quiz|finals|midterm|calculus)|attend (?:a |the )?lecture|read (?:my |the )?textbook)\b/i;
const FINANCE = /\b(?:pay(?: off)? (?:my |the )?(?:rent|mortgage|tuition|credit card|invoice|(?:\w+ ){0,2}bills?)|credit card (?:bill|payment|balance)|file (?:my )?taxes|bank balance|monthly budget|transfer money|loan payment)\b/i;

export function categoryCue(title: string): ReminderCategory | null {
  const study = STUDY.test(title);
  const finance = FINANCE.test(title);
  if (study === finance) return null;
  return study ? 'study' : 'finance';
}
