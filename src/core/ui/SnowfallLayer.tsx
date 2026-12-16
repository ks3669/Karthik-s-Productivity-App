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
  capTop: string;
  capBottom: string;
  capStroke: string;
  glowColor: string;
  isLightBackdrop: boolean;
}

const ISLAND_SELECTOR = '.ws-shell, .playground-shell, .service-shell, .app';
const BINS = 88;
const MAX_SPILL_FLAKES = 48;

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
        capTop: '#ffffff',
        capBottom: '#d4d4d8',
        capStroke: 'rgba(24, 24, 27, 0.32)',
        glowColor: 'rgba(255, 255, 255, 0.36)',
        isLightBackdrop: true
      };
    }
    return {
      flakePrimary: 'rgba(250, 250, 250, 0.94)',
      flakeSecondary: 'rgba(212, 212, 216, 0.8)',
      flakeOutline: null,
      capTop: '#fafafa',
      capBottom: '#b8b8c2',
      capStroke: 'rgba(228, 228, 231, 0.34)',
      glowColor: 'rgba(255, 255, 255, 0.28)',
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
        capTop: '#ffffff',
        capBottom: '#cde0ee',
        capStroke: 'rgba(71, 98, 122, 0.34)',
        glowColor: 'rgba(130, 170, 200, 0.25)',
        isLightBackdrop: true
      };
    }

    if (activeMode === 'dark' && activeView === 'pomodoro') {
      return {
        flakePrimary: 'rgba(255, 250, 244, 0.94)',
        flakeSecondary: 'rgba(255, 224, 194, 0.78)',
        flakeOutline: null,
        capTop: '#fffaf4',
        capBottom: '#dfd0c2',
        capStroke: 'rgba(255, 214, 178, 0.35)',
        glowColor: 'rgba(255, 232, 208, 0.35)',
        isLightBackdrop: false
      };
    }

    if (activeMode === 'dark' && activeView === 'reminder') {
      return {
        flakePrimary: 'rgba(255, 252, 242, 0.94)',
        flakeSecondary: 'rgba(247, 229, 173, 0.8)',
        flakeOutline: null,
        capTop: '#fffdf7',
        capBottom: '#ddd5bf',
        capStroke: 'rgba(245, 218, 142, 0.34)',
        glowColor: 'rgba(247, 229, 173, 0.32)',
        isLightBackdrop: false
      };
    }

    if (activeMode === 'dark' && activeView === 'notes') {
      return {
        flakePrimary: 'rgba(245, 250, 255, 0.94)',
        flakeSecondary: 'rgba(189, 218, 255, 0.8)',
        flakeOutline: null,
        capTop: '#f5f9ff',
        capBottom: '#c6dbf5',
        capStroke: 'rgba(155, 198, 250, 0.35)',
        glowColor: 'rgba(182, 214, 255, 0.36)',
        isLightBackdrop: false
      };
    }

    return {
      flakePrimary: 'rgba(255, 255, 255, 0.95)',
      flakeSecondary: 'rgba(205, 239, 252, 0.84)',
      flakeOutline: null,
      capTop: '#ffffff',
      capBottom: '#cfeaf7',
      capStroke: 'rgba(195, 235, 252, 0.42)',
      glowColor: 'rgba(185, 232, 252, 0.42)',
      isLightBackdrop: false
    };
  }

  if (palette === 'matcha') {
    if (activeMode === 'light') {
      return {
        flakePrimary: 'rgba(255, 255, 255, 0.98)',
        flakeSecondary: 'rgba(232, 247, 238, 0.92)',
        flakeOutline: 'rgba(37, 109, 71, 0.32)',
        capTop: '#ffffff',
        capBottom: '#cae4d3',
        capStroke: 'rgba(37, 109, 71, 0.34)',
        glowColor: 'rgba(255, 255, 255, 0.45)',
        isLightBackdrop: true
      };
    }
    return {
      flakePrimary: 'rgba(244, 252, 247, 0.94)',
      flakeSecondary: 'rgba(168, 235, 192, 0.82)',
      flakeOutline: null,
      capTop: '#f4fcf7',
      capBottom: '#a7dbb9',
      capStroke: 'rgba(154, 224, 179, 0.38)',
      glowColor: 'rgba(168, 235, 192, 0.32)',
      isLightBackdrop: false
    };
  }

  if (palette === 'sandstone') {
    if (activeMode === 'light') {
      return {
        flakePrimary: 'rgba(255, 254, 250, 0.98)',
        flakeSecondary: 'rgba(250, 238, 224, 0.92)',
        flakeOutline: 'rgba(155, 82, 48, 0.3)',
        capTop: '#fffefb',
        capBottom: '#e5cab1',
        capStroke: 'rgba(155, 82, 48, 0.32)',
        glowColor: 'rgba(255, 250, 242, 0.4)',
        isLightBackdrop: true
      };
    }
    return {
      flakePrimary: 'rgba(255, 249, 242, 0.94)',
      flakeSecondary: 'rgba(252, 211, 162, 0.8)',
      flakeOutline: null,
      capTop: '#fffaf3',
      capBottom: '#dec2a5',
      capStroke: 'rgba(242, 180, 118, 0.34)',
      glowColor: 'rgba(252, 211, 162, 0.3)',
      isLightBackdrop: false
    };
  }

  // Lavender Dusk
  if (activeMode === 'light') {
    return {
      flakePrimary: 'rgba(255, 255, 255, 0.98)',
      flakeSecondary: 'rgba(239, 236, 255, 0.92)',
      flakeOutline: 'rgba(89, 66, 196, 0.3)',
      capTop: '#ffffff',
      capBottom: '#d2cdf0',
      capStroke: 'rgba(89, 66, 196, 0.32)',
      glowColor: 'rgba(255, 255, 255, 0.42)',
      isLightBackdrop: true
    };
  }
  return {
    flakePrimary: 'rgba(250, 247, 255, 0.94)',
    flakeSecondary: 'rgba(213, 200, 255, 0.82)',
    flakeOutline: null,
    capTop: '#fbf9ff',
    capBottom: '#c9bcf4',
    capStroke: 'rgba(196, 180, 252, 0.36)',
    glowColor: 'rgba(213, 200, 255, 0.34)',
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

interface SpillFlake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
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

function getRoofCurveDrop(dxFromEdge: number, cornerRadius: number): number {
  if (dxFromEdge >= cornerRadius) return 0;
  const t = cornerRadius - dxFromEdge;
  return cornerRadius - Math.sqrt(Math.max(0, cornerRadius * cornerRadius - t * t));
}

function traceRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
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
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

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
    const spillFlakes: SpillFlake[] = [];
    const snowHeight = new Float32Array(BINS);

    const seedGentleDrift = () => {
      for (let i = 0; i < BINS; i += 1) {
        const edgeRatio = Math.sin((i / (BINS - 1)) * Math.PI);
        snowHeight[i] = edgeRatio * (1.8 + Math.sin(i * 0.42) * 0.55);
      }
    };
    seedGentleDrift();

    let lastIslandWidth = 0;
    let lastTimestamp = performance.now();
    let elapsed = 0;
    let shedCooldown = 0;
    let rafId = 0;

    const spawnSpill = (x: number, y: number, dir: -1 | 1, sizeScale = 1) => {
      if (spillFlakes.length >= MAX_SPILL_FLAKES) {
        spillFlakes.shift();
      }
      spillFlakes.push({
        x,
        y,
        vx: dir * (22 + Math.random() * 28),
        vy: 30 + Math.random() * 42,
        r: (2 + Math.random() * 2.1) * sizeScale,
        alpha: 0.9
      });
    };

    const tick = (now: number) => {
      if (document.visibilityState === 'hidden') {
        lastTimestamp = now;
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      const dt = Math.min(0.05, Math.max(0.008, (now - lastTimestamp) / 1000));
      lastTimestamp = now;
      elapsed += dt;
      shedCooldown = Math.max(0, shedCooldown - dt);

      const theme = styleRef.current;
      ctx.clearRect(0, 0, width, height);

      const islandEl = document.querySelector<HTMLElement>(ISLAND_SELECTOR);
      const rawRect = islandEl?.getBoundingClientRect() ?? null;
      const islandVisible =
        rawRect && rawRect.width > 80 && rawRect.height > 80 ? rawRect : null;
      const cornerRadius = islandEl
        ? Math.min(34, parseFloat(window.getComputedStyle(islandEl).borderTopLeftRadius) || 26)
        : 26;

      if (islandVisible && Math.abs(islandVisible.width - lastIslandWidth) > 40) {
        if (lastIslandWidth > 0) {
          seedGentleDrift();
        }
        lastIslandWidth = islandVisible.width;
      }

      const roofInset = islandVisible ? Math.min(cornerRadius * 0.45, 14) : 0;
      const capLeft = islandVisible ? islandVisible.left + roofInset : 0;
      const capRight = islandVisible ? islandVisible.right - roofInset : 0;
      const capWidth = Math.max(1, capRight - capLeft);
      const maxCap = Math.max(
        4,
        Math.min(width < 640 ? 6.5 : 10.5, (islandVisible?.top ?? 14) - 3)
      );

      // Update and draw background snowflakes
      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        const sway = Math.sin(elapsed * 1.15 + f.phase) * 14;
        f.x += (f.vxDrift + sway) * dt;
        f.y += f.vy * dt;

        if (f.x < -12) f.x = width + 10;
        if (f.x > width + 12) f.x = -10;

        // Check landing on the top edge of the island
        if (islandVisible && f.x >= capLeft && f.x <= capRight) {
          const u = (f.x - capLeft) / capWidth;
          const bin = Math.max(0, Math.min(BINS - 1, Math.round(u * (BINS - 1))));
          const dxFromEdge = Math.min(f.x - islandVisible.left, islandVisible.right - f.x);
          const roofY = islandVisible.top + getRoofCurveDrop(dxFromEdge, cornerRadius);
          const surfaceY = roofY - snowHeight[bin];

          if (f.y >= surfaceY && f.y <= roofY + 14) {
            const gain = 0.62 + f.r * 0.24;
            snowHeight[bin] += gain;
            if (bin > 0) snowHeight[bin - 1] += gain * 0.45;
            if (bin < BINS - 1) snowHeight[bin + 1] += gain * 0.45;
            flakes[i] = createFlake(width, height, false);
            continue;
          }
        }

        if (f.y > height + 10) {
          flakes[i] = createFlake(width, height, false);
          continue;
        }

        ctx.save();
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
        ctx.restore();
      }

      // Smooth snow drift mound, enforce cap, and shed excess over the island edges
      if (islandVisible) {
        for (let pass = 0; pass < 2; pass += 1) {
          for (let b = 1; b < BINS - 1; b += 1) {
            const avg = (snowHeight[b - 1] + snowHeight[b] * 2 + snowHeight[b + 1]) * 0.25;
            snowHeight[b] = snowHeight[b] * 0.8 + avg * 0.2;
          }
        }

        for (let b = 0; b < BINS; b += 1) {
          if (snowHeight[b] > maxCap) {
            const excess = snowHeight[b] - maxCap;
            snowHeight[b] = maxCap - excess * 0.15;
            const towardLeft = b < BINS / 2;
            const neighbor = towardLeft ? b - 1 : b + 1;
            if (neighbor >= 0 && neighbor < BINS) {
              snowHeight[neighbor] += excess * 0.65;
            }
            if (shedCooldown <= 0 || b < 6 || b > BINS - 7) {
              const edgeX = towardLeft
                ? islandVisible.left + Math.random() * 14
                : islandVisible.right - Math.random() * 14;
              const edgeY = islandVisible.top + 8;
              spawnSpill(edgeX, edgeY, towardLeft ? -1 : 1, 1.05);
              shedCooldown = 0.28;
            }
          }
        }

        // Taper outer shoulders and cascade accumulated edge snow downward off the sides
        const shoulderLimit = maxCap * 0.45;
        if (snowHeight[0] > shoulderLimit || snowHeight[1] > shoulderLimit) {
          const drop = Math.max(snowHeight[0], snowHeight[1]) * 0.45;
          snowHeight[0] *= 0.55;
          snowHeight[1] *= 0.72;
          spawnSpill(islandVisible.left + 4, islandVisible.top + 10, -1, Math.min(1.3, 0.8 + drop * 0.1));
        }
        if (snowHeight[BINS - 1] > shoulderLimit || snowHeight[BINS - 2] > shoulderLimit) {
          const drop = Math.max(snowHeight[BINS - 1], snowHeight[BINS - 2]) * 0.45;
          snowHeight[BINS - 1] *= 0.55;
          snowHeight[BINS - 2] *= 0.72;
          spawnSpill(islandVisible.right - 4, islandVisible.top + 10, 1, Math.min(1.3, 0.8 + drop * 0.1));
        }
      }

      // Update & draw cascading snow falling off the left and right edges of the island
      for (let i = spillFlakes.length - 1; i >= 0; i -= 1) {
        const sf = spillFlakes[i];
        sf.vy = Math.min(145, sf.vy + 52 * dt);
        sf.vx *= 1 - Math.min(0.6, 0.85 * dt);
        sf.x += sf.vx * dt;
        sf.y += sf.vy * dt;
        sf.alpha -= 0.08 * dt;

        if (sf.y > height + 16 || sf.alpha <= 0.05) {
          spillFlakes.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, sf.alpha);
        ctx.fillStyle = theme.flakePrimary;
        ctx.beginPath();
        ctx.arc(sf.x, sf.y, sf.r, 0, Math.PI * 2);
        ctx.fill();
        if (theme.flakeOutline) {
          ctx.strokeStyle = theme.flakeOutline;
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Punch out the interior of the island so snow never shows inside semi-transparent shells
      if (islandVisible) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        traceRoundedRectPath(
          ctx,
          islandVisible.left + 1.5,
          islandVisible.top + 1.5,
          Math.max(0, islandVisible.width - 3),
          Math.max(0, islandVisible.height - 3),
          Math.max(0, cornerRadius - 1.5)
        );
        ctx.fillStyle = '#000000';
        ctx.fill();
        ctx.restore();

        // Draw collected snowbank sitting right along the upper exterior roof rim of the island
        ctx.save();
        const grad = ctx.createLinearGradient(0, islandVisible.top - maxCap, 0, islandVisible.top + 10);
        grad.addColorStop(0, theme.capTop);
        grad.addColorStop(1, theme.capBottom);

        ctx.beginPath();
        for (let b = 0; b < BINS; b += 1) {
          const u = b / (BINS - 1);
          const px = capLeft + u * capWidth;
          const dxFromEdge = Math.min(px - islandVisible.left, islandVisible.right - px);
          const baseY = islandVisible.top + getRoofCurveDrop(dxFromEdge, cornerRadius);
          const topY = baseY - snowHeight[b];
          if (b === 0) {
            ctx.moveTo(px, baseY + 1.5);
            ctx.lineTo(px, topY);
          } else {
            ctx.lineTo(px, topY);
          }
        }
        for (let b = BINS - 1; b >= 0; b -= 1) {
          const u = b / (BINS - 1);
          const px = capLeft + u * capWidth;
          const dxFromEdge = Math.min(px - islandVisible.left, islandVisible.right - px);
          const baseY = islandVisible.top + getRoofCurveDrop(dxFromEdge, cornerRadius) + 2;
          ctx.lineTo(px, baseY);
        }
        ctx.closePath();

        if (!theme.isLightBackdrop) {
          ctx.shadowColor = theme.glowColor;
          ctx.shadowBlur = 7;
        }
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = theme.capStroke;
        ctx.lineWidth = theme.isLightBackdrop ? 1.15 : 0.9;
        ctx.stroke();
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [settings.snowEffect, settings.snowIntensity]);

  if (!settings.snowEffect) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0"
      style={{ zIndex: 1 }}
    />
  );
}
