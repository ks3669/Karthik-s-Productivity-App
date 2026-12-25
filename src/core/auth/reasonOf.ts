/**
 * What went wrong, in words. Without a connection a browser only says "Failed to fetch" or "Load failed",
 * so then it is `offline` that is shown.
 */
export function reasonOf(
  error: unknown,
  otherwise: string,
  offline = 'Could not reach the sign-in service. Check your connection and try again.'
): string {
  if (error instanceof TypeError) return offline;
  return error instanceof Error ? error.message : otherwise;
}
