import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  FileText,
  Home,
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
  if (kind === 'pomodoro') return <Timer size={15} />;
  if (kind === 'reminder') return <Bell size={15} />;
  if (kind === 'notes') return <FileText size={15} />;
  if (kind === 'settings') return <Settings size={15} />;
  if (kind === 'about') return <UserRound size={15} />;
  if (kind === 'theme') return <Palette size={15} />;
  if (kind === 'mode') return <Moon size={15} />;
  if (kind === 'snow') return <Snowflake size={15} />;
  return <Home size={15} />;
}

export function CommandPalette({ open, onClose, onNavigate }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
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
      reminder: 'Tasks & alerts',
      notes: 'Doc editor',
      pomodoro: 'Timed work & breaks'
    };
    const base: PaletteAction[] = [
      ...WORKSPACE_SERVICE_ORDER.map((id) => ({
        id: `go-${id}`,
        label: `Open ${WORKSPACE_SERVICE_LABELS[id]}`,
        hint: hints[id],
        icon: id,
        run: () => {
          onNavigate(id);
          onClose();
        }
      })),
      {
        id: 'go-settings',
        label: 'Open Account Settings',
        hint: 'Themes, privacy & sync',
        icon: 'settings',
        run: () => {
          onNavigate('settings');
          onClose();
        }
      },
      {
        id: 'go-about',
        label: 'About the Creator',
        hint: 'Karthik Srivathsan Sekar',
        icon: 'about',
        run: () => {
          onNavigate('about');
          onClose();
        }
      },
      {
        id: 'go-home',
        label: 'Go to Productivity Hub Home',
        hint: 'Hub',
        icon: 'home',
        run: () => {
          onNavigate('home');
          onClose();
        }
      },
      ...(themeCtx
        ? [
            ...THEME_PALETTE_OPTIONS.map((pal) => ({
              id: `theme-${pal.id}`,
              label: `Switch Theme: ${pal.name}`,
              hint: themeCtx.settings.palette === pal.id ? 'Active' : pal.lightLabel,
              icon: 'theme' as const,
              run: () => {
                themeCtx.setPalette(pal.id);
                onClose();
              }
            })),
            {
              id: 'toggle-home-mode',
              label: `Switch Home to ${themeCtx.settings.homeMode === 'dark' ? 'Light' : 'Dark'} Mode`,
              hint: 'Appearance',
              icon: 'mode' as const,
              run: () => {
                themeCtx.setHomeMode(themeCtx.settings.homeMode === 'dark' ? 'light' : 'dark');
                onClose();
              }
            },
            {
              id: 'toggle-snow',
              label: themeCtx.settings.snowEffect
                ? 'Turn Off Background Snowfall'
                : 'Turn On Background Snowfall',
              hint: 'Seasonal effect',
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
      ? base.filter((a) => a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q))
      : base;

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
      filtered.unshift(...results.filter(hit => !hit.related));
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
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ duration: 0.13 }}
            className="cmd-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cmd-input-row">
              <Search size={16} className="opacity-60 shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && actions[0]) {
                    e.preventDefault();
                    void actions[0].run();
                  }
                }}
                placeholder="Jump to an app, or type a task to add / focus..."
                className="cmd-input"
              />
              <kbd className="cmd-kbd">Esc</kbd>
            </div>

            <div className="cmd-list">
              {actions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => void action.run()}
                  className="cmd-item"
                >
                  <span className="cmd-item-left">
                    <span className="cmd-item-icon" aria-hidden="true">
                      {action.id.startsWith('quick-') ? (
                        <Plus size={14} />
                      ) : (
                        <ActionIcon kind={action.icon} />
                      )}
                    </span>
                    <span className="font-semibold text-[0.88rem]">{action.label}</span>
                  </span>
                  <span className="text-[0.75rem] opacity-65 font-medium">{action.hint}</span>
                </button>
              ))}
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
