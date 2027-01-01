import { ADDRESS_MAY_LEAVE } from './mayLeave';
import { isAnswer, isAsk, type Answer, type Ask } from './types';

/** A look takes a second or two. Whoever has waited this long gets no answer any more. */
const PATIENCE_MS = 30_000;

/**
 * The answer with its moment in the time of this device. Its clock can go wrong, and then a page that was read just now
 * would seem to be hours old. The server says with every answer what time it is there, so only the distance counts.
 */
function inOurTime(answer: Answer, serverSays: string | null): Answer {
  if (!('read' in answer)) return answer;
  const there = Date.parse(serverSays ?? '');
  if (Number.isNaN(there)) return answer;
  const age = Math.max(0, there - Date.parse(answer.read));
  return { ...answer, read: new Date(Date.now() - age).toISOString() };
}

/**
 * The one request of Finance that says something about a statement, and only after a press. It holds the name of the
 * company and nothing else: no amount, no account, no sign-in, no word about the person. Null when no answer came that
 * can be trusted.
 */
export async function askForPrices(ask: Ask, signal: AbortSignal): Promise<Answer | null> {
  if (!isAsk(ask) || ('site' in ask && !ADDRESS_MAY_LEAVE) || signal.aborted) return null;
  const end = new AbortController();
  const stop = () => end.abort();
  const timer = setTimeout(stop, PATIENCE_MS);
  signal.addEventListener('abort', stop);
  try {
    const response = await fetch('/api/price-check', {
      method: 'POST',
      credentials: 'omit',
      // What is sent must not travel on to another address.
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('site' in ask ? { site: ask.site } : { name: ask.name }),
      signal: end.signal
    });
    // 429 comes with an answer as well: that there were too many checks.
    if (!response.ok && response.status !== 429) return null;
    const answer: unknown = await response.json();
    return isAnswer(answer) ? inOurTime(answer, response.headers.get('date')) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}
