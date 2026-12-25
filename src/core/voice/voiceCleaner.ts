import { cleanConversationalNoiseLine } from '../../domain/reminders/parseReminder';
import { readReminder, type ReadReminder } from '../../domain/reminders/readReminder';

function normalizeSpokenCommon(raw: string): string {
  return (
    raw
      .replace(/\s+/g, ' ')
      // Web Speech often outputs "5 p.m." / "9 a.m." with dots — normalize so date/time rules match cleanly.
      .replace(/\b(\d{1,2}(?::\d{2})?)\s*a\.?m\.?(?=\s|$|[,.!?])/gi, '$1am')
      .replace(/\b(\d{1,2}(?::\d{2})?)\s*p\.?m\.?(?=\s|$|[,.!?])/gi, '$1pm')
      // Strip pure vocal hesitation fillers ("uh", "um", "er", "ah"). The ER of a hospital is written in
      // capital letters, and "you know" is only a filler in front of a pause: "do you know the way".
      .replace(/\b(?:[Uu]h+|[Uu]m+|[Ee]r+|[Aa]h+|[Hh]mm+)\b[,\s]*|\b[Yy]ou know,\s*|^[Yy]ou know\s+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
  );
}

/**
 * Pure $0 local cleaner for spoken Note dictation.
 * Converts spoken formatting cues ("new paragraph", "new line", "comma", "period", "question mark")
 * and capitalizes sentence starts without spending any AI tokens.
 */
export function cleanSpokenNoteText(raw: string): string {
  const normalized = normalizeSpokenCommon(raw);
  if (!normalized) return '';

  let s = normalized
    .replace(/\b(?:new|next)\s+paragraph\b/gi, '\n\n')
    .replace(/\b(?:new|next)\s+line\b/gi, '\n')
    .replace(/(?:\s*\n)?\s*\b(?:bullet\s+point|dash)\b\s*/gi, '\n- ')
    .replace(/\bquestion\s+mark\b/gi, '?')
    .replace(/\bexclamation\s+(?:point|mark)\b/gi, '!')
    .replace(/\b(?:full\s+stop|period)\b/gi, '.')
    .replace(/\bcomma\b/gi, ',')
    // Clean whitespace around punctuation and line breaks
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/([,.!?])(?=[A-Za-z0-9])/g, '$1 ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  // Capitalize start of text and start of each sentence / newline
  s = s.replace(/(^|[.!?]\s+|\n|-\s+)([a-z])/g, (_, prefix: string, ch: string) => {
    return `${prefix}${ch.toUpperCase()}`;
  });

  return s;
}

/**
 * Pure $0 local parser for spoken Reminder dictation.
 * Strips filler ("uh remind me to ..."), and reads the rest like a typed line. Only for speech:
 * somebody who types "ER" or "um" means it.
 */
export function parseSpokenReminder(raw: string, refDate = new Date()): ReadReminder {
  const words = cleanConversationalNoiseLine(normalizeSpokenCommon(raw))
    .replace(/^TODO:\s*/i, '')
    .replace(/^(?:i\s+)?(?:need|have)\s+to\s+(?=\S)|^make\s+sure\s+to\s+(?=\S)/i, '');
  return readReminder(words, refDate);
}
