import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { House, Moon, Palette, Plus, Search, Settings, Snowflake, UserRound, X, type LucideIcon } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import {
  createReminderFromText,
  setPendingFocusTask,
  setPendingHighlightTarget,
  startNote
} from '../core/bridge/playgroundBridge';
import { useSavedReminders } from '../core/bridge/useSavedReminders';
import { SharedWorkspace } from '../core/contributions/workspace';
import { HighlightedText } from '../core/search/HighlightedText';
import { SmartSearchStatus } from '../core/search/SmartSearchStatus';
import { useWorkspaceSearch } from '../core/search/useWorkspaceSearch';
import {
  THEME_PALETTE_OPTIONS,
  useOptionalAppTheme,
  type AppView,
  type ServiceKey
} from '../core/theme/ThemeContext';
import { WORKSPACE_SERVICE_ICONS, WORKSPACE_SERVICE_LABELS, WORKSPACE_SERVICE_ORDER } from '../core/theme/workspaceServices';
import { Ai } from '../core/ui/Ai';
import { fadesFrom } from '../core/ui/motionStart';
import { useFocusTrap } from '../core/ui/useFocusTrap';
import { noteTitleFrom } from '../domain/notes/title';
import { scheduleWords, whenFound } from '../domain/reminders/inWords';
import { heardSchedule, readReminder, saysWhen } from '../domain/reminders/readReminder';
import { isTooLong } from '../domain/reminders/title';
import './palette.css';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: AppView) => void;
}

interface PaletteAction {
  id: string;
  label: string;
  /** Right behind the label: when it is, or what it is. */
  hint: string;
  /** Read out before the hint. For the eyes the sign in front of the line says it. */
  kind?: string;
  /** One more word that finds it. It is not shown. */
  also?: string;
  /** The words that were searched for and are in the label. */
  found?: string[];
  /** Found by what it means and not by its words. */
  related?: boolean;
  /** When a related one is. For all others the hint says it. */
  when?: string;
  isDone?: boolean;
  /** Has only some of the words. */
  partial?: boolean;
  icon: LucideIcon;
  run: () => void | Promise<void>;
}

const PLACE_HINTS: Record<ServiceKey, string> = {
  reminder: 'Tasks and alerts',
  notes: 'Write and find',
  pomodoro: 'Timed work and breaks'
};

