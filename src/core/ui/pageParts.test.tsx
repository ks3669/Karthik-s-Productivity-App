// @vitest-environment jsdom
import React, { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bell, Trash2 } from 'lucide-react';
import { Dialog, Overlay } from './Dialog';
import { LeafPlaces } from './LeafPlaces';
import { closeLeaves, openLeaf } from './leaves';
import { MoreMenu } from './MoreMenu';
import { Notice } from './Notice';
import { HeaderSlotProvider, PageHeader } from './PageHeader';
import { RowActions } from './RowActions';
import { useSay } from './useSay';

let host: HTMLElement;
let root: Root;
const show = (children: ReactNode) => act(async () => root.render(children));
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((el) => (el.getAttribute('aria-label') ?? el.textContent) === name);
const press = (el: Element | undefined | null) => act(async () => (el as HTMLElement).click());
const key = (name: string, target: EventTarget = document.activeElement ?? document) =>
  act(async () => target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })));

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('PageHeader', () => {
  it('puts the name and actions of a page into the bar of the app', async () => {
    const bar = document.createElement('header');
    document.body.append(bar);
    await show(
      <HeaderSlotProvider value={bar}>
        <main>
          <PageHeader title="Notes">
            <button type="button">New note</button>
          </PageHeader>
        </main>
      </HeaderSlotProvider>
    );
    expect(bar.querySelector('h1')?.textContent).toBe('Notes');
    expect(bar.querySelector('button')?.textContent).toBe('New note');
    expect(host.querySelector('main')?.textContent).toBe('');
  });

  it('says where its way back leads', async () => {
    const back = vi.fn();
    await show(<PageHeader back={{ label: 'Notes', onClick: back }} />);
    await press(button('Back to Notes'));
    expect(back).toHaveBeenCalledOnce();
  });
});

