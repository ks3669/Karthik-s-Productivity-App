/**
 * Everything the action diary can hold. Two rules come first:
 *
 * 1. Only what the person did. What the app does by itself is left out. What the app put in front of
 *    them is kept apart as `seen.*`, because "did nothing" only means something once we know that they
 *    could have.
 * 2. No words of theirs. A detail is a number, a yes or no, a date, an id, or one of the words listed
 *    here. Anything else is dropped before it is saved, so a title can never slip in.
 *
 * No score such as "disliked" is saved. Those are guesses, and a later model has to be free to make
 * better ones from the same diary. The text of an action says what it can tell, and what it cannot.
 *
 * The diary outlives this list. Never rename an action or a word, and never give one a new meaning.
 * Add another instead.
 */
export const DIARY_ACTIONS = {
  // Coming and going
  'app.open': 'Opened the app. The start of a visit, with how much was waiting.',
  'app.hide': 'Went to another tab or app, or closed it. During a task it can be a distraction, or the task itself.',
  'app.show': 'Came back.',
  'screen.open': 'Went to a screen. Going there and doing nothing is looking, not refusing.',
  'command.open': 'Opened the quick command window.',
  'link.open': 'Went from one item straight to another, such as from a task to its note.',
  'app.look': 'Changed how the app looks: light or dark, the colors, the snow.',

  // Right after something
  'last.undo': 'Took back what they had just done. What that changed back has lines of its own after it.',
  'last.more': 'Pressed what was offered right after it, such as moving the other late tasks along.',

  // Setting up a task
  'draft.drop': 'Began a task, or opened an empty note, and went no further. Doubt, or an interruption.',
  'task.add': 'Added a task. How exact it is (time, category, steps) shows how firmly it was meant.',
  'task.double': 'Wrote down a task that was there already. It is on their mind.',
  'task.plan': 'Changed when a task is due. Later once can be good planning. Later again and again, while other tasks get done, looks like avoiding.',
  'task.look': 'Opened the words, the date, the category or the steps of a task and closed it without a change. Thought about it.',
  'task.rename': 'Changed the title. Often makes a vague task clearer.',
  'task.category': 'Removed or changed the category.',
  'task.order': 'Put a task between two others by hand. The clearest sign of what matters more to them.',

  // Doing it, or not
  'task.done': 'Ticked a task off. The time is when it was ticked, which can be later than when it was done.',
  'task.undone': 'Took the tick back.',
  'task.next': 'Moved a finished repeating task on to its next date.',
  'task.bin': 'Threw a task away. Before the due time it is often no longer needed. After many moves it is giving up. Once done it is only tidying.',
  'task.restore': 'Took a task back out of the bin. It mattered after all.',
  'task.erase': 'Deleted a task for good.',
  'tasks.move': 'Moved several late tasks in one go, with a line for each after it. Clearing up, so it says less about each one.',
  'step.add': 'Split off a step. Taking the task seriously, or finding it too big.',
  'step.done': 'Ticked a step off. Started, even when the task itself never gets done.',
  'step.undone': 'Took the tick of a step back.',
  'step.rename': 'Changed the words of a step.',
  'step.remove': 'Removed a step.',

  // Looking for the right thing to do
  'list.filter': 'Changed which tasks are shown.',
  'list.sort': 'Changed the order of the whole list.',
  'list.layout': 'Changed between the list and the calendar, or between a week and a month in it.',
  'list.turn': 'Went to another week or month in the calendar.',
  'list.day': 'Opened a day in the calendar.',
  'list.late': 'Opened what can be done with all late tasks at once. When nothing follows, they put it off once more.',
  'list.far': 'Opened the tasks that come much later. They are folded away until then.',
  'list.done': 'Opened or closed the list of finished tasks.',
  'list.mirror': 'Opened or closed the mirror with their own numbers.',
  'bin.open': 'Looked into the recycle bin.',
  'offer.swap': 'Asked Home for another task. Not this one, not now.',
  'offer.later': 'Hid the offered task for today.',
  'summary.open': 'Opened a line of the daily summary.',

  // Short pushes
  'sprint.start': 'Started a round of quick tasks.',
  'sprint.skip': 'Passed over a task in the round, with it right in front of them.',
  'sprint.stop': 'The round ended, or they ended it.',
  'ignite.start': 'Started a two-minute try. Often used on a task that is hard to begin.',
  'ignite.pause': 'Paused the two-minute try, or went on with it.',
  'ignite.stop': 'The two-minute try ended. Why, and after how long, tells whether it helped.',

  // Focus timer
  'focus.ask': 'Took a task to the focus timer.',
  'focus.start': 'Started the timer.',
  'focus.pause': 'Paused the timer.',
  'focus.reset': 'Set the timer back. With time already on it, the round was given up.',
  'focus.skip': 'Went to the next round before the time was up.',
  'focus.mode': 'Chose between work and break.',
  'focus.length': 'Changed how long a round is.',
  'focus.name': 'Wrote or changed what the round is about.',
  'focus.sound': 'Changed the sounds of the timer.',
  'focus.auto': 'Changed whether the next round starts by itself.',
  'focus.keep': 'Answered whether the finished round goes into their notes.',

  // Alerts
  'alert.open': 'Opened a task from its alert. A quick answer shows that it was welcome.',
  'alert.look': 'Opened an alert to see its steps and the times to be reminded again.',
  'alert.fold': 'Folded the alerts away, or opened them again. Away and unanswered is putting them off.',
  'alert.close': 'Closed an alert. Not urgent, busy, or already done. By itself it does not mean dislike.',
  'alert.close_all': 'Closed all alerts at once.',
  'alert.later': 'Asked to be reminded again. Still wanted, but the time was wrong.',
  'alert.switch': 'Turned alerts on or off.',

  // Help from the app
  'tip.take': 'Took a suggestion.',
  'tip.refuse': 'Turned down a suggestion. Wrong, or not wanted now.',
  'tip.ignore': 'Went on without answering a suggestion that was there. Weak: it may not have been seen.',
  'mail.edit': 'Changed a task that was found in an email, before adding it.',
  'mail.refuse': 'Turned down a task that was found in an email.',

  // Notes
  'note.add': 'Made a note.',
  'note.open': 'Opened a note. Coming back to it often shows that it matters.',
  'note.close': 'Left a note, with how long it was open.',
  'note.edit': 'Worked on a note. One line for each sitting, with how long and how much.',
  'note.tick': 'Ticked off a line in a note. Something got done that never was a task.',
  'note.untick': 'Took the tick of a line back.',
  'note.pin': 'Pinned a note. It matters.',
  'note.unpin': 'Took the pin off.',
  'note.bin': 'Threw a note away.',
  'note.restore': 'Took a note back out of the bin.',
  'note.erase': 'Deleted a note for good.',
  'note.filter': 'Changed which notes are shown.',
  'note.diagram': 'Looked at a note as a diagram.',

  // Sharing notes. Never with whom.
  'share.open': 'Opened a shared note.',
  'share.close': 'Left a shared note, with how long it was open.',
  'share.invite': 'Invited someone to a note.',
  'share.accept': 'Accepted an invitation.',
  'share.refuse': 'Turned an invitation down.',
  'share.edit': 'Changed a shared note.',
  'share.news': 'Opened the news about shared notes. When something new was there and no answer follows, they left it for later.',
  'share.access': 'Changed what someone may do in a shared note.',
  'share.stop': 'Stopped sharing with someone.',
  'share.leave': 'Left a shared note.',
  'share.join': 'Put several shared copies together.',
  'share.tidy': 'Cleared away a share that had ended.',
  'share.erase': 'Deleted a shared note for everyone on it.',

  // Searching and taking things along
  'search.run': 'Searched. No results, or searching again at once, means that it was not found. On Home the same line also adds a task or a note.',
  'search.open': 'Opened a result. The place in the list shows how good the search was.',
  'export.run': 'Took a copy of their data out of the app, as a file or to paste it elsewhere.',

  // What was in front of them. These are not actions.
  'seen.alert': 'An alert popped up.',
  'seen.offer': 'Home offered a task.',
  'seen.tip': 'A suggestion stood below the words they were typing.',
  'seen.round_end': 'The focus timer ran out. They stayed with it to the end.'
} as const;

