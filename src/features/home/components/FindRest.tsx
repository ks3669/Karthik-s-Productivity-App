import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SmartSearchStatus } from '../../../core/search/SmartSearchStatus';
import { useWorkspaceSearch } from '../../../core/search/useWorkspaceSearch';
import { isSeveral, MANY, tasksIn } from '../../../domain/reminders/pasted';
import { needsDone, type FoundLine } from '../foundLines';
import { dayIn, isOffer, listFits, toLookFor, whatFits, type Fits } from '../fits';
import { DayRow } from './DayRow';
import type { FindKeys, FindRestProps } from './FindBar';
import { FoundButton, FoundPanel } from './FoundPanel';
import { SlipQuestion } from '../../../core/ui/when/SlipQuestion';
import { SmartHint } from './SmartHint';
import { SureQuestion } from './SureQuestion';
import { useFindActions } from './useFindActions';
import './found.css';

const linesOfAll = ({ groups }: Fits) => groups.flatMap(({ parts }) => parts.flatMap(({ lines }) => lines));

type Results = ReturnType<typeof useWorkspaceSearch>;

/** What the words can become, with the day that somebody pressed for them. */
function useFits(typed: string | null, results: Results, saved: FindRestProps['reminders'], now: Date) {
  /** The day that was pressed in the row. It counts until the line is empty or its words name another one. */
  const [pressed, setPressed] = useState<{ day: string; instead: string | null } | null>(null);
  const named = typed ? dayIn(typed, now) : null;
  if (pressed && (!typed || pressed.instead !== named)) setPressed(null);
  return {
    fits: typed === null ? null : whatFits(typed, results, now, saved, pressed?.day ?? null),
    pressDay: (day: string) => setPressed({ day, instead: named })
  };
}

/**
 * All that falls open below the white line: the next days, what the words can become, and what was found. Enter does
 * the first line. A day or a time that does not exist is asked for here, and so are thousands of reminders at once.
 */
