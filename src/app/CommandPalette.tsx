import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  Bell,
  FileText,
  House,
  Moon,
  Palette,
  Plus,
  Search,
  Settings,
  Snowflake,
  Timer,
  UserRound
} from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import {
  createReminderFromText,
  setPendingFocusTask,
  setPendingHighlightTarget
} from '../core/bridge/playgroundBridge';
import { SharedWorkspace } from '../core/contributions/workspace';
import { SmartSearchStatus } from '../core/search/SmartSearchStatus';
import { useWorkspaceSearch } from '../core/search/useWorkspaceSearch';
import {
  THEME_PALETTE_OPTIONS,
  useOptionalAppTheme,
  type AppView,
  type ServiceKey
} from '../core/theme/ThemeContext';
import { WORKSPACE_SERVICE_LABELS, WORKSPACE_SERVICE_ORDER } from '../core/theme/workspaceServices';
import { useFocusTrap } from '../core/ui/useFocusTrap';
import './palette.css';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: AppView) => void;
}

interface PaletteAction {
  id: string;
  label: string;
  related?: boolean;
  hint: string;
  icon:
    | 'home'
    | 'pomodoro'
    | 'reminder'
    | 'notes'
    | 'settings'
    | 'about'
    | 'theme'
    | 'mode'
    | 'snow';
  run: () => void | Promise<void>;
}

function ActionIcon({ kind }: { kind: PaletteAction['icon'] }) {
  if (kind === 'pomodoro') return <Timer size={16} />;
  if (kind === 'reminder') return <Bell size={16} />;
  if (kind === 'notes') return <FileText size={16} />;
  if (kind === 'settings') return <Settings size={16} />;
  if (kind === 'about') return <UserRound size={16} />;
  if (kind === 'theme') return <Palette size={16} />;
  if (kind === 'mode') return <Moon size={16} />;
  if (kind === 'snow') return <Snowflake size={16} />;
  return <House size={16} />;
}

