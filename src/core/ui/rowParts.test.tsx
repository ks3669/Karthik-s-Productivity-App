// @vitest-environment jsdom
import React, { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bell, Trash2 } from 'lucide-react';
import { Again } from './Again';
import { Ai } from './Ai';
import { Drawer } from './Drawer';
import { FindBox } from './FindBox';
import { pressable } from './pressable';
import { RowActions } from './RowActions';
import { Unfold } from './Unfold';

let host: HTMLElement;
let root: Root;
const show = (children: ReactNode) => act(async () => root.render(children));
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((el) => (el.getAttribute('aria-label') ?? el.textContent) === name);
const press = (el: Element | undefined | null) => act(async () => (el as HTMLElement).click());
const key = (name: string, target: EventTarget = document.activeElement ?? document) =>
  act(async () => target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));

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
  vi.restoreAllMocks();
});

describe('Unfold', () => {
  function Question() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(!open)}>When</button>
        <Unfold open={open}>
          <input aria-label="Own time" defaultValue="" />
        </Unfold>
      </>
    );
  }
  const field = () => host.querySelector('input');
  /** jsdom moves nothing, so this stands for the time the part needs to close. */
  const moving = () => {
    let arrive = () => {};
    const finished = new Promise<void>((resolve) => { arrive = resolve; });
    Object.assign(HTMLElement.prototype, { getAnimations: () => [{ finished }] });
    return () => act(async () => arrive());
  };
  afterEach(() => Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations'));

  it('is not there at all while it is closed', async () => {
    await show(<Question />);
    expect(field()).toBeNull();
    await press(button('When'));
    expect(field()).not.toBeNull();
    expect(host.querySelector('.unfold')?.hasAttribute('inert')).toBe(false);
    await press(button('When'));
    expect(field()).toBeNull();
    expect(host.querySelector('.unfold')?.hasAttribute('inert')).toBe(true);
  });

  it('stays until it has closed, but nobody can use it on the way', async () => {
    await show(<Question />);
    await press(button('When'));
    const arrive = moving();
    await press(button('When'));
    expect(field()).not.toBeNull();
    expect(host.querySelector('.unfold')?.hasAttribute('inert')).toBe(true);
    await arrive();
    expect(field()).toBeNull();
  });

  it('keeps what is in it when it is opened again on the way', async () => {
    await show(<Question />);
    await press(button('When'));
    field()!.value = '7:15';
    const arrive = moving();
    await press(button('When'));
    await press(button('When'));
    await arrive();
    expect(field()?.value).toBe('7:15');
  });

  it('gives the keyboard back to where it came from', async () => {
    await show(<Question />);
    button('When')!.focus();
    await press(button('When'));
    await act(async () => field()!.focus());
    await press(button('When'));
    expect(document.activeElement).toBe(button('When'));
  });

  it('never gives it to a part of a date field that is gone', async () => {
    await show(<Question />);
    button('When')!.focus();
    await press(button('When'));
    await act(async () => field()!.focus());
    // When its day changes, the browser builds the month new and says the keyboard came from the old one.
    const month = document.createElement('span');
    await act(async () => void field()!.dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: month })));
    await press(button('When'));
    expect(document.activeElement).toBe(button('When'));
  });
});

it('Drawer says what is behind it, how many, and opens it', async () => {
  const toggle = vi.fn();
  const drawer = (open: boolean) => (
    <Drawer label="Completed" count={3} open={open} onToggle={toggle}>
      <p>Water the plants</p>
    </Drawer>
  );
  await show(drawer(false));
  const heading = host.querySelector('button')!;
  expect(heading.textContent).toBe('Completed3');
  expect(heading.getAttribute('aria-expanded')).toBe('false');
  expect(host.textContent).not.toContain('Water');
  await press(heading);
  expect(toggle).toHaveBeenCalledOnce();
  await show(drawer(true));
  expect(heading.getAttribute('aria-expanded')).toBe('true');
  expect(document.getElementById(heading.getAttribute('aria-controls')!)?.textContent).toBe('Water the plants');
});

