/**
 * Unified JSON LLM client with automatic provider fallback:
 * Gemini (gemini-3.5-flash-lite) -> OpenAI (gpt-4o-mini) -> Ollama (local).
 */

export function stripJsonCodeFences(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');
}

export class LlmJsonClient {
  /**
   * Calls available LLM providers in cost/speed priority order and parses the first valid response.
   * @template T
   * @param {{
   *   label?: string,
   *   systemPrompt: string,
   *   input: unknown,
   *   parser: (rawText: string) => T | null,
   *   temperature?: number,
   *   geminiMaxTokens?: number,
   *   openaiMaxTokens?: number,
   *   ollamaMaxTokens?: number,
   *   responseSchema?: object,
   *   geminiTimeoutMs?: number,
   *   openaiTimeoutMs?: number,
   *   ollamaTimeoutMs?: number
   * }} opts
   * @returns {Promise<(T & { source: 'gemini' | 'openai' | 'ollama' }) | null>}
   */
  async generateJson(opts) {
    const providers = [
      () => this.#callGemini(opts),
      () => this.#callOpenAI(opts),
      () => this.#callOllama(opts)
    ];

    for (const run of providers) {
      const result = await run().catch(() => null);
      if (result) return result;
    }
    return null;
  }

  async #callGemini(opts) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return null;
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const generationConfig = {
      temperature: opts.temperature ?? 0.3,
      maxOutputTokens: opts.geminiMaxTokens ?? 256,
      thinkingConfig: { thinkingLevel: 'minimal' },
      responseMimeType: 'application/json'
    };
    if (opts.responseSchema) {
      generationConfig.responseSchema = opts.responseSchema;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(opts.geminiTimeoutMs ?? 10000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: opts.systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(opts.input) }] }],
        generationConfig
      })
    });
    if (!res.ok) {
      console.warn(`[${opts.label || 'AI'}] Gemini ${model} failed with HTTP ${res.status}`);
      return null;
    }
    const data = await res.json();
    const candidate = data?.candidates?.[0];
    if (candidate?.finishReason && candidate.finishReason !== 'STOP') return null;
    const text = candidate?.content?.parts?.[0]?.text;
    const parsed = opts.parser(stripJsonCodeFences(text));
    return parsed ? { ...parsed, source: 'gemini' } : null;
  }

  async #callOpenAI(opts) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return null;
    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      signal: AbortSignal.timeout(opts.openaiTimeoutMs ?? 10000),
      body: JSON.stringify({
        model,
        temperature: opts.temperature ?? 0.3,
        max_tokens: opts.openaiMaxTokens ?? 256,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: opts.systemPrompt },
          { role: 'user', content: JSON.stringify(opts.input) }
        ]
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    const parsed = opts.parser(stripJsonCodeFences(text));
    return parsed ? { ...parsed, source: 'openai' } : null;
  }

  async #callOllama(opts) {
    if (process.env.VERCEL && !process.env.OLLAMA_URL) return null;
    const baseUrl = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
    const model = process.env.OLLAMA_MODEL || 'llama3.2:3b';

    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(opts.ollamaTimeoutMs ?? 3500),
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        options: {
          temperature: opts.temperature ?? 0.3,
          num_predict: opts.ollamaMaxTokens ?? 256
        },
        messages: [
          { role: 'system', content: opts.systemPrompt },
          { role: 'user', content: JSON.stringify(opts.input) }
        ]
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.message?.content;
    const parsed = opts.parser(stripJsonCodeFences(text));
    return parsed ? { ...parsed, source: 'ollama' } : null;
  }
}

export const sharedLlmClient = new LlmJsonClient();