export function CommandPalette({ open, onClose, onNavigate }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  /** The line that was chosen with the arrow keys or the mouse. Enter runs it, or else the first one. */
  const [picked, setPicked] = useState<string | null>(null);
  const themeCtx = useOptionalAppTheme();
  const sharedWorkspace = useContext(SharedWorkspace);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(cardRef, open);

  useEffect(() => {
    if (open) {
      setQuery('');
      const id = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(id);
    }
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

  const actions = useMemo<PaletteAction[]>(() => {
    const hints: Record<ServiceKey, string> = {
      reminder: 'Tasks and alerts',
      notes: 'Write and find',
      pomodoro: 'Timed work and breaks'
    };
    const places: PaletteAction[] = [
      ...WORKSPACE_SERVICE_ORDER.map((id) => ({
        id: `go-${id}`,
        label: WORKSPACE_SERVICE_LABELS[id],
        hint: hints[id],
        icon: id,
        run: () => {
          onNavigate(id);
          onClose();
        }
      })),
      {
        id: 'go-home',
        label: 'Home',
        hint: 'Today and tomorrow',
        icon: 'home',
        run: () => {
          onNavigate('home');
          onClose();
        }
      },
      {
        id: 'go-settings',
        label: 'Settings',
        hint: 'Themes, privacy and sync',
        icon: 'settings',
        run: () => {
          onNavigate('settings');
          onClose();
        }
      }
    ];
    // Less common ones appear once something is typed, so the first list stays short.
    const more: PaletteAction[] = [
      {
        id: 'go-about',
        label: 'About the creator',
        hint: 'Karthik Srivathsan Sekar',
        icon: 'about',
        run: () => {
          onNavigate('about');
          onClose();
        }
      },
      ...(themeCtx
        ? [
            {
              id: 'toggle-mode',
              label: `Switch to ${themeCtx.mode === 'dark' ? 'light' : 'dark'} mode`,
              hint: 'Theme',
              icon: 'mode' as const,
              run: () => {
                themeCtx.setMode(themeCtx.mode === 'dark' ? 'light' : 'dark');
                onClose();
              }
            },
            ...THEME_PALETTE_OPTIONS.map((pal) => ({
              id: `theme-${pal.id}`,
              label: `Use theme ${pal.name}`,
              hint: themeCtx.settings.palette === pal.id ? 'In use' : 'Theme',
              icon: 'theme' as const,
              run: () => {
                themeCtx.setPalette(pal.id);
                onClose();
              }
            })),
            {
              id: 'toggle-snow',
              label: themeCtx.settings.snowEffect ? 'Turn off snow' : 'Turn on snow',
              hint: 'Background snowfall',
              icon: 'snow' as const,
              run: () => {
                themeCtx.updateAccountSettings({ snowEffect: !themeCtx.settings.snowEffect });
                onClose();
              }
            }
          ]
        : [])
    ];

    const q = trimmed.toLowerCase();
    const filtered = q
      ? [...places, ...more].filter((a) => a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q))
      : places;

    if (activeSearch) {
      const reminderMatches: PaletteAction[] = hits.reminders.map((rem) => ({
        id: `hit-rem-${rem.id}`,
        label: rem.title,
        related: rem.related,
        hint: rem.related ? 'Related reminder' : rem.scheduleLabel ? `Reminder · ${rem.scheduleLabel}` : 'Reminder',
        icon: 'reminder',
        run: () => {
          setPendingHighlightTarget('reminder', rem.id);
          onNavigate('reminder');
          onClose();
        }
      }));
      const noteMatches: PaletteAction[] = hits.notes.map((n) => {
        const share = hits.sharedById.get(n.id);
        return {
          id: `hit-note-${n.id}`,
          label: n.title,
          related: n.related,
          hint: n.shared
            ? `${n.related ? 'Related shared' : 'Shared'}${n.sharedPeer ? ` · @${n.sharedPeer}` : ''}`
            : n.privateOriginal
              ? 'Private original'
              : n.related
                ? 'Related note'
                : 'Note',
          icon: 'notes',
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
            onNavigate('notes');
            onClose();
          }
        };
      });

      const results = [...reminderMatches, ...noteMatches];
      // A page called by its name comes before a note that only mentions the word. Anything that
      // changes a setting comes after them, so Enter never does that by surprise.
      const named = places.filter((place) => place.label.toLowerCase().startsWith(q));
      const others = filtered.filter((action) => !named.includes(action));
      filtered.splice(0, filtered.length, ...named, ...results.filter(hit => !hit.related), ...others);
      filtered.push(...results.filter(hit => hit.related));

      filtered.push(
        {
          id: 'quick-rem',
          label: `Add reminder: "${trimmed}"`,
          hint: 'Save to Reminders',
          icon: 'reminder',
          run: async () => {
            await createReminderFromText(trimmed);
            onNavigate('reminder');
            onClose();
          }
        },
        {
          id: 'quick-focus',
          label: `Start ${WORKSPACE_SERVICE_LABELS.pomodoro} for: "${trimmed}"`,
          hint: 'Launch timer',
          icon: 'pomodoro',
          run: () => {
            setPendingFocusTask(trimmed);
            onNavigate('pomodoro');
            onClose();
          }
        }
      );
    }

    return filtered;
  }, [onClose, onNavigate, activeSearch, hits, themeCtx, trimmed]);

  // Another word means another list, so the arrow keys start at its top again. Results that come in
  // later move the lines, but never the choice.
  useEffect(() => setPicked(null), [trimmed, open]);
  const current = Math.max(0, actions.findIndex((action) => action.id === picked));

  const onInputKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter' && actions[current]) {
      e.preventDefault();
      void actions[current].run();
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const next = (current + (e.key === 'ArrowDown' ? 1 : -1) + actions.length) % actions.length;
    setPicked(actions[next].id);
    cardRef.current?.querySelectorAll('.cmd-item')[next]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          className="cmd-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Quick command palette"
          onClick={onClose}
        >
          <m.div
            ref={cardRef}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.13 }}
            className="cmd-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cmd-input-row">
              <Search size={18} aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKey}
                placeholder="Search, jump, or type a task to add"
                aria-label="Search, jump, or type a task to add"
                className="cmd-input"
              />
              <kbd className="kbd">Esc</kbd>
            </div>

            <div className="cmd-list">
              {actions.map((action, index) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => void action.run()}
                  onPointerMove={() => setPicked(action.id)}
                  onFocus={() => setPicked(action.id)}
                  className={`menu-item cmd-item${index === current ? ' is-active' : ''}`}
                >
                  {action.id.startsWith('quick-') ? <Plus size={16} aria-hidden="true" /> : <ActionIcon kind={action.icon} />}
                  <span className="cmd-label">{action.label}</span>
                  <span className="menu-end">{action.hint}</span>
                </button>
              ))}
              {/* Tells a screen reader which line Enter would run while the arrow keys move. */}
              <span className="sr-only" role="status">{actions[current]?.label}</span>
            </div>
            {trimmed.length >= 3 && (
              <SmartSearchStatus
                phase={hits.phase} onEnable={hits.enableSmartSearch} onDecline={hits.declineSmartSearch}
              />
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
