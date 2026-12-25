import { splitTextByMatchedTerms } from './searchEngine';

export function HighlightedText({ text, terms }: { text: string; terms?: string[] }) {
  if (!terms || terms.length === 0) {
    return <>{text}</>;
  }
  const parts = splitTextByMatchedTerms(text, terms);
  return (
    <>
      {parts.map((part, idx) =>
        part.matched ? (
          <mark key={idx} className="match">
            {part.text}
          </mark>
        ) : (
          <span key={idx}>{part.text}</span>
        )
      )}
    </>
  );
}