export type DiaryAction = keyof typeof DIARY_ACTIONS;

const SCREENS = ['home', 'reminder', 'pomodoro', 'notes', 'settings', 'about'] as const;
export const GUESSES = ['work', 'home', 'errands', 'finance', 'health', 'study', 'travel'] as const;
const CATEGORIES = [...GUESSES, 'none'] as const;
const REPEATS = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly', 'custom'] as const;
const ROUNDS = ['focus', 'short', 'long'] as const;

/** The only words that a detail can be, by its name. */
export const DIARY_WORDS = {
  /**
   * Where in the app it happened. `card` is what Home offers, `help` the line under a task that was put off
   * often, `mirror` "Your week", and `last` the line that says what was just done.
   */
  from: ['home', 'card', 'list', 'calendar', 'done_list', 'composer', 'search', 'sprint', 'ignite', 'late_bar', 'batch',
    'mirror', 'help', 'related', 'last', 'alert', 'notification', 'command', 'task', 'note'],
  /**
   * How it was put in, or changed. `starter` is the first step that the app proposed, `note` were words in a
   * note, and `shared` the text of a shared note that ended. `carry`: dragged there. `undo`: only taken back.
   */
  how: ['typed', 'voice', 'starter', 'note', 'checklist', 'mail', 'file', 'shared', 'carry', 'back', 'forward', 'undo'],
  screen: SCREENS,
  before: SCREENS,
  change: ['set', 'later', 'earlier', 'time', 'repeat', 'clear', 'remove'],
  category: CATEGORIES,
  category_was: CATEGORIES,
  /** Only for a task without a category: what the words of its title point to. It can be wrong. */
  guess: GUESSES,
  tag: ['general', 'today', 'urgent'],
  repeat: REPEATS,
  repeat_was: REPEATS,
  to: ['today', 'tomorrow', 'weekend', '15m', '1h', 'on', 'off'],
  filter: ['all', 'today', 'urgent', 'scheduled', 'energy', 'category', 'shared'],
  /** `clock`: they gave up the order they had made by hand. */
  sort: ['day', 'category', 'clock'],
  layout: ['list', 'week', 'month'],
  /** What was open of a task. `title`: its words, ready to be changed. */
  part: ['title', 'date', 'category', 'step'],
  look: ['light', 'dark', 'system', 'colors', 'snow'],
  mode: ROUNDS,
  mode_was: ROUNDS,
  why: ['done', 'kept_going', 'parked', 'finished', 'stopped', 'closed'],
  /**
   * `smaller` is the offer to begin with a small step. The two `smart_` ones offer to turn on a part of the
   * app: categories that are guessed on the device, and the search that knows what words mean.
   */
  tip: ['schedule', 'category', 'related_note', 'related_task', 'batch', 'smaller', 'smart_model', 'smart_search'],
  kind: ['task', 'note', 'late', 'batch', 'next', 'any'],
  /** What became of a task that was written down twice. `auto`: the app put them together. */
  keep: ['old', 'new', 'both', 'auto', 'back'],
  /** How a note was open. When it is closed, `edit` says that they could write in it at some point. */
  view: ['read', 'edit'],
  access: ['read', 'write'],
  sound: ['chime', 'rain', 'brown', 'none'],
  scope: ['all', 'reminders', 'notes-all', 'note-single'],
  format: ['pdf', 'docx', 'md', 'csv', 'json', 'mmd']
} as const;

