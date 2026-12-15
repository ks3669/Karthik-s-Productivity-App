const SYSTEM_PROMPT = [
  'You are a concise personal productivity assistant.',
  'Given a small JSON summary of Today, Tomorrow, Pomodoro, Reminders, and Notes,',
  'return ONLY valid JSON with exactly 3 string keys: "today", "tomorrow", "nudge".',
  'Keep all 3 values combined under 45 words total, friendly, direct, and actionable.',
  'Never invent tasks that are not in the input JSON.'
].join(' ');

function parseBriefingJson(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    const parsed = JSON.parse(cleaned);
    if (
      parsed &&
      typeof parsed.today === 'string' &&
      typeof parsed.tomorrow === 'string' &&
      typeof parsed.nudge === 'string'
    ) {
      return {
        today: parsed.today.trim(),
        tomorrow: parsed.tomorrow.trim(),
        nudge: parsed.nudge.trim()
      };
    }
  } catch {
    // Ignore malformed JSON.
  }
  return null;
}

async function callGemini(payload) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }],
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 160,
        responseMimeType: 'application/json'
      }
    })
  });
  if (!res.ok) return null;
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  const parsed = parseBriefingJson(text);
  return parsed ? { ...parsed, source: 'gemini' } : null;
}

async function callOpenAI(payload) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      model,
      temperature: 0.3,
      max_tokens: 160,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify(payload) }
      ]
    })
  });
  if (!res.ok) return null;
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  const parsed = parseBriefingJson(text);
  return parsed ? { ...parsed, source: 'openai' } : null;
}

async function callOllama(payload) {
  if (process.env.VERCEL && !process.env.OLLAMA_URL) return null;
  const baseUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const model = process.env.OLLAMA_MODEL || 'llama3.2:3b';

  try {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(2500),
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        options: { temperature: 0.3, num_predict: 140 },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: JSON.stringify(payload) }
        ]
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.message?.content;
    const parsed = parseBriefingJson(text);
    return parsed ? { ...parsed, source: 'ollama' } : null;
  } catch {
    return null;
  }
}

export async function generateAiBriefing(payload) {
  const fromGemini = await callGemini(payload).catch(() => null);
  if (fromGemini) return fromGemini;

  const fromOpenAI = await callOpenAI(payload).catch(() => null);
  if (fromOpenAI) return fromOpenAI;

  const fromOllama = await callOllama(payload).catch(() => null);
  if (fromOllama) return fromOllama;

  return null;
}
