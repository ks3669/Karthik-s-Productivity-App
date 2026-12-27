// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import examples from './noteGist.examples.json';
import { gist, sentences } from './noteGist';
import { noteExcerpt } from './noteSummary';

interface Example {
  writer: number;
  title: string;
  html: string;
  list?: boolean;
  best?: string[];
  fine?: string[];
  bad?: string[];
}

const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Which of the marked sentences the line begins with. */
function begins(line: string, marked: string[] = []) {
  return marked.some((one) => {
    const start = flat(one).replace(/\.$/, '');
    return line.startsWith(start) || (line.length > start.length / 2 && start.startsWith(line.replace(/\.$/, '')));
  });
}

describe('the line that says what a note is about', () => {
  // Made-up notes. Before the choice was built, their writers marked what they would like to see.
  it('is a good one in most of the example notes, and hardly ever a useless one', () => {
    const notes = (examples as Example[]).filter((note) => !note.list && note.best?.length);
    const lines = notes.map((note) => ({ note, line: noteExcerpt(note.html, note.title) }));
    const good = lines.filter(({ note, line }) => begins(line, note.best) || begins(line, note.fine));
    const useless = lines.filter(({ note, line }) => begins(line, note.bad));
    expect(notes.length).toBe(92);
    // It was 73 when this was built, and 1 useless one.
    expect(good.length).toBeGreaterThanOrEqual(70);
    expect(useless.length).toBeLessThanOrEqual(1);
  });

  it('is the list itself for a plain list', () => {
    const lists = (examples as Example[]).filter((note) => note.list);
    expect(lists).toHaveLength(13);
    for (const { title, html } of lists) {
      const { body } = new DOMParser().parseFromString(html, 'text/html');
      body.querySelectorAll('[data-checked=true]').forEach((done) => done.remove());
      const [first = '?'] = flat(body.querySelector('p')?.textContent ?? '').split(' ');
      const line = noteExcerpt(html, title);
      expect(line.startsWith(first)).toBe(true);
      expect(line).toContain(' · ');
    }
  });

  it('shows a small note whole and in its order', () => {
    expect(gist('Seeds', ['Peas', 'and beans, and also some of the old tomatoes that grew by the wall', 'Milk'])).toBe(
      'Peas · and beans, and also some of the old tomatoes that grew by the wall · Milk'
    );
  });

  it('begins a new line only where the person did', () => {
    const talk = '<p>We talked for a long time and he told me how it was at the lake last summer.</p>';
    expect(noteExcerpt(`${talk}<p>We decided to sell the\n  old car before the winter comes.<br>Rain</p>`)).toBe(
      'We decided to sell the old car before the winter comes · We talked for a long time and he told me how it was at the lake last summer.'
    );
  });

  it('takes the sentence that matters from the middle, word for word', () => {
    const lines = [
      'Late start, Ana was missing.',
      'We agreed to move the launch to January 20 because the payment page is not ready. Next meeting Tuesday.'
    ];
    expect(gist('Team meeting', lines)).toBe(
      'We agreed to move the launch to January 20 because the payment page is not ready.'
    );
  });

  it('adds the next best one when the best is short', () => {
    expect(gist('', ['Sam has to call the bank today.', 'Hi there.', 'It is about the lost card and the new one that never came.'])).toMatch(
      / · /
    );
  });

  it('never pulls a password or a code into the list', () => {
    const lines = ['The cabin is by the lake.', 'The wifi password is blue-heron-42 and it must not be shared because of the neighbours.'];
    expect(gist('Cabin', lines)).toBe('The cabin is by the lake.');
    expect(gist('Cabin', ['Alarm code 4711'])).toBe('Open it to read this one');
    expect(noteExcerpt('<h1>PIN 1234</h1>')).toBe('Open it to read this one');
  });

  it('knows where a sentence ends', () => {
    expect(sentences('Ask Dr. Lee on the 3. Januar. then go home! Really?')).toEqual([
      'Ask Dr. Lee on the 3. Januar.', 'then go home!', 'Really?'
    ]);
    expect(sentences('今日は雨。明日は晴れ。')).toEqual(['今日は雨。', '明日は晴れ。']);
    expect(sentences('Costs 3.50 at shop.com')).toEqual(['Costs 3.50 at shop.com']);
  });

  it('reads a very long note without holding up the list', () => {
    const lines = Array.from({ length: 5000 }, (_, i) => `Line ${i} says that we need to go on with number ${i}.`);
    const from = performance.now();
    expect(gist('Long', lines).length).toBeLessThanOrEqual(320);
    expect(performance.now() - from).toBeLessThan(1000);
  });
});
