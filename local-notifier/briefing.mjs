import { sharedLlmClient, stripJsonCodeFences } from './llmClient.mjs';

const SYSTEM_PROMPT = [
  'You are a concise personal productivity coach.',
  'Given compact Today, Tomorrow, Pomodoro, and Notes data,',
  'return ONLY valid JSON with 1 string key: "nudge".',
  'Write 1 short actionable sentence (max 20 words) highlighting the single best next action.',
  'Never invent tasks not present in the input.'
].join(' ');

export function parseBriefingJson(rawText) {
  const cleaned = stripJsonCodeFences(rawText);
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed.nudge === 'string' && parsed.nudge.trim()) {
      return {
        nudge: parsed.nudge.trim()
      };
    }
  } catch {
    // Ignore malformed JSON.
  }
  return null;
}

export async function generateAiBriefing(payload) {
  return sharedLlmClient.generateJson({
    label: 'AI Briefing',
    systemPrompt: SYSTEM_PROMPT,
    input: payload,
    parser: parseBriefingJson,
    temperature: 0.3,
    geminiMaxTokens: 120,
    openaiMaxTokens: 60,
    ollamaMaxTokens: 60,
    geminiTimeoutMs: 8000,
    openaiTimeoutMs: 8000,
    ollamaTimeoutMs: 2500,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        nudge: { type: 'STRING' }
      },
      required: ['nudge']
    }
  });
}