describe('MoreMenu', () => {
  const run = vi.fn();
  const menu = (
    <>
      <MoreMenu label="More">
        {(close) => (
          <button type="button" onClick={() => { run(); close(); }}>
            Import
          </button>
        )}
      </MoreMenu>
      <button type="button">Elsewhere</button>
    </>
  );
  beforeEach(() => run.mockClear());

  it('keeps its actions away until it is opened, and gives the keyboard back afterwards', async () => {
    await show(menu);
    expect(button('Import')).toBeUndefined();
    await press(button('More'));
    expect(button('More')?.getAttribute('aria-expanded')).toBe('true');
    await press(button('Import'));
    expect(run).toHaveBeenCalledOnce();
    expect(button('Import')).toBeUndefined();
    expect(document.activeElement).toBe(button('More'));
  });

  it('closes with Escape without closing what it is in', async () => {
    const outer = vi.fn();
    await show(menu);
    document.body.addEventListener('keydown', outer);
    await press(button('More'));
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await act(async () => document.activeElement!.dispatchEvent(escape));
    document.body.removeEventListener('keydown', outer);
    expect(button('Import')).toBeUndefined();
    expect(outer).not.toHaveBeenCalled();
    // A window of the browser itself asks only this.
    expect(escape.defaultPrevented).toBe(true);
  });

  it('closes when anything else is pressed or reached with the keyboard', async () => {
    await show(menu);
    await press(button('More'));
    await act(async () => button('Elsewhere')?.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(button('Import')).toBeUndefined();
    await press(button('More'));
    await act(async () => button('Elsewhere')?.focus());
    expect(button('Import')).toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });
});

describe('Dialog', () => {
  const closed = vi.fn();
  let say: ReturnType<typeof useSay>;
  function Page() {
    say = useSay();
    const [open, setOpen] = useState(false);
    const close = () => { closed(); setOpen(false); };
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Open</button>
        {open && (
          <Overlay>
            <Dialog title="Import a note" closeLabel="Close import" onClose={close}>
              <button type="button">Choose a file</button>
            </Dialog>
          </Overlay>
        )}
      </>
    );
  }
  const window_ = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const drag = (from: Element, to: Element) => act(async () => {
    from.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    to.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

  beforeEach(async () => {
    closed.mockClear();
    // jsdom draws nothing, so every element would count as hidden.
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
    await show(<Page />);
    button('Open')?.focus();
    await press(button('Open'));
  });
  afterEach(() => vi.restoreAllMocks());

  it('has a name, starts at the first answer and returns the keyboard when it closes', async () => {
    expect(document.getElementById(window_().getAttribute('aria-labelledby')!)?.textContent).toBe('Import a note');
    expect(document.activeElement?.textContent).toBe('Choose a file');
    await key('Escape');
    expect(closed).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(button('Open'));
  });

  it('has a quiet line of its own, which the keyboard reaches', async () => {
    const undo = vi.fn();
    await act(async () => say('Moved to tomorrow', { undo }));
    const answers = () => [...window_().querySelectorAll('button')].map((el) => el.textContent || el.getAttribute('aria-label'));
    expect(answers()).toEqual(['Choose a file', 'Close import', 'Undo']);
    // The keyboard goes round inside the window, and the line is part of it.
    button('Undo')?.focus();
    await key('Tab');
    expect(document.activeElement).toBe(button('Choose a file'));
    await press(button('Undo'));
    expect(undo).toHaveBeenCalledOnce();
    expect(closed).not.toHaveBeenCalled();
  });

  it('closes on a press next to it, but not when a selection ends there', async () => {
    await drag(button('Choose a file')!, window_());
    expect(closed).not.toHaveBeenCalled();
    await drag(window_(), window_());
    expect(closed).toHaveBeenCalledOnce();
  });
});

it('what opens on the page takes the keyboard, but never out of a window that lies over it', async () => {
  const page = (window: ReactNode) => <main className="ws-shell"><LeafPlaces page="Home" />{window}</main>;
  const leaf = () => document.querySelector('.leaf');
  await show(page(null));
  await act(async () => openLeaf('today'));
  expect(document.activeElement).toBe(leaf());
  await act(async () => closeLeaves());

  await show(page(<Overlay><Dialog title="Welcome back" onClose={() => {}}><button type="button">Sign in</button></Dialog></Overlay>));
  button('Sign in')!.focus();
  const taken: (EventTarget | null)[] = [];
  const note = ({ target }: FocusEvent) => void taken.push(target);
  document.addEventListener('focusin', note);
  await act(async () => openLeaf('today'));
  document.removeEventListener('focusin', note);
  expect(leaf()).not.toBeNull();
  expect(taken, 'Safari would not give it back').toEqual([]);
  expect(document.activeElement).toBe(button('Sign in'));
  await act(async () => closeLeaves());
});

it('Notice is read out, and what closes it has a name', async () => {
  const close = vi.fn();
  await show(<Notice onClose={close} closeLabel="Hide this tip">You can drag reminders</Notice>);
  expect(host.querySelector('[role="status"]')?.textContent).toBe('You can drag reminders');
  await press(button('Hide this tip'));
  expect(close).toHaveBeenCalledOnce();
});

it('an X shows one plain word, and a screen reader hears what it closes', async () => {
  await show(<Notice onClose={() => {}} closeLabel="Dismiss focus log prompt">How did it go?</Notice>);
  expect(button('Dismiss focus log prompt')?.dataset.tooltip).toBe('Dismiss');
  await show(<Notice onClose={() => {}} closeLabel="Not now">Turn on alerts?</Notice>);
  expect(button('Not now')?.dataset.tooltip).toBe('Not now');
});

it('RowActions offers the same actions to a mouse and behind one button on touch screens', async () => {
  const run = vi.fn();
  // Pressing a row can open it. Its own buttons do not.
  await show(
    <div onClick={() => run('open the row')}>
      <RowActions
        label="More for: Rent"
        actions={[
          { icon: Bell, label: 'Schedule', name: 'Schedule: Rent', run: () => run('schedule'), menuOnly: true },
          { icon: Trash2, label: 'Delete', name: 'Delete reminder: Rent', run: () => run('delete'), danger: true }
        ]}
      />
    </div>
  );
  // The row has its own place to press for the schedule, so only the menu repeats it.
  expect([...host.querySelectorAll('.row-actions button')].map((el) => el.getAttribute('aria-label'))).toEqual(['Delete reminder: Rent']);
  await press(button('Delete reminder: Rent'));
  await press(button('More for: Rent'));
  expect([...host.querySelectorAll('.menu-item')].map((el) => el.textContent)).toEqual(['Schedule', 'Delete']);
  await press(button('Schedule'));
  expect(run.mock.calls).toEqual([['delete'], ['schedule']]);
});
