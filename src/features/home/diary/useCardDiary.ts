import { useEffect, useRef } from 'react';
import { onDiaryBreak, record, safely, withDetails } from '../../../core/diary/record';
import { factsNow } from '../../../core/diary/tasks';
import { withRecorders } from '../../../core/diary/useRecorded';
import { useSeen } from '../../../core/diary/useSeen';
import { justNow, screenClock, secondsOnScreen, secondsSince, where } from '../../../core/diary/where';
import type { DiaryDetails } from '../../../domain/diary/actions';
import type { SprintOutcome } from '../../../domain/reminders/sprint';
import type { Offer } from '../offers';
import type { StartRun } from '../startRun';

interface Card {
  offer: Offer | null;
  pickAnother: () => void;
  hideForToday: () => void;
  start: (ids: string[]) => void;
  keepRun: (run: StartRun | null) => void;
  goOn: (at: StartRun, outcome: SprintOutcome, change?: () => void) => void;
}

const facts = ({ ids, kind }: Offer): DiaryDetails => ({ ...factsNow(ids[0]), kind, count: ids.length });

/** The press that is being answered right now. It tells why the two minutes end, when they do. */
let answer: SprintOutcome | 'stopped' | null = null;
function answering<T>(next: typeof answer, run: () => T): T {
  answer = next;
  try {
    return run();
  } finally {
    answer = null;
  }
}

/**
 * Writes down what the start card offers, and what becomes of it. The two minutes themselves have their
 * lines in `recordRun`, because they go on while another page is open.
 */
export function useCardDiary<T extends Card>(card: T): T {
  const { offer } = card;
  const since = useRef(0);
  useEffect(() => { since.current = screenClock(); }, [offer?.key]);
  useSeen(offer?.key, () => { if (offer) record('seen.offer', offer.ids[0], facts(offer)); });

  const waited = () => secondsOnScreen(since.current);
  const answered = (action: 'offer.swap' | 'offer.later') => () => {
    if (offer) record(action, offer.ids[0], { ...facts(offer), waited: waited() });
  };
  return {
    ...card,
    ...withRecorders<Pick<Card, 'pickAnother' | 'hideForToday'>>(() => card, {
      pickAnother: answered('offer.swap'), hideForToday: answered('offer.later')
    }),
    start: (ids: string[]) => withDetails({ kind: offer?.kind, waited: waited() }, () => card.start(ids)),
    keepRun: (run: StartRun | null) => answering('stopped', () => card.keepRun(run)),
    goOn: (at: StartRun, outcome: SprintOutcome, change?: () => void) => {
      safely(() => {
        if (outcome !== 'skipped') return;
        record('sprint.skip', at.id, { ...factsNow(at.id), place: at.sprint.ids.indexOf(at.id) + 1, from: 'card' });
      })();
      answering(outcome, () => card.goOn(at, outcome, change));
    }
  };
}

let going: { run: StartRun; since: number; forget: () => void } | null = null;

/** The two minutes on the card, for one task or for several: they began, rested, went on or ended. */
export const recordRun = safely((was: StartRun | null, next: StartRun | null) => {
  if (!was && next) return begin(next);
  if (!going) return;
  if (!next) return end(whyItEnds(going.run));
  const { run } = going;
  going.run = next;
  const isResting = next.endsAt === null;
  if (run.sprint !== next.sprint || (run.endsAt === null) === isResting) return;
  record('ignite.pause', next.id, { to: isResting ? 'on' : 'off', from: 'card' });
});

function begin(run: StartRun): void {
  // Another page does not end it, but when the app is closed it is over.
  going = { run, since: Date.now(), forget: onDiaryBreak((why) => { if (why === 'close') end('closed'); }) };
  const { id, sprint: { ids } } = run;
  if (ids.length > 1) record('sprint.start', null, { from: 'card', count: ids.length });
  else record('ignite.start', id, { ...factsNow(id), from: 'card' });
}

function whyItEnds({ sprint: { ids } }: StartRun): DiaryDetails['why'] {
  if (answer === 'stopped') return justNow(where.focusAt) ? 'kept_going' : ids.length > 1 ? 'stopped' : 'parked';
  // Without a press here it was ticked or deleted on another page.
  return answer === 'done' && ids.length < 2 ? 'done' : 'finished';
}

function end(why: DiaryDetails['why']): void {
  const { run: { id, sprint: { ids, index } }, since, forget } = going!;
  going = null;
  forget();
  const seconds = secondsSince(since);
  if (ids.length > 1) record('sprint.stop', null, { why, seconds, count: why === 'finished' ? 0 : ids.length - index, from: 'card' });
  else record('ignite.stop', id, { why, seconds, from: 'card' });
}
