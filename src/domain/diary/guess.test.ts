import { describe, expect, it } from 'vitest';
import { guessCategory, openGuessTable } from './guess';

// work, home, errands, finance, health, study, travel
const table = openGuessTable({ step: 1, words: 'bank3335333 dentist3333633 grocery3363333 park3333334 pay3336333 swim3333443' });
const guess = (title: string) => guessCategory(title, table);

describe('guessing the category of a task', () => {
  it('adds up what the words of the title point to', () => {
    expect(guess('Call the dentist')).toEqual({ guess: 'health', sure: 80 });
    expect(guess('Pay the dentist')).toEqual({ guess: 'finance', sure: 40 });
    expect(guess('PAY at the bank!')).toEqual({ guess: 'finance', sure: 100 });
  });

  it('counts a word once, however often and in whichever form it is there', () => {
    expect(guess('dentist, Dentists and the dentist\'s')).toEqual(guess('dentist'));
  });

  it('knows other forms of a word', () => {
    expect(guess('groceries').guess).toBe('errands');
    expect(guess('parked').guess).toBe('travel');
    expect(guess('parking').guess).toBe('travel');
  });

  it('says so when it is hardly sure, and which category is first when two are alike', () => {
    expect(guess('swim')).toEqual({ guess: 'health', sure: 30 });
  });

  it('does not guess without a word that it knows', () => {
    for (const title of ['', '   ', 'Zahnarzt anrufen', '12.30', '牙医', 'a', "'s", 'constructor toString __proto__']) {
      expect(guess(title), title).toEqual({});
    }
  });
});
