import { sharedLlmClient, stripJsonCodeFences } from './llmClient.mjs';

const PRETTIFY_SYSTEM_PROMPT = [
  'Clean messy notes into JSON: {"title":str,"markdown":str,"reminders":[{title,date,time,tag}]}.',
  'markdown: faithful #, ##, -, 1., - [ ] without inventing facts.',
  'reminders (<=8): ONLY explicit tasks/deadlines; skip date headers, brain-dumps, or trip date ranges (e.g. "flights Jan 10-14" is not due Jan 10).',
  'title: crisp neutral Verb+Noun (strip filler, exclamations, emotions, inline dates).',
  'date: YYYY-MM-DD from todayIso (roll past month-day to next year if needed) or "". time: HH:MM 24h or "". tag: General|Today|Urgent.'
].join(' ');

export function parsePrettifyJson(rawText) {
  const cleaned = stripJsonCodeFences(rawText);
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed.markdown !== 'string' || !parsed.markdown.trim()) {
      return null;
    }
    const rawReminders = Array.isArray(parsed.reminders) ? parsed.reminders : [];
    const reminders = rawReminders
      .filter((r) => r && typeof r.title === 'string' && r.title.trim())
      .slice(0, 8)
      .map((r, idx) => ({
        id: `rem_ai_${idx + 1}`,
        title: r.title.trim().slice(0, 120),
        date: typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date.trim()) ? r.date.trim() : null,
        time: typeof r.time === 'string' && /^\d{2}:\d{2}$/.test(r.time.trim()) ? r.time.trim() : null,
        tag: r.tag === 'Urgent' || r.tag === 'Today' ? r.tag : 'General'
      }));

    return {
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim().slice(0, 100) : '',
      markdown: parsed.markdown.trim(),
      reminders
    };
  } catch {
    return null;
  }
}

export async function generatePrettifiedNote(input) {
  return sharedLlmClient.generateJson({
    label: 'AI Prettify',
    systemPrompt: PRETTIFY_SYSTEM_PROMPT,
    input,
    parser: parsePrettifyJson,
    temperature: 0.2,
    geminiMaxTokens: 1400,
    openaiMaxTokens: 1400,
    ollamaMaxTokens: 1200,
    geminiTimeoutMs: 12000,
    openaiTimeoutMs: 12000,
    ollamaTimeoutMs: 4000,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        markdown: { type: 'STRING' },
        reminders: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              title: { type: 'STRING' },
              date: { type: 'STRING' },
              time: { type: 'STRING' },
              tag: { type: 'STRING' }
            },
            required: ['title', 'date', 'time', 'tag']
          }
        }
      },
      required: ['title', 'markdown', 'reminders']
    }
  });
}
