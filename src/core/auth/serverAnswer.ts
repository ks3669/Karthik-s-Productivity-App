/**
 * Reads an answer of our server. It always gives its reason in a sentence. When the host itself refuses, or
 * somebody on the way, there may be an object in its place, a web page or nothing. Then there is no reason.
 */
export async function serverAnswer<Answer extends object>(
  res: Response
): Promise<Partial<Answer> & { error?: string; code?: string }> {
  const answer = (await res.json().catch(() => null)) as (Partial<Answer> & { error?: unknown; code?: string }) | null;
  if (!answer || typeof answer !== 'object') return {};
  return { ...answer, error: typeof answer.error === 'string' ? answer.error : undefined };
}
