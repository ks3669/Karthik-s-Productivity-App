import {
  Fragment, memo, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties
} from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { Bell, BellPlus } from 'lucide-react';
import { createReminderFromText, openReminders } from '../../../core/bridge/playgroundBridge';
import { rememberPlanned } from '../../../core/bridge/plannedDay';
import { bringBackReminder, putOnDay, removeReminder } from '../../../core/bridge/savedReminder';
import { flyTo, placeInMenu } from '../../../core/ui/fly';
import { pressed } from '../../../core/ui/pressed';
import { useCloseOutside } from '../../../core/ui/useCloseOutside';
import { useSay } from '../../../core/ui/useSay';
import { dayName } from '../../../domain/reminders/inWords';
import type { ReminderItem } from '../../../domain/reminders/types';
import { askBelow, linesIn, wordsNow } from '../utils/linePlaces';
import { reminderWhen } from '../utils/reminderWhen';
import { AskWhen, keepCursor } from './AskWhen';

const ASKING_MS = 9000;
/** Long enough to see which day was pressed. */
const CHOSEN_MS = 350;

/** The lines of all checklists in the note, and which of them is asked about. */
function useLines(editor: Editor) {
  const [follow, read] = useMemo(() => {
    const tellWhenChanged = (tell: () => void) => {
      editor.on('transaction', tell);
      return () => {
        editor.off('transaction', tell);
      };
    };
    return [tellWhenChanged, () => linesIn(editor.state)];
  }, [editor]);
  return useSyncExternalStore(follow, read);
}

/** Which bells ring, and which comes first: those of the lines that got a reminder while the note is open. */
function useTurns(found: Map<number, ReminderItem | undefined>, reminders: ReminderItem[]) {
  const before = useRef({ found, reminders });
  const [turns, setTurns] = useState(new Map<number, number>());
  useLayoutEffect(() => {
    const was = before.current;
    before.current = { found, reminders };
    // Other words can find a reminder that was there all the time. That is no news.
    if (was.reminders === reminders) return;
    const fresh = [...found.keys()].filter((key) => found.get(key) && was.found.has(key) && !was.found.get(key));
    if (fresh.length) setTurns((old) => new Map([...old, ...fresh.map((key, i) => [key, i] as const)]));
  }, [found, reminders]);
  return turns;
}

interface LineBellProps {
  words: string;
  reminder?: ReminderItem;
  isAsked: boolean;
  /** Its place among the bells that ring now. */
  turn?: number;
  isWriting: boolean;
  onPress: () => void;
}

function LineBell({ words, reminder, isAsked, turn, isWriting, onPress }: LineBellProps) {
  return (
    <span className="line-tools" style={{ '--turn': turn ?? 0 } as CSSProperties}>
      <button
        type="button"
        className={`line-bell${reminder ? ' is-set' : ''}${reminder && turn !== undefined ? ' just-set' : ''}`}
        aria-label={`${reminder ? 'Change the reminder' : 'Make a reminder'}: ${words}`}
        aria-expanded={reminder ? isAsked : undefined}
        title={reminder ? 'Change this reminder' : 'Remind me about this'}
        // While somebody writes, the Tab key belongs to the text.
        tabIndex={isWriting ? -1 : undefined}
        onMouseDown={keepCursor}
        // The second press of a double click would close the question again.
        onClick={(event) => event.detail < 2 && onPress()}
      >
        <BellPlus size={16} className="is-plus" aria-hidden="true" />
        <Bell size={16} className="is-full" aria-hidden="true" />
      </button>
      {reminder && <span className="line-day">{reminderWhen(reminder, new Date())}</span>}
    </span>
  );
}

interface LineBellsProps {
  editor: Editor;
  isWriting: boolean;
  noteId: string;
  noteTitle: string;
  reminders: ReminderItem[];
}

/**
 * A quiet bell behind each open line of a checklist. Pressing it makes a reminder of the line at once,
 * and asks below the line when. A line that has a reminder shows it, wherever that was made.
 */
export const LineBells = memo(function LineBells({ editor, isWriting, noteId, noteTitle, reminders }: LineBellsProps) {
  const say = useSay();
  const { lines, asked } = useLines(editor);
  const find = useMemo(() => openReminders(noteId, reminders), [noteId, reminders]);
  const found = useMemo(() => new Map(lines.map(({ key, words }) => [key, find(words)])), [lines, find]);
  const turns = useTurns(found, reminders);
  const [told, setTold] = useState('');
  const isMaking = useRef(false);

  useCloseOutside(
    asked !== null,
    (part) => part.matches('.line-remind, .line-below'),
    () => askBelow(editor, null)
  );
  // It goes by itself, but not while the mouse or the keyboard is there.
  const closeIfIdle = useEffectEvent((key: number) => {
    const line = lines.find((one) => one.key === key);
    if (!line || asked !== key) return;
    const isInUse = [line.behind, line.below].some((place) => place?.contains(document.activeElement));
    if (!isInUse && !line.below?.matches(':hover')) askBelow(editor, null);
  });
  useEffect(() => {
    if (asked === null) return;
    const timer = window.setInterval(() => closeIfIdle(asked), ASKING_MS);
    return () => window.clearInterval(timer);
  }, [asked, editor]);

  /** Not when another line is asked about by now. */
  const close = (key: number) => {
    if (linesIn(editor.state).asked === key) askBelow(editor, null);
  };

  const press = async (key: number) => {
    const words = wordsNow(editor.state, key);
    if (find(words)) return askBelow(editor, asked === key ? null : key);
    if (!words || isMaking.current) return;
    isMaking.current = true;
    const isMade = await createReminderFromText(words, { noteId, noteTitle }).finally(() => {
      isMaking.current = false;
    });
    if (!isMade) return;
    askBelow(editor, key);
    setTold('Reminder made');
  };

  const choose = (key: number, reminder: ReminderItem, day: string) => {
    const now = new Date();
    void putOnDay(reminder.id, day, now);
    rememberPlanned(reminder.id, day);
    flyTo(pressed(), reminder.title, placeInMenu('calendar'));
    setTold(dayName(day, now));
    window.setTimeout(() => close(key), CHOSEN_MS);
  };

  const remove = async (key: number, reminder: ReminderItem) => {
    close(key);
    if (!(await removeReminder(reminder.id))) return;
    say(`Moved to the Recycle Bin: ${reminder.title}`, {
      undo: async () => {
        if (!(await bringBackReminder(reminder.id))) say('It was deleted for good on another device');
      }
    });
  };

  return (
    <>
      <span role="status" className="sr-only">{told}</span>
      {lines.map(({ key, words, behind, below }) => {
        const reminder = found.get(key);
        const shared = { reminder, isWriting };
        return (
          <Fragment key={key}>
            {createPortal(
              <LineBell
                {...shared}
                words={words}
                isAsked={asked === key}
                turn={turns.get(key)}
                onPress={() => void press(key)}
              />,
              behind
            )}
            {below &&
              createPortal(
                <AskWhen
                  {...shared}
                  place={below}
                  isOpen={asked === key}
                  onDay={(day) => reminder && choose(key, reminder, day)}
                  onRemove={() => reminder && void remove(key, reminder)}
                />,
                below
              )}
          </Fragment>
        );
      })}
    </>
  );
});