/** What opens with ⌘K: one white line for finding, going somewhere and adding, and below it what fits. */
export function CommandPalette({ open, onClose, onNavigate }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  /** The line that was chosen with the arrow keys or the mouse. Enter runs it, or else the first one. */
  const [picked, setPicked] = useState<string | null>(null);
  const themeCtx = useOptionalAppTheme();
  const sharedWorkspace = useContext(SharedWorkspace);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const pressedOutside = useRef(false);
  const answered = useRef(false);

  useFocusTrap(cardRef, open);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    answered.current = false;
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  const trimmed = open ? query.trim() : '';
  const activeSearch = trimmed.length >= 2;
  const hits = useWorkspaceSearch(activeSearch ? trimmed : '', 4, open);
  const saved = useSavedReminders(open);

  const actions = useMemo<PaletteAction[]>(() => {
    const go = (view: AppView) => () => {
      onNavigate(view);
      onClose();
    };
    const places: PaletteAction[] = [
      ...WORKSPACE_SERVICE_ORDER.map((id) => ({
        id: `go-${id}`,
        label: WORKSPACE_SERVICE_LABELS[id],
        hint: PLACE_HINTS[id],
        icon: WORKSPACE_SERVICE_ICONS[id],
        run: go(id)
      })),
      { id: 'go-home', label: 'Home', hint: 'Today and tomorrow', icon: House, run: go('home') },
      // The button for it on phones says "Account".
      { id: 'go-settings', label: 'Settings', hint: 'Themes, privacy and sync', also: 'Account', icon: Settings, run: go('settings') }
    ];
    const q = trimmed.toLowerCase();
    if (!q) return places;

    // Less common ones appear once something is typed, so the first list stays short.
    const change = (run: () => void) => () => {
      run();
      onClose();
    };
    const more: PaletteAction[] = [
      { id: 'go-about', label: 'About the creator', hint: 'Karthik Srivathsan Sekar', icon: UserRound, run: go('about') },
      ...(themeCtx
        ? [
            {
              id: 'toggle-mode',
              label: `Switch to ${themeCtx.mode === 'dark' ? 'light' : 'dark'} mode`,
              hint: 'Theme',
              icon: Moon,
              run: change(themeCtx.switchMode)
            },
            ...THEME_PALETTE_OPTIONS.map((pal) => ({
              id: `theme-${pal.id}`,
              label: `Use theme ${pal.name}`,
              hint: themeCtx.palette === pal.id ? 'In use' : 'Theme',
              icon: Palette,
              run: change(() => themeCtx.setPalette(pal.id))
            })),
            {
              id: 'toggle-snow',
              label: themeCtx.settings.snowEffect ? 'Turn off snow' : 'Turn on snow',
              hint: 'Background snowfall',
              icon: Snowflake,
              run: change(() => themeCtx.updateAccountSettings({ snowEffect: !themeCtx.settings.snowEffect }))
            }
          ]
        : [])
    ];
    const fitting = [...places, ...more]
      .filter(({ label, hint, also }) => [label, hint, also].some((words) => words?.toLowerCase().includes(q)))
      .map((a) => ({ ...a, found: [trimmed] }));
    if (!activeSearch) return fitting;

    const now = new Date();
    const reminderMatches: PaletteAction[] = hits.reminders.map((rem) => {
      // An example for somebody new is saved nowhere. Of that one only the search knows when it is.
      const own = saved?.find(({ id }) => id === rem.id);
      const when = own ? whenFound(own, now) : rem.scheduleLabel.replaceAll(' · ', ', ');
      const kind = rem.completed ? 'Done reminder' : 'Reminder';
      return {
        id: `hit-rem-${rem.id}`,
        label: rem.title,
        found: rem.matchedTerms,
        related: rem.related,
        partial: rem.partial,
        isDone: rem.completed,
        ...(rem.related
          ? { when, kind: rem.completed ? 'Done' : undefined, hint: 'Related reminder' }
          : when
            ? { kind, hint: when }
            : { hint: kind }),
        icon: WORKSPACE_SERVICE_ICONS.reminder,
        run: () => {
          setPendingHighlightTarget('reminder', rem.id);
          go('reminder')();
        }
      };
    });
    const noteMatches: PaletteAction[] = hits.notes.map((n) => {
      const share = hits.sharedById.get(n.id);
      return {
        id: `hit-note-${n.id}`,
        label: n.title,
        found: n.matchedTerms,
        related: n.related,
        partial: n.partial,
        hint: n.shared
          ? `${n.related ? 'Related shared' : 'Shared'}${n.sharedPeer ? ` · @${n.sharedPeer}` : ''}`
          : n.privateOriginal
            ? 'Private original'
            : n.related
              ? 'Related note'
              : 'Note',
        icon: WORKSPACE_SERVICE_ICONS.notes,
        run: () => {
          if (share && sharedWorkspace) {
            sharedWorkspace.openNote(share);
            onClose();
            return;
          }
          if (n.privateOriginal && sharedWorkspace?.openOriginal) {
            sharedWorkspace.openOriginal(n.id);
            onClose();
            return;
          }
          setPendingHighlightTarget('notes', n.id);
          go('notes')();
        }
      };
    });

    // Says before it is saved what was understood. One without a day counts for today.
    const understood = isTooLong(trimmed) ? null : readReminder(trimmed, now);
    const add: PaletteAction = !understood
      ? {
          // Only a note has room for all of it.
          id: 'quick-note',
          label: `Start a note: ${noteTitleFrom(trimmed).title}`,
          hint: '',
          icon: WORKSPACE_SERVICE_ICONS.notes,
          run: async () => {
            await startNote(trimmed);
            go('notes')();
          }
        }
      : {
          id: 'quick-rem',
          label: `Remind me: ${understood.title}`,
          hint: scheduleWords(heardSchedule(understood, now), now),
          icon: Plus,
          run: async () => {
            await createReminderFromText(trimmed);
            go('reminder')();
          }
        };
    const focus: PaletteAction = {
      id: 'quick-focus',
      label: `Start ${WORKSPACE_SERVICE_LABELS.pomodoro} for: ${trimmed}`,
      hint: '',
      icon: WORKSPACE_SERVICE_ICONS.pomodoro,
      run: () => {
        setPendingFocusTask(trimmed);
        go('pomodoro')();
      }
    };

    const results = [...reminderMatches, ...noteMatches];
    const complete = results.filter((hit) => !hit.related && !hit.partial);
    // A page called by its name comes before a note that only mentions the word. Anything that
    // changes a setting comes after them, so Enter never does that by surprise.
    const named = fitting.filter((a) => places.some(({ id }) => id === a.id) && a.label.toLowerCase().startsWith(q));
    // "Call mom Friday 3pm" or a whole page is something to add, not to find. Only what has all of these words
    // stays before it.
    const isToAdd = !understood || (saysWhen(understood) && understood.title.toLowerCase() !== q);
    const addFirst = isToAdd && complete.length === 0;
    return [
      ...(addFirst ? [add] : []),
      ...named,
      ...complete,
      ...results.filter((hit) => !hit.related && hit.partial),
      ...fitting.filter((a) => !named.includes(a)),
      ...results.filter((hit) => hit.related),
      ...(addFirst ? [] : [add]),
      focus
    ];
  }, [onClose, onNavigate, activeSearch, hits, saved, sharedWorkspace, themeCtx, trimmed]);

  // Another word means another list, so the arrow keys start at its top again. Results that come in
  // later move the lines, but never the choice.
  useEffect(() => setPicked(null), [trimmed, open]);
  const current = Math.max(0, actions.findIndex((action) => action.id === picked));
  const chosen = actions[current];

  /** A double press, or Enter held down, does it once. When it failed, it can be pressed again. */
  const answer = async (action: PaletteAction) => {
    if (answered.current) return;
    answered.current = true;
    try {
      await action.run();
    } catch (error) {
      answered.current = false;
      throw error;
    }
  };

  const onInputKey = (e: ReactKeyboardEvent) => {
    if (!chosen) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      void answer(chosen);
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const next = (current + (e.key === 'ArrowDown' ? 1 : -1) + actions.length) % actions.length;
    const action = actions[next];
    if (!action) return;
    setPicked(action.id);
    cardRef.current?.querySelectorAll('.cmd-item')[next]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={fadesFrom({ opacity: 0 })}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="cmd-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Quick command palette"
          // Selecting words and letting go next to the line is not a press next to it.
          onPointerDown={(e) => {
            pressedOutside.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            if (pressedOutside.current && e.target === e.currentTarget) onClose();
          }}
        >
          <div ref={cardRef} className="cmd-card">
            <div className="pill cmd-line">
              <Search size={18} aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                autoComplete="off"
                enterKeyHint="go"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKey}
                placeholder="Find or add anything"
                aria-label="Search, jump, or type a task to add"
                className="cmd-input"
              />
              <kbd className="kbd">Esc</kbd>
              <button type="button" className="icon-btn cmd-close" onClick={onClose} aria-label="Close search">
                <X size={17} aria-hidden="true" />
              </button>
            </div>

            <div className={`panel cmd-panel${actions.length > 0 ? ' is-on' : ''}`}>
              {actions.map((action, index) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => void answer(action)}
                  onPointerMove={() => setPicked(action.id)}
                  onFocus={() => setPicked(action.id)}
                  className={`hit cmd-item${index === current ? ' is-active' : ''}${action.id.startsWith('go-') ? ' is-place' : ''}`}
                >
                  <action.icon size={17} aria-hidden="true" />
                  <span className="cmd-words">
                    <span className={`cmd-label${action.isDone ? ' is-done' : ''}`}>
                      <HighlightedText text={action.label} terms={action.found} />
                    </span>{' '}
                    {action.when && <small>{action.when} </small>}
                    <small>
                      {action.kind && <span className="sr-only">{action.kind}, </span>}
                      {action.related ? <Ai>{action.hint}</Ai> : action.hint}
                    </small>
                  </span>
                </button>
              ))}
              {/* Tells a screen reader which line Enter would run while the arrow keys move. */}
              <span className="sr-only" role="status">
                {chosen?.label}
                {chosen?.id === 'quick-rem' && `, ${chosen.hint}`}
              </span>
              {trimmed.length >= 3 && (
                <SmartSearchStatus
                  phase={hits.phase} onEnable={hits.enableSmartSearch} onDecline={hits.declineSmartSearch}
                />
              )}
            </div>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
