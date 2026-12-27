const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/**
 * `index.html` marks styles that got lost and asks for them again. Without them a page is black and
 * white, so it waits for them, but not for ever, and not for one that was given up (`data-gone`).
 */
async function stylesAreHere(): Promise<void> {
  for (let i = 0; i < 25 && document.querySelector('link[data-lost]:not([data-gone])'); i += 1) await pause(200);
}

/**
 * Loads a part of the app. On weak wifi it can get lost on the way, so it is asked for again before anybody
 * hears about it. Without any network there is nothing to wait for.
 */
export async function askAgain<T>(load: () => Promise<T>, waits = [500, 2000, 5000]): Promise<T> {
  const [wait, ...later] = waits;
  try {
    const part = await load();
    await stylesAreHere();
    return part;
  } catch (error) {
    if (wait === undefined || !navigator.onLine) throw error;
    await pause(wait);
    return askAgain(load, later);
  }
}
