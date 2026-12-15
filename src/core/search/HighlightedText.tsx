import { splitTextByMatchedTerms } from './searchEngine';

export function HighlightedText({
  text,
  terms,
  markClassName = 'note-match-mark'
}: {
  text: string;
  terms?: string[];
  markClassName?: string;
}) {
  if (!terms || terms.length === 0) {
    return <>{text}</>;
  }
  const parts = splitTextByMatchedTerms(text, terms);
  return (
    <>
      {parts.map((part, idx) =>
        part.matched ? (
          <mark key={idx} className={markClassName}>
            {part.text}
          </mark>
        ) : (
          <span key={idx}>{part.text}</span>
        )
      )}
    </>
  );
}
