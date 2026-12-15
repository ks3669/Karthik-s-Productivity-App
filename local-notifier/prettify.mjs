const PRETTIFY_SYSTEM_PROMPT = [
  'You restructure messy notes/documents cleanly and extract explicit action items or deadlines.',
  'Return ONLY valid JSON with 3 keys: "title" (string), "markdown" (string), "reminders" (array).',
  'In "markdown", organize facts faithfully using #, ##, bullet lists (- ), numbered outlines (1. ), and checklists (- [ ] ).',
  'Do NOT omit key facts or invent new tasks not present in the input.',
  'In "reminders" (max 8 items), extract ONLY concrete deadlines/action items, each with:',
  '"title" (short clear task), "date" (YYYY-MM-DD using todayIso context or "" if unscheduled),',
  '"time" (24h HH:MM or ""), "tag" ("General", "Today", or "Urgent").'
].join(' ');

export function parsePrettifyJson(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');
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

async function callGeminiPrettify(input) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: PRETTIFY_SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 1400,
        thinkingConfig: { thinkingLevel: 'minimal' },
        responseMimeType: 'application/json',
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
      }
    })
  });
  if (!res.ok) {
    console.warn(`[AI Prettify] Gemini ${model} failed with HTTP ${res.status}`);
    return null;
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  const parsed = parsePrettifyJson(text);
  return parsed ? { ...parsed, source: 'gemini' } : null;
}

async function callOpenAIPrettify(input) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 1400,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: PRETTIFY_SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify(input) }
      ]
    })
  });
  if (!res.ok) return null;
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  const parsed = parsePrettifyJson(text);
  return parsed ? { ...parsed, source: 'openai' } : null;
}

async function callOllamaPrettify(input) {
  if (process.env.VERCEL && !process.env.OLLAMA_URL) return null;
  const baseUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const model = process.env.OLLAMA_MODEL || 'llama3.2:3b';

  try {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        options: { temperature: 0.2, num_predict: 1200 },
        messages: [
          { role: 'system', content: PRETTIFY_SYSTEM_PROMPT },
          { role: 'user', content: JSON.stringify(input) }
        ]
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.message?.content;
    const parsed = parsePrettifyJson(text);
    return parsed ? { ...parsed, source: 'ollama' } : null;
  } catch {
    return null;
  }
}

export async function generatePrettifiedNote(input) {
  const fromGemini = await callGeminiPrettify(input).catch(() => null);
  if (fromGemini) return fromGemini;

  const fromOpenAI = await callOpenAIPrettify(input).catch(() => null);
  if (fromOpenAI) return fromOpenAI;

  const fromOllama = await callOllamaPrettify(input).catch(() => null);
  if (fromOllama) return fromOllama;

  return null;
}
