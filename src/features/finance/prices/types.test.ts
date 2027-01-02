import { expect, it } from 'vitest';
import examples from '../../../../local-notifier/prices/answers.examples.json';
// @ts-expect-error ESM server helper without .d.ts
import { isAnswer as serverTakes, isAsk as serverHears } from '../../../../local-notifier/prices/answer.mjs';
import { isAnswer, isAsk } from './types';

it('takes every good answer and refuses every bad one, like the server', () => {
  expect(examples.good.length).toBeGreaterThan(5);
  for (const answer of examples.good) expect(isAnswer(answer), JSON.stringify(answer)).toBe(true);
  expect(examples.bad.length).toBeGreaterThan(30);
  for (const { why, answer } of examples.bad) expect(isAnswer(answer), why).toBe(false);
});

it('asks only for what the server hears', () => {
  for (const ask of examples.asks.good) expect(isAsk(ask), JSON.stringify(ask)).toBe(true);
  for (const { why, ask } of examples.asks.bad) expect(isAsk(ask), why).toBe(false);
});

it('agrees with the server also when one part of a good answer is missing, empty, doubled or too long', () => {
  const odd = [undefined, null, '', ' ', 'x'.repeat(321), `https://www.tunehaven.example/${'x'.repeat(300)}`, 0, 9, 1.5, [], {}, ['students', 'students'], 'tunehaven.example.', '<b>Save</b>'];
  let many = 0;
  const same = (answer: unknown) => {
    many += 1;
    // As it comes over the line: what is not there is not there.
    const sent: unknown = JSON.parse(JSON.stringify(answer));
    expect(isAnswer(sent), JSON.stringify(sent)).toBe(serverTakes(sent));
  };
  for (const answer of examples.good) {
    for (const part of ['state', 'site', 'pages', 'read', 'offers', 'more']) for (const value of odd) same({ ...answer, [part]: value });
    for (const offer of ('offers' in answer && answer.offers) || [])
      for (const part of ['groups', 'said', 'terms', 'link', 'more']) for (const value of odd) same({ ...answer, offers: [{ ...offer, [part]: value }] });
  }
  expect(many).toBeGreaterThan(500);
  for (const name of ['Café Olé', '7-Eleven', 'E*TRADE', 'AT&T', 'Acme 12345', 'Acme １２３４５', ' Acme', 'A', '12 34', 'a@b.example', 'Yahoo!', 'x'.repeat(61), ''])
    expect(isAsk({ name }), name).toBe(serverHears({ name }));
});
