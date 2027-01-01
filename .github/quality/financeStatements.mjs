import { readFileSync } from 'node:fs';

// The made-up statements that the walks of Finance take in, read a second time and without the app. So whatever a page says
// can be counted again from the file of the bank.

const FOLDER = 'src/domain/finance/read/samples/';

/** The cells of a CSV file, line by line. */
export function cells(text) {
  const lines = [[]];
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^,\r\n]*))(,|\r?\n|$)/g)) {
    lines.at(-1).push(quoted?.replaceAll('""', '"') ?? plain);
    if (end === '') break;
    if (end !== ',') lines.push([]);
  }
  return lines.filter(line => line.length > 1);
}
export const cents = words => Math.round(Number(words.replace(/[$,+]/g, '')) * 100);
const isoDay = day => day.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, '$3-$1-$2');
/** A file and its lines. `where` says in which columns day, words, amount and kind of movement are. */
const read = (name, where, text = readFileSync(FOLDER + name, 'utf8')) => ({
  /** What the chooser of files gets. */
  file: { name, mimeType: 'text/csv', buffer: Buffer.from(text) },
  lines: cells(text).slice(1).map(line => {
    const [day, description, amount, type] = where.map(at => line[at]);
    return { date: isoDay(day), description, amount: cents(amount), type };
  })
});

/** Three months of one bank account. */
export const ACCOUNT = read('checking-three-months.csv', [1, 2, 3, 4]);
/** The same three months of one person: the account of the bank, and the credit card that is paid from it. */
export const BANK = read('chase4821_sam-bank.csv', [1, 2, 3, 4]);
export const CARD = read('chase9931_sam-card.csv', [0, 2, 5, 4]);
/** A day later the same person has paid a fee to an office with that card, and nothing else. */
export const OFFICE = read('chase9931_sam-january.csv', [0, 2, 5, 4], `Transaction Date,Post Date,Description,Category,Type,Amount,Memo
01/01/2027,01/02/2027,USCIS PHOENIX AZ,Professional Services,Sale,-760.00,
`);

/**
 * What only these statements know: two of their words side by side, their long numbers and their larger amounts. One word
 * alone can also stand in the app, like "payment".
 */
function onlyIn(statements) {
  const all = new Set(statements.map(({ file }) => file.name.slice(0, -4).replace(/[^a-z0-9]/g, '.')));
  for (const { description, amount } of statements.flatMap(({ lines }) => lines)) {
    const words = description.match(/[A-Za-z]+|\d+/g);
    words.forEach((word, i) => {
      if (/^\d{6,}$/.test(word)) all.add(`(?<!\\d)${word}(?!\\d)`);
      if (i && (words[i - 1] + word).length >= 8 && /[A-Z]{3}/i.test(words[i - 1] + word)) all.add(`${words[i - 1]}[^A-Za-z0-9]{1,8}${word}`);
    });
    if (Math.abs(amount) >= 10_000) all.add(`(?<![\\d.])${(Math.abs(amount) / 100).toFixed(2).replace('.', '\\.')}(?!\\d)`);
  }
  return new RegExp([...all].join('|'), 'i');
}
/** The same text as it is, as an address writes it, and what is packed in Base64, wherever that begins. */
function unpacked(text) {
  const all = [text];
  try { all.push(decodeURIComponent(text.replaceAll('+', ' '))); } catch { /* Not an address. */ }
  for (const [packed] of text.matchAll(/[A-Za-z0-9+/_-]{16,}/g))
    for (let from = 0; from < 4; from += 1) all.push(Buffer.from(packed.slice(from), 'base64').toString('latin1'));
  return all;
}
/** Looks for a piece of these statements in a text: `plain` as somebody would read it, and `packed` also where it is written in another way. */
export function searchFor(...statements) {
  const pieces = onlyIn(statements);
  const plain = text => text.match(pieces)?.[0];
  return { plain, packed: text => unpacked(text).map(plain).find(Boolean) };
}
