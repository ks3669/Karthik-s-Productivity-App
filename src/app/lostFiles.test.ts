// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const inPage = /<script>([\s\S]*?)<\/script>/.exec(readFileSync('index.html', 'utf8'))?.[1] ?? '';

describe('the script in the page that asks again for lost files', () => {
  let stop: AbortController;
  beforeEach(() => {
    stop = new AbortController();
    vi.useFakeTimers();
    sessionStorage.clear();
    document.body.innerHTML = '<div id="root"></div>';
    const listen = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((name: string, on: unknown, how?: unknown) =>
      listen(name, on as EventListener, { capture: how === true, signal: stop.signal }));
    new Function(inPage)();
  });
  afterEach(() => {
    stop.abort();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.head.replaceChildren();
  });
  const lose = (tag: string, more: Record<string, string>) => {
    const one = Object.assign(document.createElement(tag), more);
    document.head.append(one);
    one.dispatchEvent(new Event('error'));
    return one;
  };
  const styles = () => [...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')];

  it('is allowed by the site, and nothing else that stands in the page is', () => {
    const allowed = `'sha256-${createHash('sha256').update(inPage).digest('base64')}'`;
    const rules = /script-src ([^;]*);/.exec(readFileSync('vercel.json', 'utf8'))?.[1];
    expect(rules).toBe(`'self' 'wasm-unsafe-eval' ${allowed}`);
  });

  it('puts lost styles in the same place again, and takes the mark away when they are here', async () => {
    lose('link', { rel: 'stylesheet', href: '/assets/a.css' });
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/assets/b.css' }));
    await vi.advanceTimersByTimeAsync(500);
    expect(styles().map((one) => one.getAttribute('href'))).toEqual(['/assets/a.css', '/assets/b.css']);
    expect(styles()[0]?.getAttribute('data-lost')).toBe('1');
    styles()[0]?.dispatchEvent(new Event('load'));
    expect(document.querySelector('link[data-lost]')).toBeNull();
  });

  it('stops after six times', async () => {
    lose('link', { rel: 'stylesheet', href: '/assets/a.css' });
    for (let i = 0; i < 10; i += 1) {
      expect(styles()[0]?.hasAttribute('data-gone')).toBe(i > 5);
      await vi.advanceTimersByTimeAsync(30_000);
      styles()[0]?.dispatchEvent(new Event('error'));
    }
    expect(styles()[0]?.getAttribute('data-lost')).toBe('6');
  });

  it('says that the connection is weak when the app is lost, and offers a button in the end', () => {
    lose('script', { type: 'module', src: '/assets/app.js' });
    expect(document.getElementById('root')?.textContent).toBe('Weak connection. Trying again…');
    sessionStorage.setItem('loaded-again', '6');
    lose('script', { type: 'module', src: '/assets/app.js' });
    expect(document.querySelector('#root button')?.textContent).toBe('Try again');
  });

  it('still tells what the link from a mail said after it has loaded again, once', async () => {
    const page = document.documentElement;
    page.dataset.mailLink = 'confirmed';
    lose('script', { type: 'module', src: '/assets/app.js' });
    expect(sessionStorage.getItem('mail-link')).toBeNull();
    await vi.advanceTimersByTimeAsync(500);
    expect(sessionStorage.getItem('mail-link')).toBe('confirmed');
    delete page.dataset.mailLink;
    new Function(inPage)();
    expect([page.dataset.mailLink, sessionStorage.getItem('mail-link')]).toEqual(['confirmed', null]);
    delete page.dataset.mailLink;
    new Function(inPage)();
    expect(page.dataset.mailLink).toBeUndefined();
  });

  it('says that it is loading when the app takes long, but never over the app', async () => {
    const root = document.getElementById('root');
    await vi.advanceTimersByTimeAsync(2999);
    expect(root?.textContent).toBe('');
    await vi.advanceTimersByTimeAsync(1);
    expect(root?.textContent).toBe('Loading…');
    root?.replaceChildren('the app');
    new Function(inPage)();
    await vi.advanceTimersByTimeAsync(3000);
    expect(root?.textContent).toBe('the app');
  });

  it('never touches the page again once the app is here, whatever gets lost', async () => {
    const root = document.getElementById('root');
    root?.replaceChildren(Object.assign(document.createElement('input'), { value: 'half a sentence' }));
    lose('script', { type: 'module', src: '/assets/app.js' });
    window.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(root?.querySelector('input')?.value).toBe('half a sentence');
    expect(root?.childElementCount).toBe(1);
  });

  it('does not ask for files that a browser extension has put into the page', async () => {
    lose('script', { type: 'module', src: '/not-ours.js' });
    lose('script', { type: 'module', src: 'chrome-extension://made-up/assets/one.js' });
    lose('link', { rel: 'stylesheet', href: 'https://elsewhere.example/assets/one.css' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(document.getElementById('root')?.childElementCount).toBe(0);
    expect(document.querySelector('[data-lost]')).toBeNull();
    expect(sessionStorage.getItem('loaded-again')).toBeNull();
  });

  it('counts the tries until the app has arrived, however long each of them takes', async () => {
    for (let i = 0; i < 6; i += 1) {
      vi.setSystemTime(Date.now() + 10 * 60_000);
      lose('script', { type: 'module', src: '/assets/app.js' });
    }
    expect(document.querySelector('#root button')).toBeNull();
    lose('script', { type: 'module', src: '/assets/app.js' });
    expect(document.querySelector('#root button')?.textContent).toBe('Try again');
    // After a lost app this is no arrival.
    window.dispatchEvent(new Event('load'));
    expect(sessionStorage.getItem('loaded-again')).toBe('7');
  });

  it('forgets the tries when everything has arrived, and says so when the app does not start', async () => {
    sessionStorage.setItem('loaded-again', '4');
    window.dispatchEvent(new Event('load'));
    expect(sessionStorage.getItem('loaded-again')).toBeNull();
    await vi.advanceTimersByTimeAsync(3000);
    expect(document.getElementById('root')?.textContent).toBe('Loading…');
    await vi.advanceTimersByTimeAsync(7000);
    expect(document.getElementById('root')?.textContent).toBe('The page could not start.Try again');
  });

  it('leaves everything else alone, like a picture or a file that is only loaded ahead', () => {
    lose('img', { src: '/me.webp' });
    lose('link', { rel: 'modulepreload', href: '/later.js' });
    lose('script', { src: '/theme-init.js' });
    expect(document.getElementById('root')?.childElementCount).toBe(0);
    expect(document.querySelector('[data-lost]')).toBeNull();
  });
});
