/**
 * Picks the sentence of a note that says best what it is about. It never writes one, so every word
 * is the person's own, and it needs no model: only the five signs in `worth`.
 *
 * Tried on 92 made-up notes by two writers (`noteGist.examples.json`): a good line for 73, a useless one
 * for 1. The first words of a note did that for 33 and 39. The search model of this app, asked to pick,
 * was worse than these signs, and added almost nothing to them.
 */
export const tidy = (text: string | null): string => (text ?? '').replace(/\s+/g, ' ').trim();

const SHORT_FORM = /(?:^|[\s(])(?:\p{L}|\d{1,2}|mr|mrs|ms|dr|prof|st|vs|etc|approx|no|nr|ca|bzw|usw|sra?|mme|e\.g|i\.e|z\.b)\.$/iu;

/** Sentences, also those that begin with a small letter. "Dr. Lee" and "3. Januar" stay in one piece. */
export function sentences(text: string): string[] {
  const found: string[] = [];
  let start = 0;
  for (const { index, 0: end } of text.matchAll(/[.!?…।]+["')\]»”]*\s+|[。！？]+/gu)) {
    const piece = text.slice(start, index + end.length).trim();
    if (SHORT_FORM.test(piece)) continue;
    found.push(piece);
    start = index + end.length;
  }
  return [...found, text.slice(start).trim()].filter(Boolean);
}

// What people write around the thing that matters, in the languages the notes were tried in.
const MATTERS = [
  // Settled, or the point of it all.
  /\b(?:agreed|decided|decision|settled|conclusion|result|in short|summary|main (?:point|thing|idea)|the point|bottom line|turns out|important|key|goal|plan(?:ning)? (?:is|to)|moved? to|chose|picked|going with|go with|approved|confirmed|diagnos\w+|beschlossen|entschieden|wichtig|ergebnis|ziel|decidido|decidimos|importante|acordamos|décidé|objectif)\b/i,
  // Still to be done.
  /\b(?:need(?:s|ed)? to|must|have to|has to|should|don'?t forget|remember to|deadline|due|until|no later than|before|by (?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|the end|end|tomorrow|next)\w*|muss|müssen|bis|soll(?:en)?|hay que|tengo que|tenemos que|antes de|il faut|doit|avant)\b/i,
  // A reason or a condition.
  /\b(?:because|so that|therefore|which means|means that|that'?s why|instead of|otherwise|only if|unless|not .{3,40} but|rather than|sonst|weil|damit|deshalb|nur wenn|porque|para que|si no|parce que|donc|sinon|sauf si)\b/i,
  // What somebody wants or found out.
  /\b(?:in the end|finally|after all|i(?:'m| am) (?:going to|afraid|glad|proud)|i(?:'ll| will| want| would| tend)|i (?:realise|realize|noticed|learned|think we should)|we (?:will|want|take|go)|wants? (?:me|us|to)|offer(?:ed|s)|let'?s|only one|above all|the best|instead|ich (?:will|werde|möchte)|wir (?:wollen|werden|nehmen|fahren)|am ende|quiero|voy a|vamos (?:a|del|al|el)|al final|je (?:veux|vais)|nous (?:allons|prenons)|finalement)\b/i,
  // News that changes something.
  /\b(?:cancell?ed|failed|passed|leaving|leaves|broken|expires?|starts?|starting|ends?|costs?|raise[ds]?|accepted|rejected|postponed|closed|replace|abgesagt|kaputt|kündig\w+|beginnt|cancelad\w|empieza|termina|annulé\w*|commence)\b/i
];
// How the day went says little about what is in the note.
const SMALL_TALK =
  /^(?:ok(?:ay)?\b|hi\b|hey\b|hello\b|so,|anyway|btw\b|also\b|well,|lol|haha|not sure|whatever|weather|sorry|test\b)|\b(?:late start|waited|was late|was missing|no answer|as (?:always|usual)|small talk|chatted|version \d|session \d|(?:called|met|talked|spoke|went|video call|read) (?:at|with|to|on|for|through)|hablé con|gesprochen mit|parlé avec|slept|on the train|on the way)\b/i;
// A list of notes is seen by whoever looks at the screen.
const SECRET =
  /\b(?:passwords?|passwor[td]|passphrase|passcode|pin|pwd|contraseña|mot de passe|kennwort|iban|cvv|(?:door|alarm|gate|access|security|recovery|login) ?codes?)\b/i;

/** The words that carry meaning, cut short so that "book" and "booking" count as one. */
const roots = (text: string) => [
  ...new Set((text.toLowerCase().match(/[\p{L}\p{M}\p{N}]{4,}/gu) ?? []).map((word) => word.slice(0, 6)))
];

/** How much each sentence says about the note, counted in words: a longer one says more, up to a point. */
function worth(title: string, texts: string[]): number[] {
  const all = texts.map(roots);
  const uses = new Map<string, number>();
  all.flat().forEach((root) => uses.set(root, (uses.get(root) ?? 0) + 1));
  const named = new Set(roots(title));
  return texts.map((text, at) => {
    const own = all[at] ?? [];
    const matters = MATTERS.filter((sign) => sign.test(text)).length;
    const inTitle = own.filter((root) => named.has(root)).length;
    const elsewhere = own.filter((root) => (uses.get(root) ?? 0) > 1).length;
    return Math.min(24, text.split(' ').length) + 5 * Math.min(2, matters) + 4 * Math.min(2, inTitle) +
      1.5 * Math.min(4, elsewhere) - (SMALL_TALK.test(text) ? 3 : 0);
  });
}

/** Shopping, packing, films: no line can speak for the others. */
const isList = (lines: string[]) => lines.length > 1 && lines.every((line) => line.split(' ').length < 10);

const inOneRow = (lines: string[]) =>
  lines.reduce((all, line) => `${all}${/[.!?:;,…]$/.test(all) ? ' ' : ' · '}${line}`);

const LONGEST = 320;
// The two lines of a row on a phone. A note that is no longer than that is shown whole, in its own order.
const FITS = 90;
// A sentence shorter than this leaves room for the next best one, also on a phone.
const SHORT = 60;

/** What to show for these lines of a note. */
export function gist(title: string, lines: string[]): string {
  const open = lines.filter((line) => !SECRET.test(line));
  if (!open.length) return lines.length ? 'Open it to read this one' : '';
  const whole = inOneRow(open);
  if (whole.length <= FITS || isList(open)) return whole.slice(0, LONGEST);
  // Reading all of a very long note would hold up the list. Its first 300 sentences are plenty.
  const texts = open.flatMap(sentences).slice(0, 300);
  const points = worth(title, texts);
  const [best, next] = texts.map((text, at) => ({ text, points: points[at] ?? 0 })).sort((a, b) => b.points - a.points);
  if (!best) return '';
  const both = next && best.text.length < SHORT ? `${best.text.replace(/\.$/, '')} · ${next.text}` : best.text;
  return both.slice(0, LONGEST);
}