describe('FindBox', () => {
  function Page({ seen }: { seen: (value: string) => void }) {
    const [value, setValue] = useState('');
    return <FindBox label="Search notes" value={value} onChange={(next) => { seen(next); setValue(next); }} />;
  }
  const field = () => host.querySelector('input')!;
  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });

  it('is a search field with a name, and grows with the words', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(210);
    const seen = vi.fn();
    await show(<Page seen={seen} />);
    expect([field().type, field().getAttribute('aria-label'), field().placeholder]).toEqual(['search', 'Search notes', 'Search notes']);
    const box = host.querySelector<HTMLElement>('.find')!;
    expect(box.style.getPropertyValue('--words')).toBe('0px');
    await type('the long name of a note');
    expect(seen).toHaveBeenLastCalledWith('the long name of a note');
    expect(box.classList.contains('has-words')).toBe(true);
    expect(parseInt(box.style.getPropertyValue('--words'))).toBeGreaterThan(210);
  });

  it('is emptied by its button and by Escape, which does nothing else', async () => {
    const outer = vi.fn();
    await show(<div onKeyDown={outer}><Page seen={vi.fn()} /></div>);
    await type('milk');
    // Pressed with the keyboard, the next word can be typed at once.
    await press(button('Clear search'));
    expect(field().value).toBe('');
    expect(document.activeElement).toBe(field());
    await type('milk');
    await key('Escape', field());
    expect(field().value).toBe('');
    expect(document.activeElement).toBe(document.body);
    expect(outer).not.toHaveBeenCalled();
  });
});

describe('RowActions in a row of the new list', () => {
  const run = vi.fn();
  const actions = [
    { icon: Bell, label: 'Choose a date', name: 'Schedule: Rent', run: () => run('schedule'), menuOnly: true },
    { icon: Trash2, label: 'Delete', name: 'Delete reminder: Rent', run: () => run('delete'), danger: true }
  ];
  const row = (
    <>
      <div className="row-line hover-row" onClick={() => run('open the row')}>
        <div className="row-words">
          <span className="row-title">Rent</span>
          <span className="row-info">
            <RowActions label="More for: Rent" actions={actions} />
          </span>
        </div>
      </div>
      <button type="button" onClick={() => run('elsewhere')}>Elsewhere</button>
    </>
  );
  const words = () => host.querySelector<HTMLElement>('.row-words > .row-what [role="group"]');
  beforeEach(async () => {
    run.mockClear();
    await show(row);
  });

  it('opens its words below the row, in place, and closes again after one is pressed', async () => {
    expect(words()).toBeNull();
    await press(button('More for: Rent'));
    expect(document.querySelector('.menu')).toBeNull();
    expect([...words()!.querySelectorAll('button')].map((el) => el.textContent)).toEqual(['Choose a date', 'Delete']);
    expect(words()!.getAttribute('aria-label')).toBe('More for: Rent');
    await press(button('Choose a date'));
    expect(run.mock.calls).toEqual([['schedule']]);
    expect(words()).toBeNull();
    expect(document.activeElement).toBe(button('More for: Rent'));
  });

  it('moves the page just far enough to show what opened, and only once it is open', async () => {
    vi.useFakeTimers();
    const seen = vi.fn();
    Element.prototype.scrollIntoView = seen;
    try {
      await press(button('More for: Rent'));
      expect(seen).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTime(400));
      expect(seen.mock.contexts).toEqual([words()]);
      expect(seen.mock.calls[0][0]).toMatchObject({ block: 'nearest' });
      // Closed again before it was open: then the page stays where it is.
      await press(button('More for: Rent'));
      await press(button('More for: Rent'));
      await press(button('More for: Rent'));
      await act(async () => vi.advanceTimersByTime(400));
      expect(seen).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('stays while something else is being pressed, so that press does not miss', async () => {
    await press(button('More for: Rent'));
    await act(async () => button('Elsewhere')!.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(words()).not.toBeNull();
    await press(button('Elsewhere'));
    expect(run.mock.calls).toEqual([['elsewhere']]);
    expect(words()).toBeNull();
  });

  it('is open in one row at a time', async () => {
    await show(
      <>
        {row}
        <div className="row-line hover-row">
          <div className="row-words">
            <RowActions label="More for: Milk" actions={actions} />
          </div>
        </div>
      </>
    );
    const open = () => [...host.querySelectorAll('.row-what [role="group"]')].map((el) => el.getAttribute('aria-label'));
    await press(button('More for: Rent'));
    await press(button('More for: Milk'));
    expect(open()).toEqual(['More for: Milk']);
  });

  it('closes with Escape and gives the keyboard back', async () => {
    await press(button('More for: Rent'));
    await key('Escape');
    expect(words()).toBeNull();
    expect(document.activeElement).toBe(button('More for: Rent'));
  });

  it('keeps the keyboard on a sign that says something else after it was pressed', async () => {
    function Note() {
      const [pinned, setPinned] = useState(false);
      const word = pinned ? 'Unpin' : 'Pin';
      return (
        <RowActions
          label="More for: Milk"
          actions={[
            { id: 'pin', icon: pinned ? Trash2 : Bell, label: word, name: `${word} note: Milk`, run: () => setPinned(!pinned) },
            { icon: Trash2, label: 'Delete', name: 'Delete note: Milk', run: () => run('delete') }
          ]}
        />
      );
    }
    await show(<Note />);
    button('Pin note: Milk')!.focus();
    await press(document.activeElement);
    expect(document.activeElement).toBe(button('Unpin note: Milk'));
    await press(document.activeElement);
    expect(document.activeElement).toBe(button('Pin note: Milk'));
    expect(run).not.toHaveBeenCalled();
  });

  it('shows the name of a sign above it where there is no room behind it', async () => {
    const signs = host.querySelector<HTMLElement>('.row-actions')!;
    const at = (right: number, event: Event) => act(async () => {
      vi.spyOn(signs, 'getBoundingClientRect').mockReturnValue({ right } as DOMRect);
      signs.querySelector('button')!.dispatchEvent(event);
    });
    const focus = () => new FocusEvent('focusin', { bubbles: true });
    expect(button('Delete reminder: Rent')?.dataset.name).toBe('Delete');
    await at(window.innerWidth - 20, focus());
    expect(signs.classList.contains('is-tight')).toBe(true);
    await at(200, focus());
    expect(signs.classList.contains('is-tight')).toBe(false);
    // The mouse did not move: what it stood on is gone, and now this row is under it.
    await at(window.innerWidth - 20, new MouseEvent('pointerover', { bubbles: true, relatedTarget: button('More for: Rent') }));
    expect(signs.classList.contains('is-tight')).toBe(true);
  });
});

it('RowActions looks for the room in the window it is in', async () => {
  const actions = [{ icon: Trash2, label: 'Delete', name: 'Delete: Rent', run: () => {} }];
  await show(<div className="ws-stage-body"><div className="dialog"><RowActions label="More for: Rent" actions={actions} /></div></div>);
  const [around, signs] = ['.dialog', '.row-actions'].map((part) => host.querySelector<HTMLElement>(part)!);
  vi.spyOn(around, 'getBoundingClientRect').mockReturnValue({ left: 100 } as DOMRect);
  vi.spyOn(around, 'clientWidth', 'get').mockReturnValue(400);
  for (const [right, isTight] of [[480, true], [300, false]] as const) {
    vi.spyOn(signs, 'getBoundingClientRect').mockReturnValue({ right } as DOMRect);
    await act(async () => void signs.querySelector('button')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true })));
    expect(signs.classList.contains('is-tight')).toBe(isTight);
  }
});