export function FindRest(props: FindRestProps) {
  const { query, field, isOpen, onKeys, onSmart, reminders: saved } = props;
  const isList = useMemo(() => isSeveral(query), [query]);
  const words = query.trim();
  const now = new Date();
  // Nobody looks for a pasted list.
  const results = useWorkspaceSearch(isList ? '' : toLookFor(words, now), 5);
  // Matching by meaning is opt-in, so only promise it once this device can do it.
  const smart = results.searchMode === 'hybrid';
  useEffect(() => onSmart(smart), [onSmart, smart]);

  const { fits: ofWords, pressDay } = useFits(isList ? null : words, results, saved, now);
  const fits = ofWords ?? listFits(query);
  const lines = linesOfAll(fits);
  const [isAsking, setIsAsking] = useState(false);
  if (isAsking && !isList) setIsAsking(false);
  const hasQuestion = isAsking || Boolean(fits.asks);

  /** The line that was chosen with the arrow keys or the mouse. Enter runs it, or else the first one. */
  const [picked, setPicked] = useState<string | null>(null);
  // Other words mean other lines, so the arrow keys start at the top again. Results that come in
  // later move the lines, but never the choice.
  useEffect(() => setPicked(null), [words]);
  const current = Math.max(0, lines.findIndex(({ id }) => id === picked));
  const chosen = hasQuestion ? undefined : lines[current];

  const does = useFindActions(props, { words, isList, notes: results.notes, sharedById: results.sharedById });
  const run = (one: FoundLine) => {
    if (one.kind === 'write') return does.saveNote();
    if (one.kind === 'add') return does.add(fits.chosen);
    if (one.kind === 'day') return does.openDay(one.id.slice('day-'.length));
    if (one.kind !== 'many') return does.open(one);
    const tasks = tasksIn(query);
    return tasks.length > MANY ? setIsAsking(true) : does.addAll(tasks);
  };

  const panel = useRef<HTMLDivElement>(null);
  const onKey = useRef<FindKeys['press']>(() => {});
  onKey.current = ({ key, repeat }) => {
    if (key === 'Enter' && repeat) return;
    if (key === 'Enter' && chosen) return void run(chosen);
    // The answers have the keyboard now. The first one is where it begins.
    if (hasQuestion) return panel.current?.querySelector<HTMLElement>('[data-first-answer]')?.focus();
    const next = (current + (key === 'ArrowDown' ? 1 : -1) + lines.length) % lines.length;
    setPicked(lines[next]?.id ?? null);
    panel.current?.querySelectorAll('.hit')[next]?.scrollIntoView?.({ block: 'nearest' });
  };
  useLayoutEffect(() => onKeys({ press: (event) => onKey.current(event) }), [onKeys]);

  const backToLine = () => field.current?.focus({ preventScroll: true });
  const drawLine = (one: FoundLine) => (
    <FoundButton key={one.id} line={one} isActive={one === chosen} onPick={() => setPicked(one.id)} onRun={() => void run(one)} />
  );

  return (
    <>
      {!words && <SmartHint phase={results.phase} smart={smart} onEnable={results.enableSmartSearch} />}
      <FoundPanel open={isOpen && words !== ''} words={words} box={panel}>
        {isAsking && (
          <SureQuestion
            count={tasksIn(query).length}
            onNote={() => void does.saveNote()}
            onSure={() => does.addAll(tasksIn(query))}
            onNo={() => {
              setIsAsking(false);
              backToLine();
            }}
          />
        )}
        {fits.asks && (
          <SlipQuestion
            // Other words are another question.
            key={words}
            slipped={fits.asks} now={now} reminders={saved}
            onAnswer={(answer) => void does.add(answer)}
            onKeep={() => void does.add()}
            onDay={does.openDay}
            onBack={backToLine}
          />
        )}
        {fits.day && <DayRow reminders={saved} now={now} day={fits.day} onPress={pressDay} />}
        {!isAsking && <FoundGroups fits={fits} draw={drawLine} />}
        {fits.isLooking && <HowWell words={words} results={results} hasFound={!lines.every(isOffer)} />}
      </FoundPanel>
      {/* Tells a screen reader which line Enter would run while the arrow keys move. */}
      <span className="sr-only" role="status">
        {isOpen && words && !isAsking && saysNext(chosen, fits)}
      </span>
    </>
  );
}

function saysNext(chosen: FoundLine | undefined, { asks }: Fits) {
  if (asks) return `${asks.slips[0]?.why}. Press Enter to answer`;
  if (!chosen) return null;
  return [`${chosen.spoken ?? ''}${chosen.title}`, needsDone(chosen) && 'Done', chosen.side].filter(Boolean).join(', ');
}

/** That nothing was found, and what would find more. Whoever named a day or a time adds something, and it is no news to them. */
function HowWell({ words, results, hasFound }: { words: string; results: Results; hasFound: boolean }) {
  return (
    <>
      {!hasFound && (
        <p className="found-nothing">
          {results.phase.kind === 'looking' ? 'Nothing yet for' : 'No matching notes or reminders for'}{' '}
          &ldquo;{words}&rdquo;.
        </p>
      )}
      {words.length >= 3 && (
        <SmartSearchStatus phase={results.phase} onEnable={results.enableSmartSearch} onDecline={results.declineSmartSearch} />
      )}
    </>
  );
}

/** The lines, each kind under its heading. */
function FoundGroups({ fits, draw }: { fits: Fits; draw: (line: FoundLine) => ReactNode }) {
  return fits.groups.filter(({ parts }) => parts.some(({ lines }) => lines.length > 0)).map(({ name, parts }) => (
    <div key={name} role="group" aria-label={name} className="found-group">
      <p className="section-label" aria-hidden="true">{name}</p>
      {parts.map((part, at) =>
        part.name ? (
          <div key={part.name} role="group" aria-label={part.name} className="universal-search-group">
            {part.lines.map(draw)}
          </div>
        ) : (
          <Fragment key={at}>{part.lines.map(draw)}</Fragment>
        )
      )}
    </div>
  ));
}
