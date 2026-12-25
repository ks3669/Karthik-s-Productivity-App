import { describe, expect, it } from 'vitest';
import { GUESSES } from '../../domain/diary/actions';
import { guessOf } from './guess';
import saved from './guessWords.json';

const words = saved.words.split(' ');

describe('the table of words behind the guess', () => {
  it('gives each word once, with a digit for every category', () => {
    for (const word of words) expect(word).toMatch(new RegExp(`^[a-z][a-z']+[0-6]{${GUESSES.length}}$`));
    expect(new Set(words.map((word) => word.replace(/\d+/, ''))).size).toBe(words.length);
  });

  it('stays small', () => expect(saved.words.length).toBeLessThan(70_000));

  it('has no names of people, and nothing about faith or death', () => {
    const known = new Set(words.map((word) => word.replace(/\d+/, '')));
    const wrong = ['kevin', 'maria', 'john', 'priya', 'ahmed', 'mom', 'monday', 'god', 'church', 'muslim', 'suicide', 'funeral'];
    expect(wrong.filter((word) => known.has(word))).toEqual([]);
  });

  // It has learned from titles like these, so this only shows that the table is read the right way. How good
  // it is with tasks that it has never seen stands in guess.ts.
  it('points everyday tasks to their category', () => {
    const tasks: Record<typeof GUESSES[number], string[]> = {
      work: ['Finish the slides for the client', 'Team meeting', 'Review pull request', 'Update resume', 'Submit timesheet'],
      home: ['Water the plants', 'Take out the trash', 'Clean the kitchen', 'Laundry', 'Walk the dog', 'Cook dinner'],
      errands: ['Buy milk', 'Groceries', 'Return the package', 'Haircut', 'Pick up the parcel', 'New tires for the car'],
      finance: ['Pay rent', 'File taxes', 'Pay credit card bill', 'Call the bank', 'Cancel gym membership', 'Transfer to savings'],
      health: ['Call the dentist', 'Doctor appointment 3pm', 'Go to the gym', 'Take vitamins', 'Refill prescription', 'Yoga class'],
      study: ['Submit assignment 3', 'Read chapter 4', 'Study for the midterm', 'Email the professor', 'Physics homework'],
      travel: ['Book flight to Chennai', 'Renew passport', 'Pack for the trip', 'Hotel in Rome', 'Check in for the flight']
    };
    const guesses = Object.entries(tasks).flatMap(([category, titles]) =>
      titles.map((title) => ({ title, category, ...guessOf({ title }) })));
    const wrong = guesses.filter(({ category, guess }) => guess !== category);
    expect(wrong.map(({ title, guess }) => `${title}: ${guess}`)).toEqual([]);
    expect(guesses.filter(({ sure }) => sure! >= 50).length).toBeGreaterThan(guesses.length * 0.8);
  });
});

describe('guessOf', () => {
  it('leaves a task alone that has a category', () => {
    expect(guessOf({ title: 'Call the dentist', category: 'work' })).toEqual({});
    expect(guessOf({ title: 'Call the dentist' })).toEqual({ guess: 'health', sure: 80 });
  });
});
