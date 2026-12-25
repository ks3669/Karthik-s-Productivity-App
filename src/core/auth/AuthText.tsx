import { useEffect, useRef, type ReactNode } from 'react';

interface AuthTextProps {
  /** What went wrong, in red. */
  wrong?: string | null;
  /** What went well. */
  done?: string | null;
  /** What is good to know, and nobody's mistake. */
  told?: ReactNode;
  children: ReactNode;
}

/** The sentence under a title. The answer to the last try takes its place, so nothing below it moves. */
export function AuthText({ wrong, done, told, children }: AuthTextProps) {
  const place = useRef<HTMLParagraphElement>(null);
  const answer = wrong || done || told;
  // On a phone the keyboard may have pushed the top of the window out of sight.
  useEffect(() => {
    if (answer) place.current?.scrollIntoView({ block: 'nearest' });
  }, [answer]);
  return (
    <div className="dialog-text auth-text">
      {/* Invisible, but it keeps its room: the answer may be shorter. */}
      <p className={answer ? 'invisible' : undefined}>{children}</p>
      {answer && (
        <p
          key={typeof answer === 'string' ? answer : 'told'}
          ref={place}
          role="alert"
          className={wrong ? 'is-wrong' : done ? 'is-done' : 'is-told'}
        >
          {answer}
        </p>
      )}
    </div>
  );
}
