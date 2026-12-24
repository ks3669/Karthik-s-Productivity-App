import { whenInLine } from '../../domain/reminders/inWords';
import { groupByDay, inOneList, type ListedReminder } from '../../domain/reminders/listGroups';
import { toIsoDate } from '../../domain/reminders/schedule';

/** So many fall open below the white line. More would be a list to read, and no help to start. */
const LINES = 5;
/** So many of them may be left from earlier days when today fills the rest. */
const FROM_BEFORE = 2;

/** One reminder to choose from. */
export interface TaskToChoose {
  key: string;
  title: string;
  /** "since yesterday", "today, 3:00 PM", "any day". */
  when: string;
  isLate: boolean;
}

/** The first `max`, or the last. An urgent one stays, and one that is not makes room for it. */
function cut(items: readonly ListedReminder[], max: number, from: 'start' | 'end'): ListedReminder[] {
  const inTurn = from === 'start' ? items : [...items].reverse();
  const [urgent, others] = [true, false].map((is) => inTurn.filter(({ reminder }) => (reminder.tag === 'Urgent') === is));
  const kept = new Set([...urgent, ...others].slice(0, max));
  return items.filter((item) => kept.has(item));
}

/**
 * What somebody may want to focus on, so that nobody has to type it: what was left lately, what is for
 * today, and what has no day. With `typed` words it looks through all that is open, also the later ones.
 * The one that stands in the line already is not offered again. It only reads what it is given.
 */
export function tasksToChoose(
  reminders: unknown,
  now: Date,
  { inLine = '', typed = '' }: { inLine?: string; typed?: string } = {}
): TaskToChoose[] {
  const groups = groupByDay(reminders, now);
  const isWanted = ({ reminder }: ListedReminder) => reminder.title.trim() !== '' && reminder.title.trim() !== inLine.trim();
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);

  const choose = (): ListedReminder[] => {
    if (words.length > 0) {
      const fits = ({ reminder }: ListedReminder) => words.every((word) => reminder.title.toLowerCase().includes(word));
      return inOneList(groups).filter((item) => isWanted(item) && fits(item)).slice(0, LINES);
    }
    const today = toIsoDate(now);
    const isBefore = ({ day }: ListedReminder) => day !== null && day < today;
    const [before, others] = [true, false].map((is) =>
      [...groups.today, ...groups.anyDay].filter((item) => isWanted(item) && isBefore(item) === is)
    );
    const left = cut(before, Math.max(FROM_BEFORE, LINES - others.length), 'end');
    return [...left, ...cut(others, LINES - left.length, 'start')];
  };

  // Damaged data can hold an id twice, and two lines may not share a key.
  return choose().map((item, index) => ({
    key: `${index}-${item.reminder.id}`,
    title: item.reminder.title.trim(),
    when: whenInLine(item, now),
    isLate: item.late
  }));
}

const count = (many: number, thing: string) => `${many} ${thing}${many === 1 ? '' : 's'}`;

/** "2 rounds today · 50 min · 39 so far". All of them are only counted when that says something new. */
export function roundsInWords({ today, minutes, all }: { today: number; minutes: number; all: number }): string {
  return [
    today > 0 ? `${count(today, 'round')} today` : 'No rounds yet today',
    today > 0 && `${minutes} min`,
    all > today && `${all} so far`
  ].filter(Boolean).join(' · ');
}

/**
 * The time for somebody who hears it. While the clock runs it says something new only every five minutes
 * and for the last one: a voice every second would be the opposite of focus. A clock that stands still
 * says exactly what is on it.
 */
export function timeInWords(seconds: number, { total, isRunning }: { total: number; isRunning: boolean }): string {
  if (isRunning) return seconds <= 60 ? 'less than a minute left' : `less than ${Math.ceil(seconds / 300) * 5} minutes left`;
  const [minutes, rest] = [Math.floor(seconds / 60), seconds % 60];
  const time = [minutes > 0 && count(minutes, 'minute'), rest > 0 && count(rest, 'second')].filter(Boolean).join(' ') || 'no time';
  return seconds < total ? `${time} left` : time;
}
