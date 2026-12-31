/**
 * One thin bar that begins at the left. `part` is its length, from 0 to 1. The number always stands beside it in words,
 * so a screen reader skips the bar.
 */
export function Bar({ part, tone = 'area' }: { part: number; tone?: 'area' | 'out' }) {
  // Something very small still shows as a point.
  const length = part > 0 ? Math.min(100, Math.max(0.8, part * 100)) : 0;
  return (
    <svg className="finance-bar" data-tone={tone} aria-hidden="true">
      <rect width={`${length}%`} height="100%" rx="3" />
    </svg>
  );
}
