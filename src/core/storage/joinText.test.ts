// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { hasWordsOf, joinText, joinUnknown } from './joinText';

/**
 * Writes a text the way the editor stores it. Every line is a row: "- " is a box in a checklist, "x "
 * a ticked one, "* " a line of a list, "# " a heading, and two spaces in front are one step deeper.
 */
function html(...lines: string[]): string {
  const build = (rows: string[]): string => {
    let text = '';
    for (let i = 0; i < rows.length; i += 1) {
      const [, sign, words] = /^([-x*#] )?(.*)$/.exec(rows[i])!;
      if (!sign || sign === '# ') { text += sign ? `<h1>${words}</h1>` : `<p>${words}</p>`; continue; }
      let next = i + 1;
      while (rows[next]?.startsWith('  ')) next += 1;
      const inside = build(rows.slice(i + 1, next).map((row) => row.slice(2)));
      const [type, item] = sign === '* ' ? ['<ul>', `<li><p>${words}</p>${inside}</li>`] : ['<ul data-type="taskList">',
        `<li data-checked="${sign === 'x '}" data-type="taskItem"><label><input type="checkbox"${sign === 'x ' ? ' checked="checked"' : ''}>` +
        `<span></span></label><div><p>${words}</p>${inside}</div></li>`];
      text = text.endsWith('</ul>') && text.lastIndexOf(type) > text.lastIndexOf(type === '<ul>' ? '<ul d' : '<ul>') && i > 0
        && /^[-x*] |^ {2}/.test(rows[i - 1]) ? text.slice(0, -5) + item + '</ul>' : `${text}${type}${item}</ul>`;
      i = next - 1;
    }
    return text;
  };
  return build(lines);
}

const start = html('Trip', 'Train at nine from the main station', '- Tent', '- Two mats', 'See you');

it('writes the same as the editor', () => {
  expect(html('- Milk', '  x Oat', '- Bread', '* One')).toBe('<ul data-type="taskList">' +
    '<li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>Milk</p>' +
    '<ul data-type="taskList"><li data-checked="true" data-type="taskItem"><label><input type="checkbox" checked="checked"><span></span></label>' +
    '<div><p>Oat</p></div></li></ul></div></li><li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label>' +
    '<div><p>Bread</p></div></li></ul><ul><li><p>One</p></li></ul>');
});

describe.each<[string, string[], string[], string[], string[]]>([
  ['a box ticked here, words written there',
    ['Trip', '- Tent', '- Mats'], ['Trip', 'x Tent', '- Mats'], ['Trip', '- Tent', '- Mats', 'Bring the tickets'],
    ['Trip', 'x Tent', '- Mats', 'Bring the tickets']],
  ['a box ticked here, its own words changed there',
    ['- Tent', '- Mats'], ['x Tent', '- Mats'], ['- Tent for three', '- Mats'], ['x Tent for three', '- Mats']],
  ['two boxes, one ticked on each side', ['- Tent', '- Mats'], ['x Tent', '- Mats'], ['- Tent', 'x Mats'], ['x Tent', 'x Mats']],
  ['a tick taken away here, words added there', ['x Tent'], ['- Tent'], ['x Tent', '- Lamp'], ['- Tent', '- Lamp']],
  ['two rows, one changed on each side',
    ['One', 'Two', 'Three'], ['One more', 'Two', 'Three'], ['One', 'Two', 'Three more'], ['One more', 'Two', 'Three more']],
  ['rows next to each other', ['One', 'Two'], ['One more', 'Two'], ['One', 'Two more'], ['One more', 'Two more']],
  ['new rows at the same place', ['- Milk'], ['- Milk', '- Bread'], ['- Milk', '- Eggs'], ['- Milk', '- Bread', '- Eggs']],
  ['the same new row on both sides', ['- Milk'], ['- Milk', '- Eggs', '- Bread'], ['- Milk', '- Eggs'], ['- Milk', '- Eggs', '- Bread']],
  ['one new row that begins like the other one', ['- Tea'], ['- Tea', '- Milk chocolate'], ['- Tea', '- Milk'], ['- Tea', '- Milk chocolate', '- Milk']],
  ['a new list on each side', ['Plan'], ['Plan', '- Milk'], ['Plan', '- Eggs'], ['Plan', '- Milk', '- Eggs']],
  ['the first words of a new note', [], ['From the computer'], ['From the phone'], ['From the computer', 'From the phone']],
  ['a new list below a changed row here, a new box in the old list there',
    ['- Tent', '- Mats'], ['- Tent', '- Two mats', 'Food', '- Bread'], ['- Tent', '- Mats', '- Lamp'], ['- Tent', '- Two mats', '- Lamp', 'Food', '- Bread']],
  ['a new row here, below one that was written anew there',
    ['Shopping', 'Milk'], ['Shopping', 'Bread', 'Milk'], ['Groceries', 'Milk'], ['Groceries', 'Bread', 'Milk']],
  ['a row written anew here, and a new one below it there',
    ['Shopping', 'Milk'], ['Groceries', 'Milk'], ['Shopping', 'Bread', 'Milk'], ['Groceries', 'Bread', 'Milk']],
  ['a row taken out here, another one changed there', ['One', 'Two', 'Three'], ['Two', 'Three'], ['One', 'Two', 'Three more'], ['Two', 'Three more']],
  ['a row taken out here and changed there', ['One', 'Two', 'Three'], ['One', 'Three'], ['One', 'Two more', 'Three'], ['One', 'Two more', 'Three']],
  ['everything taken out here, one row changed there', ['One', 'Two', 'Three'], [], ['One', 'Two more', 'Three'], ['Two more']],
  ['a row taken out here, only ticked there', ['- Tent', '- Mats'], ['- Tent'], ['- Tent', 'x Mats'], ['- Tent']],
  ['a whole list taken out here, only ticked there', ['Trip', '- Tent'], ['Trip'], ['Trip', 'x Tent'], ['Trip']],
  ['a row taken out on both sides', ['One', 'Two', 'Three'], ['One', 'Three'], ['One', 'Three', 'Four'], ['One', 'Three', 'Four']],
  ['two places in one row', ['Train at nine from the main station'], ['Train at ten from the main station'],
    ['Train at nine from the main station, gate 4'], ['Train at ten from the main station, gate 4']],
  ['both write on at the end of one row', ['Tent.'], ['Tent. Two mats.'], ['Tent. And a lamp.'], ['Tent. Two mats. And a lamp.']],
  ['both write on without a space', ['Tent. '], ['Tent. Mats'], ['Tent. Lamp'], ['Tent. Mats Lamp']],
  ['a word goes on here, new words behind it there', ['Tent and two ma'], ['Tent and two mats.'], ['Tent and two ma and a lamp'], ['Tent and two mats. and a lamp']],
  ['one of them has all words of the other', ['Buy'], ['Buy milk'], ['Buy milk and eggs'], ['Buy milk and eggs']],
  ['the same words changed on both sides', ['Train at nine'], ['Train at ten'], ['Train at eleven'], ['Train at ten', 'Train at eleven']],
  ['the same words changed in a ticked row', ['- Milk'], ['x Milk, none left'], ['- Milk 2 l'], ['x Milk, none left 2 l']],
  ['a word taken out right beside new words', ['Buy milk now'], ['Buy now'], ['Buy milk and eggs now'], ['Buy milk and eggs now']],
  ['a word replaced right where the other one went on', ['- Milk'], ['- Bread'], ['- Milk 2 l'], ['- Milk 2 l', '- Bread']],
  ['a word replaced in a row right where the other one went on', ['Call Tom'], ['Call Ann'], ['Call Tom at six'], ['Call Ann', 'Call Tom at six']],
  ['a letter taken out right where the other one went on', ['Two matss'], ['Two mats'], ['Two matss and a lamp'], ['Two mats and a lamp']],
  ['the last letter of a word taken out there', ['Two m'], ['Two '], ['Two m and a lamp'], ['Two  and a lamp']],
  ['one of them went on in the words of both', ['Buy'], ['Buy milk, please'], ['Buy milk'], ['Buy milk, please']],
  ['two sentences that begin alike', ['Tent.'], ['Tent. Two mats.'], ['Tent. Two lamps.'], ['Tent. Two mats. Two lamps.']],
  ['a row cut in two here, changed there', ['Tent and mats for two'], ['Tent', 'and mats for two'], ['Tent and mats for two people'], ['Tent', 'and mats for two people']],
  ['a row cut in two here, words added at its end there', ['Tent and mats'], ['Tent', 'and mats'], ['Tent and mats and a lamp'], ['Tent', 'and mats and a lamp']],
  ['a box cut in two here with new words, ticked and changed there', ['- Tent and mats', '- Food'], ['- Tent, old', '- and mats', '- Food'],
    ['x Big Tent and mats', '- Food'], ['x Big Tent, old', '- and mats', '- Food']],
  ['words in front here, the first word taken out there, below a new row that begins with the same letter', ['Bring milk and bread'],
    ['Please Bring milk and bread'], ['Butter', 'milk and bread'], ['Butter', 'Please Bring milk and bread']],
  ['two rows put together here, a new one between them there', ['One', 'Two'], ['One Two'], ['One', 'Between', 'Two'], ['One Two', 'Between']],
  ['a heading here, more words there', ['Plan', 'Text'], ['# Plan', 'Text'], ['Plan for May', 'Text'], ['# Plan for May', 'Text']],
  ['a list made of rows here, more words there', ['Milk', 'Eggs'], ['- Milk', '- Eggs'], ['Milk', 'Eggs, ten'], ['- Milk', '- Eggs, ten']],
  ['a list made into boxes here, a new line there', ['* Milk', '* Eggs'], ['- Milk', '- Eggs'], ['* Milk', '* Bread', '* Eggs'], ['- Milk', '- Bread', '- Eggs']],
  ['boxes made into a plain list here, a tick and a new box there', ['- Tent', '- Mats'], ['* Tent', '* Mats'], ['x Tent', '- Lamp', '- Mats'],
    ['* Tent', '* Lamp', '* Mats']],
  ['a list made of the last row here, a new row below it there', ['Tent'], ['- Tent'], ['Tent', 'Bring food'], ['- Tent', 'Bring food']],
  ['a new row below the last one here, a list made of that one there', ['Tent'], ['Tent', 'Bring food'], ['- Tent'], ['- Tent', 'Bring food']],
  ['a row gone here that looks like a new line of a list, and another list there', ['Milk'], ['Shop', '- Mint'], ['Milk', 'Later', '- Tea'],
    ['Shop', '- Mint', 'Later', '- Tea']],
  ['words in front of a short row here, and the same and more around it there', ['Milk'], ['Fresh Milk'], ['Fresh cold Milk today'], ['Fresh cold Milk today']],
  ['a new list on each side, and the row above it made shorter here', ['Plan 1'], ['Plan', '- Tent 1'], ['Plan 1', '- Lamp'], ['Plan', '- Tent 1', '- Lamp']],
  ['a word taken out here that is bold there', ['Buy fresh milk'], ['Buy milk'], ['Buy <strong>fresh</strong> milk'], ['Buy <strong>fresh</strong> milk']],
  ['a word made bold here that is taken out there', ['Buy fresh milk'], ['Buy <strong>fresh</strong> milk'], ['Buy milk'], ['Buy <strong>fresh</strong> milk']],
  ['a step below a box here, its words changed there', ['- Tent', '- Mats'], ['- Tent', '  - Pegs', '- Mats'], ['- Tent for two', '- Mats'],
    ['- Tent for two', '  - Pegs', '- Mats']],
  ['one more step on each side', ['- Tent', '  - Pegs'], ['- Tent', '  - Pegs', '  - Ropes'], ['- Tent', '  - Pegs', '  - Bag'], ['- Tent', '  - Pegs', '  - Ropes', '  - Bag']],
  ['bold words here, more of them there', ['Bring the tickets'], ['Bring the <strong>tickets</strong>'], ['Bring the tickets and food'],
    ['Bring the <strong>tickets</strong> and food']],
  ['bold words that would cross', ['one two three four'], ['<strong>one two three</strong> four'], ['one two <em>three four</em>'], ['one two three four']],
  ['a row cut in two here, in words that are bold there', ['one two three'], ['one two', 'three'], ['one <strong>two three</strong>'], ['one two', 'three']],
  ['an emoji and other letters', ['Fête 🎉'], ['Fête 🎉 à midi'], ['Grande Fête 🎉'], ['Grande Fête 🎉 à midi']]
])('%s', (_name, base, first, second, both) => {
  it('has the words of both', () => {
    expect(joinText(html(...base), html(...first), html(...second))).toBe(html(...both));
  });
});

it.each<[string, string, string, string]>([
  ['a list was made of one row here, and one added in front of it there', html('- One', '- Two'), html('One', 'Two'), html('- One', '- Between', '- Two')],
  ['very old notes are only words', 'Start', 'One', 'Two'],
  ['a list was taken away here, and one added to it there', html('Trip', '- Tent'), html('Trip'), html('Trip', '- Tent', '- Mats')]
])('gives up when %s', (_name, base, first, second) => {
  expect(joinText(base, first, second)).toBeNull();
});

describe('two people who write at the same place of one row', () => {
  // Both ways round: the one whose words stand first can be the one who saves first or second.
  it.each<[string, string, string, string, string, string?]>([
    ['sentences with the same short word', 'Tent.', 'Tent. Take the', 'Tent. The lamp is in the car.', 'Tent. Take the The lamp is in the car.', 'Tent. The lamp is in the car. Take the'],
    ['a word that is in the sentence of the other one', 'Buy', 'Buy the', 'Buy a map for the trip', 'Buy the a map for the trip', 'Buy a map for the trip the'],
    ['a word that goes on, and a sentence behind it', 'Take th', 'Take the umbrella.', 'Take th The bag is in the car.', 'Take the umbrella. The bag is in the car.'],
    ['the first letter of each in front of a word', 'Milk', 'TMilk', 'BMilk', 'T BMilk', 'B TMilk'],
    ['the first letter in front of a word that begins with it, and words of the other one', 'Milk', 'MMilk', 'Tea, bMilk', 'M Tea, bMilk', 'Tea, b MMilk'],
    ['one more letter in front of a word, and words of the other one behind it', 'umMilk', 'umbMilk', 'um We meetMilk', 'umb We meetMilk'],
    ['a letter in front of a word, and whole words there', 'Take Milk', 'Take tMilk', 'Take We meet Milk', 'Take t We meet Milk', 'Take We meet tMilk'],
    ['a letter between two spaces, and whole words there', 'Take  Milk', 'Take t Milk', 'Take  We meet  Milk', 'Take t We meet  Milk', 'Take  We meet t Milk'],
    ['a space behind a word that is in both sentences', 'TakeMilk', 'Take Milk', 'Take a photo. TakeMilk', 'Take a photo. Take Milk'],
    ['only a space so far, and a sentence', 'Tent', 'Tent ', 'Tent Lamp', 'Tent  Lamp'],
    ['the same first letter, because both are just beginning', 'Plan', 'Plan t', 'Big Plan t', 'Big Plan t t'],
    ['another end of one word each', 'Mat', 'Mats', 'Mate', 'Mats</p><p>Mate', 'Mate</p><p>Mats'],
    ['another word instead of one, and words in front of it', 'Buy milk', 'Buy bread', 'Buy fresh milk', 'Buy bread</p><p>Buy fresh milk', 'Buy fresh milk</p><p>Buy bread']
  ])('has %s', (_name, base, one, two, both, otherWay = both) => {
    const text = (row: string) => `<p>${row}</p>`;
    expect(joinText(text(base), text(one), text(two), true)).toBe(text(both));
    expect(joinText(text(base), text(two), text(one), true)).toBe(text(otherWay));
  });

  it.each<[string, string, string, string, string]>([
    ['bold words', 'Tea <strong>Mats</strong> big', 'Tea and<strong> Mats too</strong> big', 'Tea  then<strong> Mats</strong> big', 'Tea and then<strong> Mats too</strong> big'],
    ['a row of spaces', '<strong>Tent</strong> big', '<strong>Tent</strong>s   big too', '<strong>Tent</strong>  new big ', '<strong>Tent</strong>s  new   big too']
  ])('keeps their words apart beside %s when it may have arrived before', (_name, base, one, two, both) => {
    expect(joinText(`<p>${base}</p>`, `<p>${one}</p>`, `<p>${two}</p>`)).toBe(`<p>${both}</p>`);
  });

  it('has a change only once when it may have arrived before', () => {
    const [base, once, twice] = ['Buy big mats', 'Buy mats', 'Buy mats and the lamp'].map((row) => `<p>${row}</p>`);
    expect(joinText(base, twice, once)).toBe(twice);
    expect(joinText('<p>Buy</p>', twice, once)).toBe(twice);
    expect(joinText('<p>Buy</p>', twice, once, true)).toBe('<p>Buy mats and the lamp mats</p>');
  });
});

describe('two versions of which nobody knows what they were made from', () => {
  it.each<[string, string[], string[], string[]]>([
    ['the same', ['Trip', '- Tent'], ['Trip', '- Tent'], ['Trip', '- Tent']],
    ['one that somebody went on with', ['Buy mi'], ['Buy milk and bread', 'Call Anna'], ['Buy milk and bread', 'Call Anna']],
    ['words of their own in one row', ['Take the big tent along'], ['Take the tent and mats along'], ['Take the big tent and mats along']],
    ['rows of their own', ['Trip', 'Tent'], ['Trip', 'Mats'], ['Trip', 'Tent', 'Mats']],
    ['a box ticked in one, and a row more in the other one', ['x Tent', '- Mats'], ['- Tent', '- Mats', '- Lamp'], ['x Tent', '- Mats', '- Lamp']],
    ['nothing in common', ['One'], ['Two'], ['One', 'Two']]
  ])('%s', (_name, one, two, both) => {
    expect(joinUnknown(html(...one), html(...two))).toBe(html(...both));
  });

  it('are put together better with a guess, but not when a word of that is missing', () => {
    const [one, two] = [html('Milk today', 'Tent'), html('Fresh Milk', 'Tent')];
    expect(joinUnknown(one, two, html('Milk', 'Tent'))).toBe(html('Fresh Milk today', 'Tent'));
    expect(joinUnknown(one, html('Tent'), html('Milk', 'Tent'))).toBe(one);
  });

  it('have what they share only once, also when that is more than the guess', () => {
    const [one, two] = [html('Bread and cold milk for all'), html('Fruit and cold milk for all')];
    expect(joinUnknown(one, two, html('milk for all'))).toBe(joinUnknown(one, two));
    expect(joinUnknown(one, two, html('milk for all'))?.match(/cold/g)).toHaveLength(1);
  });
});

it('has the rows of both when both wrote a long text anew', () => {
  const many = (letter: string) => Array.from({ length: 101 }, (_, i) => `${letter}${i}`);
  expect(joinText(html(...many('a')), html(...many('b')), html(...many('c')))).toBe(html(...many('b'), ...many('c')));
});

it('has one row with both changes, also when that row is a whole speech', () => {
  const speech = Array.from({ length: 5000 }, (_, i) => `word${(i * 7919) % 5003}`).join(' ');
  expect(joinText(html(speech), html(`${speech} at the end`), html(`At the start ${speech}`))).toBe(html(`At the start ${speech} at the end`));
});

it('has nothing to do when only one of them changed the text', () => {
  const next = html('Something else');
  expect(joinText(start, next, start)).toBe(next);
  expect(joinText(start, start, next)).toBe(next);
  expect(joinText(start, next, next)).toBe(next);
});

it('knows a tick in a list that was not made in the editor', () => {
  const imported = '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Tent</p></li><li data-type="taskItem" data-checked="false"><p>Mats</p></li></ul>';
  expect(joinText(imported, html('x Tent', '- Mats'), html('- Tent', '- Mats', '- Lamp'))).toBe(html('x Tent', '- Mats', '- Lamp'));
});

describe('two people who change a text at random places', () => {
  /** The same numbers every time, so that a failure can be repeated. */
  function dice(seed: number) {
    let state = seed * 7919;
    return (sides: number) => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return Math.floor((state / 2 ** 32) * sides);
    };
  }
  /** Changes some rows the way a person does. Every new word is used once. `keepsLists` never takes a row out of a list. */
  function write(rows: string[], name: string, roll: (sides: number) => number, keepsLists = false): string[] {
    const next = [...rows];
    for (let i = 0, count = 1 + roll(4); i < count; i += 1) {
      const at = roll(next.length || 1);
      const [, sign = '', words = ''] = /^( *(?:[-x*#] )?)(.*)$/.exec(next[at] ?? '')!;
      const list = words.split(' ').filter(Boolean);
      const place = roll(list.length + 1);
      const word = `${name}${i}${roll(2) ? '' : ','}`;
      switch (keepsLists ? 2 + roll(8) : roll(10)) {
        case 0: next.splice(at, 1); break;
        case 1: next[at] = (sign.trim() ? '' : '- ') + words; break;
        case 2: next.splice(at + 1, 0, `${sign}${word}`); break;
        case 3: next[at] = toggled(next[at] ?? word); break;
        case 4: if (list.length > 1) list.splice(place, 1); next[at] = sign + list.join(' '); break;
        case 5: list.splice(place, 1, word); next[at] = sign + list.join(' '); break;
        case 6: next.splice(at, 1, sign + list.slice(0, place).join(' '), sign + list.slice(place).join(' ')); break;
        case 7: list.splice(place, 1, `<strong>${list[place] ?? word}</strong>`); next[at] = sign + list.join(' '); break;
        case 8: next.push(`- ${word}`); break;
        default: list.splice(place, 0, word); next[at] = sign + list.join(' ');
      }
    }
    return next.filter((row) => row.trim());
  }
  const toggled = (row: string) => row.replace(/^[-x](?= )/, (box) => (box === '-' ? 'x' : '-'));
  const someRows = (roll: (sides: number) => number) => Array.from({ length: roll(7) }, (_, i) =>
    ['', '', '- ', 'x ', '* ', '# '][roll(6)] + Array.from({ length: 1 + roll(7) }, (_w, j) => `old${i}${j}`).join(' '));
  const wordsIn = (text: string): string[] => text.replace(/<\/?(?:strong|em)>/g, '').replace(/<[^>]*>/g, ' ').match(/\w+/g) ?? [];
  const count = (words: string[], word: string) => words.filter((one) => one === word).length;
  const asRead = (text: string) => new DOMParser().parseFromString(text, 'text/html').body.innerHTML;
  /** `expect` is slow, and there are many rounds. */
  const check = (ok: boolean, what: string, story: object) => {
    if (!ok) expect.fail(`${what} ${JSON.stringify(story, null, 1).replace(/<li data-checked=..(true|false)[^]*?<div>/g, '<$1>').replace(/<.div><.li>/g, '</>')}`);
  };

  it.each([1, 2, 3, 4])('never loses a word that one of them wrote, and has none of them twice (%i)', (seed) => {
    const roll = dice(seed);
    let [doubled, otherWay] = [0, 0];
    for (let round = 0; round < 400; round += 1) {
      const keepsLists = round % 2 === 0;
      const rows = someRows(roll);
      const [base, one, two] = [rows, write(rows, 'one', roll, keepsLists), write(rows, 'two', roll, keepsLists)].map((lines) => html(...lines));
      const [joined, again] = [joinText(base, one, two), joinText(base, two, one)];
      const story = { base, one, two, joined, again };
      if (keepsLists) check(joined !== null, 'does not fit', story);
      if (joined === null || again === null) continue;
      const [was, left, right, all] = [base, one, two, joined].map(wordsIn);
      for (const word of new Set([...left, ...right])) {
        const wanted = was.includes(word) ? 0 : Math.max(count(left, word), count(right, word));
        if (wanted) check(count(all, word) === wanted, word, story);
        else check(!left.includes(word) || !right.includes(word) || all.includes(word), word, story);
      }
      if ([...all].sort().join() !== wordsIn(again).sort().join()) otherWay += 1;
      check(asRead(joined) === joined, 'as read', story);
      // The very same change once more, for example from a tab that was closed.
      for (const change of [one, two]) {
        const twice = wordsIn(joinText(base, joined, change) ?? '');
        check(!keepsLists || all.every((word) => was.includes(word) || twice.includes(word)), 'arrives twice', { ...story, twice });
        if (keepsLists && twice.length > all.length) doubled += 1;
      }
    }
    // When hardly a word of a short row is left, nobody can tell that it was this one. Then it is there twice.
    expect(doubled).toBeLessThan(20);
    expect(otherWay).toBeLessThan(3);
  });

  it.each([5, 6])('has exactly the text of the one who wrote when the other one only ticked (%i)', (seed) => {
    const roll = dice(seed);
    const plain = (text: string | null) => text?.replace(/ checked="checked"|data-checked="\w+"/g, '');
    for (let round = 0; round < 800; round += 1) {
      const rows = someRows(roll);
      const ticked = rows.map((row) => (roll(3) ? row : toggled(row)));
      const written = write(rows, 'two', roll);
      const joined = joinText(html(...rows), html(...ticked), html(...written));
      const story = { rows, ticked, written, joined };
      check(plain(joined) === plain(html(...written)), 'another text', story);
      for (const [i, row] of rows.entries()) {
        if (row !== ticked[i] && written.includes(row)) check(joined!.includes(html(ticked[i]).slice(26, -5)), `not ticked: ${row}`, story);
      }
    }
  });

  // What the other one wrote arrives while somebody is typing. From then on every key is a change of its own.
  // On this page it is sure what both were made from. Another tab hears of every key, and cannot be sure.
  // The last two have rows that one of them cuts in pieces while the other one is writing there.
  it.each([
    [7, true], [8, true], [9, true], [10, true], [7, false], [8, false], [9, false], [10, false], [1216, true], [1211, false]
  ])('puts together whole words while somebody is typing (%i, %s)', (seed, isSure) => {
    const roll = dice(seed);
    for (let round = 0; round < 400; round += 1) {
      const rows = someRows(roll);
      if (!rows.length) rows.push('');
      const at = roll(rows.length);
      const [, sign, words] = /^([-x*#] )?(.*)$/.exec(rows[at])!;
      const place = roll(2) ? words.length : words.split(' ').slice(0, 1 + roll(words.split(' ').length)).join(' ').length;
      const page = (typed: string) => html(...rows.slice(0, at),
        ...(words.slice(0, place) + typed + words.slice(place)).split('\n').map((line) => (sign ?? '') + line), ...rows.slice(at + 1));
      const keys = ` new${round}a and${round}b${roll(2) ? '\n' : ' '}then${round}c`.replace(/\w(?=\w)/g, (key) => (roll(6) ? key : `${key}q<`));
      const arrives = roll(keys.length);
      const other = html(...write(rows, 'two', roll, true));
      const isAhead = roll(4) === 0;
      let [typed, shown] = ['', page('')];
      let saved: string | null = shown;
      for (const [i, key] of [...keys].entries()) {
        const [before, theirs]: string[] = i === arrives ? [page(''), other] : [shown, saved!];
        typed = key === '<' ? typed.slice(0, -1) : typed + key;
        shown = page(typed);
        saved = isAhead ? joinText(before, theirs, shown, isSure) : joinText(before, shown, theirs, isSure);
        check(saved !== null, 'does not fit', { rows, before, shown, theirs });
      }
      const story = { rows, typed, arrives, other, saved, isAhead };
      const [all, right, old] = [saved!, other, page('')].map(wordsIn);
      for (const word of wordsIn(typed)) check(count(all, word) === 1, word, story);
      for (const word of right) check(old.includes(word) || all.includes(word), word, story);
      const known = new Set([...wordsIn(shown), ...right, ...old]);
      check(all.every((word) => known.has(word)), 'a word that nobody wrote', story);
    }
  });
});

describe('whether a text has every word of another one', () => {
  it.each([
    ['rows in front of it and behind it', html('Buy bread', 'Trip', 'Call Ben'), html('Trip'), true],
    ['more words in several places', html('Trip to the lake', 'Train at nine, then the bus'), html('Trip', 'Train at nine'), true],
    ['the rest of a word', html('Water and bread'), html('Water and br'), true],
    ['a tick, another kind of line and a new one', html('x Tent', '- Mats', '- Lamp'), html('- Tent', '* Mats'), true],
    ['something instead of blank rows', html('Trip'), html('', '', ''), true],
    ['one word less', html('Take the train', 'Buy tickets'), html('Do not take the train'), false],
    ['another number', html('Train at 10', 'Buy tickets'), html('Train at 9'), false],
    ['the rows the other way round', html('Bags', 'Trip'), html('Trip', 'Bags'), false]
  ])('%s', (_name, long, text, has) => expect(hasWordsOf(long, text)).toBe(has));
});