/** Dates and times on the person's own clock, such as 2027-01-05 or 2027-01-05T09:30. */
export const DIARY_DATES = ['due', 'due_was'] as const;
/** Another item that the action was about as well. `above` and `below` are its new neighbours. */
export const DIARY_IDS = ['note', 'step', 'other', 'above', 'below'] as const;
export const DIARY_NUMBERS = [
  'words', 'words_was', // How many words the title has, and had.
  'chars', // How many letters the note has.
  'chars_added', 'chars_removed',
  'age', // Hours since the task or note was made.
  'sure', // How sure the guess is, in tens of percent.
  'late', // Minutes past the due time. Below zero: that much time was left.
  'moves', // How often the task was put off before.
  'steps', 'steps_done', // Of a task. For a note: the lines that can be ticked off.
  'every', // For "every 3 days", 3.
  'open', // Tasks that were open at that moment.
  'overdue', // Tasks that were late at that moment.
  'count', // How many things it was about.
  'place', 'place_was', // The place in the list, from 1. In the calendar: weeks or months from now.
  'results', // What a search found.
  'seconds', // How long it took, or was open.
  'waited', // Seconds between seeing something and answering it.
  'away', // Seconds that they were gone.
  'left', // Seconds left on the timer.
  'minutes', 'minutes_was', // The length of a round.
  'rounds' // Work rounds that were finished before.
] as const;
export const DIARY_FLAGS = [
  'done', // It was ticked off already.
  'again', // Went on with something that was begun, or tried once more.
  'pinned'
] as const;

type Words = typeof DIARY_WORDS;
export type DiaryDetails =
  { [K in keyof Words]?: Words[K][number] | null } &
  { [K in typeof DIARY_DATES[number] | typeof DIARY_IDS[number]]?: string | null } &
  { [K in typeof DIARY_NUMBERS[number]]?: number | null } &
  { [K in typeof DIARY_FLAGS[number]]?: boolean | null };

export type DiaryValue = string | number | boolean;

const DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
// Our ids always hold a digit and never a space. This keeps out words, not only sentences.
const ID = /^(?=.*\d)[\w:.-]{1,80}$/;

const has = (list: readonly string[], value: string) => list.includes(value);

export const cleanDiaryId = (id: unknown): string | undefined =>
  typeof id === 'string' && ID.test(id) ? id : undefined;

/** Leaves only what the diary may hold. This runs on every line, whatever the types promised. */
export function cleanDiaryDetails(details: DiaryDetails = {}): Record<string, DiaryValue> {
  const kept: Record<string, DiaryValue> = {};
  for (const [name, value] of Object.entries(details)) {
    if (value === null || value === undefined) continue;
    const ok = typeof value === 'number' ? has(DIARY_NUMBERS, name) && Number.isFinite(value)
      : typeof value === 'boolean' ? has(DIARY_FLAGS, name)
        : has(DIARY_DATES, name) ? DATE.test(value)
          : has(DIARY_IDS, name) ? cleanDiaryId(value) !== undefined
            : Object.hasOwn(DIARY_WORDS, name) && has(DIARY_WORDS[name as keyof Words], value);
    if (ok) kept[name] = typeof value === 'number' ? Math.round(value) : value;
  }
  return kept;
}
