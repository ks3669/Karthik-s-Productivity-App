import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { consumePendingHighlightTarget, onPendingHighlightTarget } from '../bridge/playgroundBridge';

const HOVER_GRACE_MS = 600;
const ELEMENT_WAIT_INTERVAL_MS = 50;
const ELEMENT_WAIT_MAX_MS = 1600;
const HIGHLIGHT_DURATION_MS = 3050;

function isElementComfortablyInView(el: HTMLElement, scrollContainer?: HTMLElement | null): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  const inViewport = rect.top >= 32 && rect.bottom <= window.innerHeight - 92;
  if (!inViewport) return false;

  if (scrollContainer && scrollContainer.scrollHeight > scrollContainer.clientHeight) {
    const parentRect = scrollContainer.getBoundingClientRect();
    return rect.top >= parentRect.top + 4 && rect.bottom <= parentRect.bottom - 4;
  }
  return true;
}

/**
 * Consumes a pending navigation highlight target, waits reliably across lazy route
 * loads and AnimatePresence transitions until the element is mounted, scrolls it into view
 * if needed (smoothly, or at once with "reduce motion"), and marks it for 3 seconds.
 */
export function useScrollAndHighlight(
  view: 'pomodoro' | 'reminder' | 'notes',
  selectorBuilder: (targetId?: string) => string,
  readyCount: number
): { highlightedId: string | null; clearHighlight: () => void } {
  const pendingRef = useRef<{ id?: string } | null>(null);
  const [asked, setAsked] = useState(0);

  // Read when the page stands, never while it is being drawn: React may throw a drawing away and
  // start again, and the target would be gone with it. A page that is already open listens for more.
  useLayoutEffect(() => {
    const take = () => {
      const target = consumePendingHighlightTarget(view);
      if (!target) return;
      pendingRef.current = target;
      setAsked((n) => n + 1);
    };
    take();
    return onPendingHighlightTarget(take);
  }, [view]);

  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const selectorBuilderRef = useRef(selectorBuilder);
  selectorBuilderRef.current = selectorBuilder;

  const clearTimerRef = useRef<number | null>(null);
  const activatedAtRef = useRef<number>(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
        clearTimerRef.current = null;
      }
    };
  }, []);

  const clearHighlight = useCallback((force = false) => {
    if (!force && Date.now() - activatedAtRef.current < HOVER_GRACE_MS) {
      return;
    }
    if (clearTimerRef.current !== null) {
      window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = null;
    }
    setHighlightedId(null);
  }, []);

  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending || readyCount <= 0) return;

    const targetId = pending.id ?? '__root__';
    const selector = selectorBuilderRef.current(pending.id);
    let cancelled = false;
    let pollTimer: number | null = null;
    let scrollFallbackTimer: number | null = null;
    let scrollTarget: EventTarget | null = null;
    let scrollListener: (() => void) | null = null;
    const startedWaitAt = Date.now();

    const startHighlight = () => {
      if (cancelled || !isMountedRef.current) return;
      pendingRef.current = null;
      activatedAtRef.current = Date.now();
      setHighlightedId(targetId);

      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
      clearTimerRef.current = window.setTimeout(() => {
        if (isMountedRef.current) {
          setHighlightedId(null);
        }
        clearTimerRef.current = null;
      }, HIGHLIGHT_DURATION_MS);
    };

    const tryLocateAndTrigger = () => {
      if (cancelled) return;
      const el = document.querySelector<HTMLElement>(selector);

      if (!el) {
        if (Date.now() - startedWaitAt < ELEMENT_WAIT_MAX_MS) {
          pollTimer = window.setTimeout(tryLocateAndTrigger, ELEMENT_WAIT_INTERVAL_MS);
        } else {
          pendingRef.current = null;
        }
        return;
      }

      const scrollParent = el.closest<HTMLElement>('.ws-stage-body');
      if (isElementComfortablyInView(el, scrollParent)) {
        startHighlight();
        return;
      }
      // Somebody who asked for less motion is there at once.
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        el.scrollIntoView({ block: 'center' });
        startHighlight();
        return;
      }

      const onScrollDone = () => {
        if (scrollFallbackTimer !== null) {
          window.clearTimeout(scrollFallbackTimer);
          scrollFallbackTimer = null;
        }
        if (scrollTarget && scrollListener) {
          scrollTarget.removeEventListener('scrollend', scrollListener);
        }
        scrollTarget = null;
        scrollListener = null;
        startHighlight();
      };

      scrollListener = onScrollDone;
      scrollTarget =
        scrollParent && scrollParent.scrollHeight > scrollParent.clientHeight
          ? scrollParent
          : window;
      scrollTarget.addEventListener('scrollend', onScrollDone, { once: true });
      scrollFallbackTimer = window.setTimeout(onScrollDone, 650);

      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    // Initial short settle delay lets route enter animations mount cleanly.
    pollTimer = window.setTimeout(tryLocateAndTrigger, 180);

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (scrollFallbackTimer !== null) window.clearTimeout(scrollFallbackTimer);
      if (scrollTarget && scrollListener) {
        scrollTarget.removeEventListener('scrollend', scrollListener);
      }
    };
  }, [asked, readyCount, view]);

  return { highlightedId, clearHighlight: () => clearHighlight(false) };
}
