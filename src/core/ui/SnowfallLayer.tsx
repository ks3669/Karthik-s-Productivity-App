import { useEffect, useMemo, useRef } from 'react';
import {
  useAppTheme,
  type AppView,
  type ThemeMode,
  type ThemePalette
} from '../theme/ThemeContext';

export interface SnowThemeStyle {
  flakePrimary: string;
  flakeSecondary: string;
  flakeOutline: string | null;
  isLightBackdrop: boolean;
}

export function getSnowThemeStyle(
  palette: ThemePalette,
  activeView: AppView,
  activeMode: ThemeMode
): SnowThemeStyle {
  if (palette === 'monochrome') {
    if (activeMode === 'light') {
      return {
        flakePrimary: 'rgba(255, 255, 255, 0.98)',
        flakeSecondary: 'rgba(228, 228, 231, 0.92)',
        flakeOutline: 'rgba(24, 24, 27, 0.34)',
        isLightBackdrop: true
      };
    }
    return {
      flakePrimary: 'rgba(250, 250, 250, 0.94)',
      flakeSecondary: 'rgba(212, 212, 216, 0.8)',
      flakeOutline: null,
      isLightBackdrop: false
    };
  }

  if (palette === 'classic') {
    const isLightBackdrop = activeView === 'pomodoro' && activeMode === 'light';
    if (isLightBackdrop) {
      return {
        flakePrimary: 'rgba(255, 255, 255, 0.96)',
        flakeSecondary: 'rgba(225, 239, 248, 0.92)',
        flakeOutline: 'rgba(71, 98, 122, 0.34)',
        isLightBackdrop: true
      };
    }

    if (activeMode === 'dark' && activeView === 'pomodoro') {
      return {
        flakePrimary: 'rgba(255, 250, 244, 0.94)',
        flakeSecondary: 'rgba(255, 224, 194, 0.78)',
        flakeOutline: null,
        isLightBackdrop: false
      };
    }

    if (activeMode === 'dark' && activeView === 'reminder') {
      return {
        flakePrimary: 'rgba(255, 252, 242, 0.94)',
        flakeSecondary: 'rgba(247, 229, 173, 0.8)',
        flakeOutline: null,
        isLightBackdrop: false
      };
    }

    if (activeMode === 'dark' && activeView === 'notes') {
      return {
        flakePrimary: 'rgba(245, 250, 255, 0.94)',
        flakeSecondary: 'rgba(189, 218, 255, 0.8)',
        flakeOutline: null,
        isLightBackdrop: false
      };
    }

    return {
      flakePrimary: 'rgba(255, 255, 255, 0.95)',
      flakeSecondary: 'rgba(205, 239, 252, 0.84)',
      flakeOutline: null,
      isLightBackdrop: false
    };
  }

  if (palette === 'matcha') {
    if (activeMode === 'light') {
      return {
        flakePrimary: 'rgba(255, 255, 255, 0.98)',
        flakeSecondary: 'rgba(232, 247, 238, 0.92)',
        flakeOutline: 'rgba(37, 109, 71, 0.32)',
        isLightBackdrop: true
      };
    }
    return {
      flakePrimary: 'rgba(244, 252, 247, 0.94)',
      flakeSecondary: 'rgba(168, 235, 192, 0.82)',
      flakeOutline: null,
      isLightBackdrop: false
    };
  }

  if (palette === 'sandstone') {
    if (activeMode === 'light') {
      return {
        flakePrimary: 'rgba(255, 254, 250, 0.98)',
        flakeSecondary: 'rgba(250, 238, 224, 0.92)',
        flakeOutline: 'rgba(155, 82, 48, 0.3)',
        isLightBackdrop: true
      };
    }
    return {
      flakePrimary: 'rgba(255, 249, 242, 0.94)',
      flakeSecondary: 'rgba(252, 211, 162, 0.8)',
      flakeOutline: null,
      isLightBackdrop: false
    };
  }

  // Lavender Dusk
  if (activeMode === 'light') {
    return {
      flakePrimary: 'rgba(255, 255, 255, 0.98)',
      flakeSecondary: 'rgba(239, 236, 255, 0.92)',
      flakeOutline: 'rgba(89, 66, 196, 0.3)',
      isLightBackdrop: true
    };
  }
  return {
    flakePrimary: 'rgba(250, 247, 255, 0.94)',
    flakeSecondary: 'rgba(213, 200, 255, 0.82)',
    flakeOutline: null,
    isLightBackdrop: false
  };
}

interface FallingFlake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vxDrift: number;
  phase: number;
  alpha: number;
  accent: boolean;
}

