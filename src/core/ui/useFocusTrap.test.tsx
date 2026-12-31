// @vitest-environment jsdom
import { act, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFocusTrap, useShowModal, openModal } from './useFocusTrap';

let host: HTMLDivElement;
let root: Root;
const show = (page: ReactNode) => act(async () => root.render(page));
const button = (name: string) => [...document.querySelectorAll('button')].find((one) => one.textContent === name)!;
const at = () => document.activeElement?.textContent;
/** Sends the key. The answer says whether the browser may do its own part, like going to the next button. */
const key = (name: string, shiftKey = false) => {
  let isFree = true;
  act(() => {
    isFree = document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true }));
  });
  return isFree;
};

interface WindowProps { children: ReactNode; onEscape?: () => void; itself?: boolean; isLeaving?: boolean }
function Window({ children, onEscape = () => {}, itself = false, isLeaving = false }: WindowProps) {
  const whole = useRef<HTMLDivElement>(null);
  useFocusTrap(whole, true, onEscape, isLeaving);
  return <div ref={whole} role="dialog" aria-label="Window" tabIndex={itself ? -1 : undefined}>{children}</div>;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  // jsdom draws nothing, so every element would count as hidden.
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const Page = ({ children, row = true }: { children?: ReactNode; row?: boolean }) => (
  <main><section>{row && <button type="button">Open</button>}<button type="button">Delete</button></section>{children}</main>
);

describe('useFocusTrap', () => {
  it('goes round inside the window, also from words that are no button', async () => {
    await show(<Page />);
    button('Open').focus();
    await show(
      <Page>
        <Window>
          <p tabIndex={-1}>Read this</p><button type="button">One</button><button type="button" tabIndex={-1}>Not by Tab</button>
          <button type="button" disabled>Off</button><button type="button">Two</button>
          <div inert><button type="button">Folded away</button></div><p tabIndex={-1}>The end</p>
        </Window>
      </Page>
    );
    expect(at()).toBe('One');
    // From One to Two is the browser's part. After Two comes only what Tab does not reach.
    expect(key('Tab')).toBe(true);
    button('Two').focus();
    expect(key('Tab')).toBe(false);
    expect(at()).toBe('One');
    expect(key('Tab', true)).toBe(false);
    expect(at()).toBe('Two');
    const words = [...document.querySelectorAll<HTMLElement>('p')];
    words[0]!.focus();
    expect(key('Tab', true)).toBe(false);
    expect(at()).toBe('Two');
    words[1]!.focus();
    expect(key('Tab')).toBe(false);
    expect(at()).toBe('One');
    // Something on the page took the keyboard. The next key brings it back.
    button('Delete').focus();
    expect(key('Tab')).toBe(false);
    expect(at()).toBe('One');
  });

  it('starts at the window itself when that can take the keyboard, and does not leave it backwards', async () => {
    await show(<Page><Window itself><button type="button">Done</button><button type="button">Park it</button></Window></Page>);
    expect(document.activeElement?.getAttribute('role')).toBe('dialog');
    expect(key('Tab', true)).toBe(false);
    expect(at()).toBe('Park it');
  });

  it('gives the keyboard back, and to what was around the button when that is gone', async () => {
    await show(<Page />);
    button('Open').focus();
    await show(<Page><Window><button type="button">Close</button></Window></Page>);
    await show(<Page />);
    expect(at()).toBe('Open');

    await show(<Page><Window><button type="button">Close</button></Window></Page>);
    await show(<Page row={false} />);
    const around = document.activeElement as HTMLElement;
    expect(around.tagName).toBe('SECTION');
    // Only for now: nothing stays on it.
    button('Delete').focus();
    expect([around.hasAttribute('tabindex'), around.style.outline]).toEqual([false, '']);
  });

  it('leaves the keyboard to whoever took it meanwhile', async () => {
    await show(<Page />);
    button('Open').focus();
    await show(<Page><Window><button type="button">Close</button></Window></Page>);
    button('Delete').focus();
    await show(<Page />);
    expect(at()).toBe('Delete');
  });

  describe('when a page behind the window takes the keyboard, like a note that has just loaded', () => {
    const Behind = () => <div className="ws-shell"><button type="button">Note body</button></div>;
    const field = () => document.querySelector('input')!;

    it('has it back at once, where it was', async () => {
      await show(<><Behind /><Window><button type="button">Close</button><input aria-label="Password" /></Window></>);
      field().focus();
      button('Note body').focus();
      expect(document.activeElement).toBe(field());
      // Where it was is off by now, so it starts again.
      field().disabled = true;
      button('Note body').focus();
      expect(at()).toBe('Close');
    });

    it('has it back in the window on top, also from the one below', async () => {
      const lower = <Window key="below"><button type="button">Below</button></Window>;
      const upper = <Window key="above" itself><button type="button">Above</button></Window>;
      await show(<><Behind />{lower}{upper}</>);
      const isAbove = () => document.activeElement?.contains(button('Above'));
      expect(isAbove()).toBe(true);
      for (const name of ['Below', 'Note body']) {
        button(name).focus();
        expect(isAbove()).toBe(true);
      }
      await show(<><Behind />{lower}</>);
      button('Note body').focus();
      expect(at()).toBe('Below');
    });

    it('leaves it to what lies over the window, like a card of a reminder or a password manager', async () => {
      await show(<><Behind /><div role="region"><button type="button">Got it</button></div><Window><button type="button">Close</button></Window></>);
      button('Got it').focus();
      expect(at()).toBe('Got it');
    });

    it('lets go of it while the window fades away, and when it is gone', async () => {
      await show(<><Behind /><Window isLeaving><div inert><button type="button">Close</button></div></Window></>);
      button('Note body').focus();
      expect(at()).toBe('Note body');
      await show(<Behind />);
      button('Note body').blur();
      button('Note body').focus();
      expect(at()).toBe('Note body');
    });
  });

  describe('switches the page behind off', () => {
    const App = ({ children, note }: { children?: ReactNode; note?: ReactNode }) => (
      <>
        <div className="ws-shell">
          <aside><button type="button">Reminders</button></aside>
          <div className="ws-stage">
            <div className="ws-stage-body"><button type="button">Row</button>{note}</div>
            <div className="said-place"><button type="button">Undo</button></div>
          </div>
        </div>
        {children}
      </>
    );
    const isOff = (name: string) => Boolean(button(name).closest('[inert]'));
    const close = <button type="button">Close</button>;
    beforeEach(() => {
      // jsdom does not know `inert`. In a browser nothing in such a part can take the keyboard.
      const real = HTMLElement.prototype.focus;
      vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, how) {
        if (!this.closest('[inert]')) real.call(this, how);
      });
    });

    it('while a window is open, all but the quiet line, whose words are read out as the window closes', async () => {
      await show(<App />);
      button('Reminders').focus();
      await show(<App><Window>{close}</Window></App>);
      expect(['Reminders', 'Row', 'Undo', 'Close'].map(isOff)).toEqual([true, true, false, false]);
      await show(<App />);
      expect(['Reminders', 'Row'].map(isOff)).toEqual([false, false]);
      expect(at()).toBe('Reminders');
    });

    it('until the window begins to fade, and again when it comes back meanwhile, with the keyboard', async () => {
      await show(<App><Window>{close}</Window></App>);
      await show(<App><Window isLeaving>{close}</Window></App>);
      expect(isOff('Reminders')).toBe(false);
      button('Reminders').focus();
      expect(at()).toBe('Reminders');
      await show(<App><Window>{close}</Window></App>);
      expect(isOff('Reminders')).toBe(true);
      expect(at()).toBe('Close');
    });

    it('and on again before a new part of the page takes the keyboard, in the moment the window goes', async () => {
      const wasOff: boolean[] = [];
      const Note = () => {
        useLayoutEffect(() => void wasOff.push(isOff('Row')), []);
        return null;
      };
      await show(<App><Window>{close}</Window></App>);
      await show(<App note={<Note />} />);
      await show(<App><Window>{close}</Window></App>);
      await show(<App note={<Note />}><Window isLeaving>{close}</Window></App>);
      expect(wasOff).toEqual([false, false]);
    });

    it('from one window to the next in its place, and at the end the keyboard is where it was', async () => {
      await show(<App />);
      button('Row').focus();
      for (const step of [1, 2, 3]) {
        await show(<App><Window key={step}><button type="button">Step {step}</button></Window></App>);
        expect([isOff('Row'), at()]).toEqual([true, `Step ${step}`]);
      }
      await show(<App />);
      expect([isOff('Row'), at()]).toEqual([false, 'Row']);
    });

    it('also when the next one opens while the last one still fades with the keyboard in it', async () => {
      const step = (name: string, isLeaving = false) => <Window key={name} isLeaving={isLeaving}><button type="button">{name}</button></Window>;
      await show(<App />);
      button('Row').focus();
      await show(<App>{[step('First')]}</App>);
      await show(<App>{[step('First', true), step('Second')]}</App>);
      expect(at()).toBe('Second');
      await show(<App>{[step('Second')]}</App>);
      await show(<App />);
      expect(at()).toBe('Row');
    });

    it('and the window below, which has the keyboard as soon as the one on top fades', async () => {
      const lower = <Window key="below"><button type="button">Below</button></Window>;
      const upper = (isLeaving: boolean) => <Window key="above" isLeaving={isLeaving}><div inert={isLeaving}><button type="button">Above</button></div></Window>;
      await show(<App>{lower}</App>);
      await show(<App>{lower}{upper(false)}</App>);
      expect(['Reminders', 'Below', 'Above'].map(isOff)).toEqual([true, true, false]);
      await show(<App>{lower}{upper(true)}</App>);
      expect(['Reminders', 'Below'].map(isOff)).toEqual([true, false]);
      button('Undo').focus();
      expect(at()).toBe('Below');
      await show(<App>{lower}</App>);
      expect(at()).toBe('Below');
    });

    it('but not a window of the browser that is in the page, and takes over when that closes', async () => {
      HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
      const picture = <dialog><button type="button">Upload</button></dialog>;
      const escape = vi.fn();
      await show(<App note={picture}><Window onEscape={escape}>{close}</Window></App>);
      expect(isOff('Upload')).toBe(true);
      const whole = document.querySelector('dialog')!;
      openModal(whole);
      expect(['Reminders', 'Upload'].map(isOff)).toEqual([true, false]);
      button('Upload').focus();
      expect(at()).toBe('Upload');
      expect([key('Tab'), key('Escape')]).toEqual([true, true]);
      expect(escape).not.toHaveBeenCalled();
      whole.open = false;
      act(() => void whole.dispatchEvent(new Event('close')));
      expect(isOff('Row')).toBe(true);
      expect(at()).toBe('Close');
    });
  });

  it('has the keyboard itself while nothing in it can be pressed', async () => {
    await show(<Page />);
    button('Delete').focus();
    await show(<Page><Window><button type="button" disabled>Save</button></Window></Page>);
    expect(document.activeElement?.getAttribute('role')).toBe('dialog');
    expect(key('Tab')).toBe(false);
  });

  it.each([
    ['nobody', () => false],
    ['only the window itself', (part: HTMLElement) => part.matches('[role=dialog]')]
  ])('asks again until something in it has the keyboard, when Safari gives it to %s at first', async (_, canTake) => {
    vi.useFakeTimers();
    const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    const real = HTMLElement.prototype.focus;
    let isLoading = true;
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, how) {
      if (!isLoading || canTake(this)) real.call(this, how);
    });
    await show(<Page><Window><button type="button">Close</button></Window></Page>);
    await pass(500);
    expect(document.activeElement).not.toBe(button('Close'));
    isLoading = false;
    await pass(100);
    expect(at()).toBe('Close');
    // From then on it is left alone, like after a press on the words of the window.
    button('Close').blur();
    await pass(5000);
    expect(document.activeElement).toBe(document.body);
  });

  it('takes it from what is around everything, which nobody can type in', async () => {
    await show(<Page />);
    await show(<Page><Window><button type="button">Close</button></Window></Page>);
    host.tabIndex = -1;
    host.focus();
    expect(at()).toBe('Close');
  });

  it('with two windows only the one on top hears a key', async () => {
    const [below, above] = [vi.fn(), vi.fn()];
    const lower = <Window key="below" onEscape={below}><button type="button">Below</button></Window>;
    await show(<Page>{lower}</Page>);
    await show(<Page>{lower}<Window key="above" onEscape={above}><button type="button">Above</button></Window></Page>);
    button('Above').focus();
    expect(key('Tab')).toBe(false);
    expect(at()).toBe('Above');
    key('Escape');
    expect([below.mock.calls.length, above.mock.calls.length]).toEqual([0, 1]);
    await show(<Page>{lower}</Page>);
    expect(at()).toBe('Below');
    key('Escape');
    expect(below).toHaveBeenCalledOnce();
  });
});

