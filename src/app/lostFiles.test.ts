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
    lose('link', { rel: 'stylesheet', href: '/a.css' });
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/b.css' }));
    await vi.advanceTimersByTimeAsync(500);
    expect(styles().map((one) => one.getAttribute('href'))).toEqual(['/a.css', '/b.css']);
    expect(styles()[0]?.getAttribute('data-lost')).toBe('1');
    styles()[0]?.dispatchEvent(new Event('load'));
    expect(document.querySelector('link[data-lost]')).toBeNull();
  });

  it('stops after six times', async () => {
    lose('link', { rel: 'stylesheet', href: '/a.css' });
    for (let i = 0; i < 10; i += 1) {
      await vi.advanceTimersByTimeAsync(30_000);
      styles()[0]?.dispatchEvent(new Event('error'));
    }
    expect(styles()[0]?.getAttribute('data-lost')).toBe('6');
  });

  it('says that the connection is weak when the app is lost, and offers a button in the end', () => {
    lose('script', { type: 'module', src: '/app.js' });
    expect(document.getElementById('root')?.textContent).toBe('Weak connection. Trying again…');
    sessionStorage.setItem('loaded-again', JSON.stringify({ tries: 6, at: Date.now() }));
    lose('script', { type: 'module', src: '/app.js' });
    expect(document.querySelector('#root button')?.textContent).toBe('Try again');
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

  it('leaves everything else alone, like a picture or a file that is only loaded ahead', () => {
    lose('img', { src: '/me.webp' });
    lose('link', { rel: 'modulepreload', href: '/later.js' });
    lose('script', { src: '/theme-init.js' });
    expect(document.getElementById('root')?.childElementCount).toBe(0);
    expect(document.querySelector('[data-lost]')).toBeNull();
  });
});