function createFlake(width: number, height: number, randomY: boolean): FallingFlake {
  return {
    x: Math.random() * width,
    y: randomY ? Math.random() * height : -8 - Math.random() * 40,
    r: 1.5 + Math.random() * 2.4,
    vy: 28 + Math.random() * 34,
    vxDrift: (Math.random() - 0.5) * 14,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.58 + Math.random() * 0.4,
    accent: Math.random() > 0.62
  };
}

export function SnowfallLayer({ activeView }: { activeView: AppView }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { settings, effectivePalette, themes } = useAppTheme();

  const activeMode: ThemeMode =
    activeView === 'pomodoro' || activeView === 'reminder' || activeView === 'notes'
      ? themes[activeView]
      : settings.homeMode;

  const snowStyle = useMemo(
    () => getSnowThemeStyle(effectivePalette, activeView, activeMode),
    [effectivePalette, activeView, activeMode]
  );

  const styleRef = useRef<SnowThemeStyle>(snowStyle);
  styleRef.current = snowStyle;

  useEffect(() => {
    if (!settings.snowEffect) return;
    if (typeof window === 'undefined') return;
    const reducedMotionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    if (reducedMotionQuery?.matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const densityScale =
      settings.snowIntensity === 'gentle'
        ? 0.55
        : settings.snowIntensity === 'blizzard'
          ? 1.55
          : 1;
    const flakeCount = Math.round((width < 640 ? 36 : 68) * densityScale);
    const flakes: FallingFlake[] = Array.from({ length: flakeCount }, () =>
      createFlake(width, height, true)
    );
    let lastTimestamp = performance.now();
    let elapsed = 0;
    let rafId = 0;
    let stopped = false;

    const drawFrame = (dt: number) => {
      const theme = styleRef.current;
      ctx.clearRect(0, 0, width, height);

      // Update and draw background snowflakes (avoid per-flake save/restore overhead)
      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        const sway = Math.sin(elapsed * 1.15 + f.phase) * 14;
        f.x += (f.vxDrift + sway) * dt;
        f.y += f.vy * dt;

        if (f.x < -12) f.x = width + 10;
        if (f.x > width + 12) f.x = -10;

        if (f.y > height + 10) {
          flakes[i] = createFlake(width, height, false);
          continue;
        }

        ctx.globalAlpha = f.alpha;
        ctx.fillStyle = f.accent ? theme.flakeSecondary : theme.flakePrimary;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
        if (theme.flakeOutline) {
          ctx.strokeStyle = theme.flakeOutline;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    };

    const isDocHidden = () =>
      document.hidden || document.visibilityState === 'hidden';
    let windowFocused =
      typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    const shouldPause = () => isDocHidden() || !windowFocused;

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (now: number) => {
      rafId = 0;
      if (stopped || shouldPause()) return;

      const dt = Math.min(0.05, Math.max(0.008, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      elapsed += dt;
      drawFrame(dt);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (stopped || rafId || shouldPause()) return;
      lastTimestamp = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const resumeIfActive = () => {
      if (isDocHidden()) {
        stopLoop();
        return;
      }
      if (!windowFocused) {
        // Keep flakes visible and still while unfocused (e.g., Chrome Split View) with zero rAF loop.
        stopLoop();
        drawFrame(0);
        return;
      }
      // Draw one immediate frame so snow is already alive the instant the user returns.
      drawFrame(0.016);
      startLoop();
    };

    const onVisibilityChange = () => {
      resumeIfActive();
    };

    const onBlur = () => {
      windowFocused = false;
      stopLoop();
    };

    const onFocus = () => {
      windowFocused = true;
      resumeIfActive();
    };

    const onResize = () => {
      resize();
      if (!isDocHidden() && !windowFocused) {
        drawFrame(0);
      }
    };

    const onReducedMotionChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) {
        stopLoop();
        ctx.clearRect(0, 0, width, height);
      } else {
        resumeIfActive();
      }
    };

    if (!isDocHidden() && !windowFocused) {
      drawFrame(0);
    } else {
      startLoop();
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('resize', onResize);
    reducedMotionQuery?.addEventListener?.('change', onReducedMotionChange);
    return () => {
      stopped = true;
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('resize', onResize);
      reducedMotionQuery?.removeEventListener?.('change', onReducedMotionChange);
    };
  }, [settings.snowEffect, settings.snowIntensity]);

  if (!settings.snowEffect) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0"
      style={{ zIndex: -1, opacity: 0.32 }}
    />
  );
}