it('useShowModal closes the window while it is still on the page, and finds a place when the button is gone', async () => {
  const isThere: boolean[] = [];
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; this.querySelector('button')!.focus(); });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { if (this.open) isThere.push(this.isConnected); this.open = false; });
  function Own() {
    const whole = useRef<HTMLDialogElement>(null);
    useShowModal(whole);
    return <dialog ref={whole}><button type="button">Close</button></dialog>;
  }
  await show(<Page />);
  button('Open').focus();
  await show(<Page><Own /></Page>);
  expect(at()).toBe('Close');
  await show(<Page row={false} />);
  expect(isThere).toEqual([true]);
  expect(document.activeElement?.tagName).toBe('SECTION');
});

it('openModal takes the keyboard when the browser puts it nowhere, also a moment later', async () => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
  await show(<dialog><button type="button">Upload</button><button type="button">Close</button></dialog>);
  const whole = document.querySelector('dialog')!;
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  openModal(whole);
  expect(at()).toBe('Upload');

  (document.activeElement as HTMLElement).blur();
  await frame();
  expect(at()).toBe('Upload');

  // Whoever is at another button of the window by then stays there.
  openModal(whole);
  button('Close').focus();
  await frame();
  expect(at()).toBe('Close');

  // A window that is closed again takes nothing.
  (document.activeElement as HTMLElement).blur();
  openModal(whole);
  (document.activeElement as HTMLElement).blur();
  whole.open = false;
  await frame();
  expect(document.activeElement).toBe(document.body);
  // Also not when it looks once more, after a tenth of a second.
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(document.activeElement).toBe(document.body);
});
