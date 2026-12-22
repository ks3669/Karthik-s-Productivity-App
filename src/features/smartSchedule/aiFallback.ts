import { getValidSupabaseAccessToken } from '../../core/auth/supabaseAuthAdapter';
import { isCloudSyncConfigured } from '../../core/storage/cloudSyncAdapter';
import { toIsoDate } from '../../domain/reminders/schedule';
import { buildSuggestedSchedule } from './scheduleMapper';
import type { AiFallbackResponse, ScheduleSuggestion } from './types';

export type AiFallbackResult =
  | { status: 'ok'; suggestion: ScheduleSuggestion }
  | { status: 'auth-required' }
  | { status: 'unavailable'; message: string };

/**
 * Explicit on-demand Gemini fallback (via /api/smart-schedule -> Gemini -> OpenAI -> Ollama).
 * Only called when the user clicks "Ask AI" — never fires automatically on keystrokes.
 */
export async function requestAiScheduleFallback(
  title: string,
  signal?: AbortSignal
): Promise<AiFallbackResult> {
  const trimmed = title.trim();
  if (!trimmed) {
    return { status: 'unavailable', message: 'Enter a reminder title first.' };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (isCloudSyncConfigured()) {
    const token = await getValidSupabaseAccessToken();
    if (!token) {
      return { status: 'auth-required' };
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const now = new Date();
  const isWeekendToday = now.getDay() === 0 || now.getDay() === 6;

  try {
    const res = await fetch('/api/smart-schedule', {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        title: trimmed.slice(0, 140),
        todayIso: toIsoDate(now),
        isWeekendToday
      })
    });

    if (res.status === 401) {
      return { status: 'auth-required' };
    }
    if (res.status === 429) {
      return { status: 'unavailable', message: 'AI limit reached. Pick a time manually.' };
    }
    if (!res.ok) {
      return { status: 'unavailable', message: 'AI suggestion unavailable right now.' };
    }

    const data = (await res.json()) as AiFallbackResponse;
    if (!data.ok || !data.available || !data.suggestion) {
      return { status: 'unavailable', message: 'AI suggestion unavailable right now.' };
    }

    const s = data.suggestion;
    const built = buildSuggestedSchedule(s.dayType, s.timeOfDay, now);
    return {
      status: 'ok',
      suggestion: {
        source: s.source || 'gemini',
        schedule: built.schedule,
        displayLabel: built.displayLabel,
        category: s.category ?? null,
        dayType: s.dayType,
        confidence: null,
        reason: s.reason
      }
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return { status: 'unavailable', message: 'Could not reach AI right now.' };
  }
}
