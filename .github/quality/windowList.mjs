import { openFilters } from './reminders.mjs';
import { readdirSync, readFileSync } from 'node:fs';

/**
 * Every window that lies on top of the app: the file that draws it, the page it opens on, and what leads there, one
 * press after the other. `windows.mjs` opens each of them. A new window has to be written down here, or the code
 * checks stop (`missingWindows`).
 *
 * `before` gets the page ready, and `onPhone` leads there on a small screen. `back` is where the keyboard belongs
 * afterwards, if not on the last button that was pressed. `stays` is a window without a way around it, so Escape
 * leaves it open.
 */
const named = name => page => page.getByRole('button', { name }).filter({ visible: true }).first();
const exactly = name => page => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();
const more = exactly('More for: Call mom back');
const calls = async page => {
  await openFilters(page);
  await exactly('3 Quick Calls')(page).click();
};

export const WINDOWS = [
  { name: 'Search', file: 'src/app/CommandPalette.tsx', on: 'reminder', by: [exactly('Search')], screens: ['desktop'] },
  { name: 'Sign in', file: 'src/core/auth/AuthModal.tsx', on: 'home', as: 'guest', by: [named(/^Sign in/)] },
  { name: 'Choose your username', file: 'src/core/auth/AuthModal.tsx', on: 'home', as: 'nameless', by: [], stays: true },
  { name: 'Start now', file: 'src/features/home/StartPage.tsx', on: 'home', by: [exactly('Start now')],
    // The clock goes on when it closes, and then the same button says "Go on".
    back: page => page.locator('.home-start') },
  { name: 'Import a note', file: 'src/features/notes/components/ImportNoteModal.tsx', on: 'notes',
    by: [exactly('More'), page => page.locator('.notes-library-import-btn')], back: exactly('More') },
  { name: 'Import a statement', file: 'src/features/finance/ImportWindow.tsx', on: 'finance', by: [exactly('Import statement')],
    // The button opens the window of the system first. Whoever has chosen a file there comes to this one.
    before: page => { page.on('filechooser', chooser => chooser.setFiles('src/domain/finance/read/samples/checking-three-months.csv')); } },
  { name: 'Diagram', file: 'src/features/notes/components/DiagramDialog.tsx', on: 'notes', by: [exactly('Diagram')],
    async before(page) {
      await page.getByText('Garden plan', { exact: true }).first().click();
      await exactly('Edit note')(page).click();
    } },
  { name: 'Profile picture', file: 'src/core/avatar/AvatarEditor.tsx', on: 'settings', by: [exactly('Change profile picture')] },
  { name: 'Notifications', file: 'src/core/contributions/Center.tsx', on: 'home', by: [named(/^Notifications/)] },
  { name: 'Focus card', file: 'src/features/pomodoro/components/FocusCard.tsx', on: 'reminder', by: [exactly('Focus on reminder: Call mom back')],
    onPhone: { by: [more, exactly('Focus')], back: more } },
  { name: 'Two minutes', file: 'src/features/reminders/components/TwoMinuteIgnition.tsx', on: 'reminder', by: [exactly('Start 2-minute ignition for: Call mom back')],
    onPhone: { by: [more, exactly('2 minutes')], back: more } },
  { name: 'Quick sprint, two minutes', file: 'src/features/reminders/components/TwoMinuteIgnition.tsx', on: 'reminder', before: calls, by: [exactly('Do these now')] },
  { name: 'Quick sprint, question', file: 'src/features/reminders/components/QuickSprint.tsx', on: 'reminder',
    before: page => named(/from earlier$/)(page).click(), by: [exactly('Do it now')],
    // This button folds away with the press. The one that opened it is still there.
    back: named(/from earlier$/) },
  { name: 'Quick sprint, end', file: 'src/features/reminders/components/QuickSprint.tsx', on: 'reminder', before: calls,
    by: [exactly('Do these now'), exactly('Skip'), exactly('Skip'), exactly('Skip')], back: exactly('Do these now') }
];

/** These two draw the frame that the others are made of. */
const FRAMES = ['src/core/ui/Dialog.tsx', 'src/features/reminders/components/StepWindow.tsx'];
const DRAWN = /<(?:Dialog|StepWindow|dialog)(?=[\s>])|\srole="(?:alert)?dialog"/g;

/** The files that draw more windows than are written down for them. */
export function missingWindows(files, windows = WINDOWS) {
  return files.filter(([file, code]) => file.endsWith('.tsx') && !FRAMES.includes(file) &&
    (code.match(DRAWN)?.length ?? 0) > windows.filter(one => one.file === file).length).map(([file]) => file);
}

/**
 * The files that open a window without the shared part, which switches the page behind off and keeps the keyboard in
 * front. Without it somebody presses buttons that lie behind the window.
 */
export const looseWindows = files => files.filter(([file, code]) => file !== 'src/core/ui/useFocusTrap.ts' &&
  (/\.show(?:Modal)?\(\)/.test(code) || (/aria-modal/.test(code.replace(/\[aria-modal/g, '')) && !/\buseFocusTrap\(/.test(code)) ||
    (/<dialog(?=[\s>])/.test(code) && !/\b(?:useShowModal|openModal)\(/.test(code)))).map(([file]) => file);

export const appFiles = () => readdirSync('src', { recursive: true }).filter(file => /(?<!\.test)\.tsx?$/.test(file))
  .map(file => [`src/${file}`, readFileSync(`src/${file}`, 'utf8')]);
