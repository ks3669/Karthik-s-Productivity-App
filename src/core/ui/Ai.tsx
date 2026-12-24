import { useId, type ReactNode } from 'react';

/** Three slim stars, each one a clear step smaller than the one before. */
export function Stars() {
  const ink = `stars${useId().replace(/\W/g, '')}`;
  return (
    <svg
      className="ai-stars"
      viewBox="0 0 27.1 24"
      aria-hidden="true"
      fill={`url(#${ink})`}
      stroke={`url(#${ink})`}
      strokeWidth="0.95"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id={ink} x1="0" y1="6" x2="25" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: 'var(--ai-light)' }} />
          <stop offset="0.55" style={{ stopColor: 'var(--ai)' }} />
        </linearGradient>
      </defs>
      <path d="M8.2 8.03C8.94 13 10.86 15.02 15.6 15.8C10.86 16.58 8.94 18.6 8.2 23.57C7.46 18.6 5.54 16.58 0.8 15.8C5.54 15.02 7.46 13 8.2 8.03Z" />
      <path d="M17.6 3.43C18.18 6.94 19.56 8.39 22.9 9C19.56 9.61 18.18 11.06 17.6 14.57C17.02 11.06 15.64 9.61 12.3 9C15.64 8.39 17.02 6.94 17.6 3.43Z" />
      <path d="M23.4 0.44C23.82 2.52 24.62 3.36 26.6 3.8C24.62 4.24 23.82 5.08 23.4 7.16C22.98 5.08 22.18 4.24 20.2 3.8C22.18 3.36 22.98 2.52 23.4 0.44Z" />
    </svg>
  );
}

/**
 * Words for what one of our models decided: the search model on our server, or the small one on the
 * device with its categories and its memory. Never for a rule, a list of words or counting, so that
 * nobody has to ask whether it is real. Only the words are pink: no box, no card.
 */
export function Ai({ children }: { children: ReactNode }) {
  return (
    <span className="ai">
      <Stars />
      {children}
    </span>
  );
}
