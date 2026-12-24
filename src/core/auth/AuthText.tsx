import { useEffect, useRef, type ReactNode } from 'react';

interface AuthTextProps {
  /** What went wrong, in red. */
  wrong?: string | null;
  /** What went well. */
  done?: string | null;
  children: ReactNode;
}

/** The sentence under a title. The answer to the last try takes its place, so nothing below it moves. */
export function AuthText({ wrong, done, children }: AuthTextProps) {
  const place = useRef<HTMLParagraphElement>(null);
  const answer = wrong || done;
  // On a phone the keyboard may have pushed the top of the window out of sight.
  useEffect(() => {
    if (answer) place.current?.scrollIntoView({ block: 'nearest' });
  }, [answer]);
  if (!answer) return <p className="dialog-text auth-text">{children}</p>;
  return (
    <p key={answer} ref={place} role="alert" className={`dialog-text auth-text ${wrong ? 'is-wrong' : 'is-done'}`}>
      {answer}
    </p>
  );
}
