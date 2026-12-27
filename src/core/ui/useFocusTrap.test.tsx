// @vitest-environment jsdom
import { act, useRef, type ReactNode } from 'react';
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

function Window({ children, onEscape = () => {}, itself = false }: { children: ReactNode; onEscape?: () => void; itself?: boolean }) {
  const whole = useRef<HTMLDivElement>(null);
  useFocusTrap(whole, true, onEscape);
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
      await show(<><Behind /><Window><div inert><button type="button">Close</button></div></Window></>);
      button('Note body').focus();
      expect(at()).toBe('Note body');
      await show(<Behind />);
      button('Note body').blur();
      button('Note body').focus();
      expect(at()).toBe('Note body');
    });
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
});
