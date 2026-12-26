const WORDS: Record<string, string> = { noon: '12:00', midday: '12:00', midnight: '00:00' };

/**
 * Reads a time of day the way people write it: "3", "3pm", "3:30 pm", "15:30", "1530", "noon". Gives
 * it as it is saved, "15:30", or null when it is no time. One digit from 1 to 7 alone means the
 * afternoon, because nobody plans the dentist for three in the night. "03:00" and "3 am" still do.
 */
export function readTime(typed: string): string | null {
  const text = typed.trim().toLowerCase().replace(/\s+/g, ' ');
  if (Object.hasOwn(WORDS, text)) return WORDS[text] ?? null;

  const parts = /^(\d{1,2})(?:[:. ]?(\d\d))? ?(?:(am?|pm?)|([ap])\.m\.)?$/.exec(text);
  if (!parts?.[1]) return null;
  const minutes = Number(parts[2] ?? 0);
  const half = (parts[3] ?? parts[4])?.[0];
  let hours = Number(parts[1]);
  if (minutes > 59 || hours > 23 || (half && (hours < 1 || hours > 12))) return null;

  if (half) hours = (hours % 12) + (half === 'p' ? 12 : 0);
  else if (parts[1].length === 1 && hours >= 1 && hours <= 7) hours += 12;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
