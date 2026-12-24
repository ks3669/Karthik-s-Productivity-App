import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const COLD_DELAY_MS = 380;
const WARM_DELAY_MS = 90;
const WARM_WINDOW_MS = 350;
const VIEWPORT_PADDING = 12;

interface TooltipState {
  text: string;
  anchorCenterX: number;
  x: number;
  y: number;
  placement: 'top' | 'bottom';
}

export function claimTooltipTarget(el: Element | null): HTMLElement | null {
  if (!el || typeof el.closest !== 'function') return null;
  const target = el.closest<HTMLElement>('[data-tooltip], [title]');
  if (!target) return null;

  const nativeTitle = target.getAttribute('title')?.trim();
  if (nativeTitle) {
    target.setAttribute('data-tooltip', nativeTitle);
    // For a screen reader the tip is the name of a bare icon. A button that has a name of its own
    // keeps it, and the tip is read out after it.
    const name = target.getAttribute('aria-label') || target.textContent?.trim();
    if (!name) target.setAttribute('aria-label', nativeTitle);
    else if (name !== nativeTitle) target.setAttribute('aria-description', nativeTitle);
    target.removeAttribute('title');
  }

  const label = target.getAttribute('data-tooltip')?.trim();
  return label ? target : null;
}

function computePosition(rect: DOMRect, text: string): TooltipState | null {
  if (rect.width === 0 && rect.height === 0) return null;
  const centerX = rect.left + rect.width / 2;
  const showBelow = rect.top < 48;

  return {
    text,
    anchorCenterX: centerX,
    x: Math.max(VIEWPORT_PADDING, Math.min(window.innerWidth - VIEWPORT_PADDING, centerX)),
    y: showBelow ? rect.bottom + 8 : rect.top - 8,
    placement: showBelow ? 'bottom' : 'top'
  };
}

/**
 * Replaces sluggish ~2s native browser `title` tooltips with a snappy ~380ms
 * global tooltip (90ms warm handoff between adjacent icons) across the whole app
 * and dynamically expands + clamps to any helper text length.
 */
export function TooltipLayer() {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const lastClosedAtRef = useRef<number>(0);

  useEffect(() => {
    const clearPending = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };

    const hideNow = () => {
      clearPending();
      if (activeElRef.current) {
        activeElRef.current = null;
      }
      setTooltip((prev) => {
        if (prev) lastClosedAtRef.current = Date.now();
        return null;
      });
    };

    const scheduleFor = (target: HTMLElement) => {
      const label = target.getAttribute('data-tooltip')?.trim();
      if (!label) return;
      clearPending();
      activeElRef.current = target;

      const isWarm = Date.now() - lastClosedAtRef.current < WARM_WINDOW_MS;
      const delay = isWarm ? WARM_DELAY_MS : COLD_DELAY_MS;

      showTimerRef.current = window.setTimeout(() => {
        if (activeElRef.current !== target || !target.isConnected) return;
        const pos = computePosition(target.getBoundingClientRect(), label);
        if (!pos) return;
        setTooltip(pos);
      }, delay);
    };

    const onPointerOver = (e: PointerEvent) => {
      const target = claimTooltipTarget(e.target as Element | null);
      if (!target) return;
      if (activeElRef.current === target) return;
      scheduleFor(target);
    };

    const onPointerOut = (e: PointerEvent) => {
      const current = activeElRef.current;
      if (!current) return;
      const nextEl = e.relatedTarget as Node | null;
      if (nextEl && current.contains(nextEl)) return;
      const nextTarget = claimTooltipTarget(nextEl as Element | null);
      if (nextTarget === current) return;
      hideNow();
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = claimTooltipTarget(e.target as Element | null);
      if (!target) return;
      if (typeof target.matches === 'function' && !target.matches(':focus-visible')) return;
      scheduleFor(target);
    };

    const onFocusOut = () => {
      hideNow();
    };

    // After a press the button may have another name.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') hideNow();
    };

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('pointerdown', hideNow, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', hideNow, true);

    return () => {
      clearPending();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('pointerdown', hideNow, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', hideNow, true);
    };
  }, []);

  // Measure rendered tooltip width dynamically so long helper text never clips off viewport edges.
  useLayoutEffect(() => {
    if (!tooltip || !tooltipRef.current) return;
    const width = tooltipRef.current.offsetWidth || 0;
    if (width <= 0) return;

    const halfWidth = width / 2;
    const minCenter = Math.min(window.innerWidth / 2, VIEWPORT_PADDING + halfWidth);
    const maxCenter = Math.max(window.innerWidth / 2, window.innerWidth - VIEWPORT_PADDING - halfWidth);
    const nextX = Math.max(minCenter, Math.min(maxCenter, tooltip.anchorCenterX));

    if (Math.abs(nextX - tooltip.x) > 0.5) {
      setTooltip((prev) => (prev ? { ...prev, x: nextX } : null));
    }
  }, [tooltip]);

  if (!tooltip) return null;

  return createPortal(
    <div
      ref={tooltipRef}
      role="tooltip"
      className={`pg-tooltip pg-tooltip-${tooltip.placement}`}
      style={{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }}
    >
      {tooltip.text}
    </div>,
    document.body
  );
}