it('Ai marks words with three stars, each a clear step smaller than the one before', async () => {
  await show(
    <>
      <Ai>Related by meaning</Ai>
      <Ai>Errands</Ai>
    </>
  );
  expect([...host.querySelectorAll('.ai')].map((el) => el.textContent)).toEqual(['Related by meaning', 'Errands']);
  const stars = host.querySelector('svg')!;
  expect(stars.getAttribute('aria-hidden')).toBe('true');
  const widths = [...stars.querySelectorAll('path')].map((path) => {
    const across = [...path.getAttribute('d')!.matchAll(/([\d.]+) [\d.]+/g)].map((match) => Number(match[1]));
    return Math.max(...across) - Math.min(...across);
  });
  expect(widths).toHaveLength(3);
  expect(widths[2]).toBeLessThan(widths[0] / 2);
  expect(widths[0] - widths[1]).toBeCloseTo(widths[1] - widths[2], 1);
  // Two with the same name would share their colours, and lose them when the first one goes.
  const [one, other] = [...host.querySelectorAll('linearGradient')].map((ink) => ink.id);
  expect(one).not.toBe(other);
  expect(stars.getAttribute('fill')).toBe(`url(#${one})`);
});

it('Again says in words that something repeats', async () => {
  await show(<Again />);
  expect(host.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('repeats');
});

it('pressable makes words work like a button, with the mouse and with the keyboard', async () => {
  const open = vi.fn();
  await show(
    <span {...pressable(open)}>
      Water the plants <button type="button">Inside</button>
    </span>
  );
  const title = host.querySelector<HTMLElement>('[role="button"]')!;
  expect(title.tabIndex).toBe(0);
  await press(title);
  await key('Enter', title);
  await key(' ', title);
  expect(open).toHaveBeenCalledTimes(3);
  await key('a', title);
  await key('Enter', button('Inside'));
  expect(open).toHaveBeenCalledTimes(3);
});
