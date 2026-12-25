import type { DiaryDetails } from '../../domain/diary/actions';
import { guessCategory, openGuessTable } from '../../domain/diary/guess';
import type { ReminderItem } from '../../domain/reminders/types';
import saved from './guessWords.json';

/*
 * Most tasks have no category, and "puts off everything about health" can only be seen with one. So the
 * diary gets a guess. It is made here on the device, from a table of 4,400 everyday words, and only the
 * category is written down, never the words.
 *
 * On 300 made-up tasks of people that the table had never seen, it had a guess for 272, and 81% of them
 * fitted. Of the 163 that were at least 50% sure, 91% did. Many tasks fit two categories: when only the
 * best one counts, 66% were right.
 */
const table = openGuessTable(saved);

/** Nothing when the task has a category, or when none of its words are in the table. */
export const guessOf = ({ category, title }: Pick<ReminderItem, 'category' | 'title'>): DiaryDetails =>
  category ? {} : guessCategory(title, table);
