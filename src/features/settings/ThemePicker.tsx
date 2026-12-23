import { useEffect, useRef } from 'react';
import { THEME_PALETTE_OPTIONS, useAppTheme, type ThemePalette } from '../../core/theme/ThemeContext';

/** How long the mouse has to rest on a theme before the app shows it. Passing over does nothing. */
const REST_MS = 400;

/** The five looks, each drawn as a small page by day and by night. */
export function ThemePicker() {
  const { settings, setPalette, setPreviewPalette } = useAppTheme();
  const resting = useRef<number | undefined>(undefined);

  const stopPreview = () => {
    window.clearTimeout(resting.current);
    setPreviewPalette(null);
  };
  const startPreview = (palette: ThemePalette) => {
    window.clearTimeout(resting.current);
    resting.current = window.setTimeout(() => setPreviewPalette(palette), REST_MS);
  };
  useEffect(
    () => () => {
      window.clearTimeout(resting.current);
      setPreviewPalette(null);
    },
    [setPreviewPalette]
  );

  return (
    <div className="look-grid" role="radiogroup" aria-label="Color theme">
      {THEME_PALETTE_OPTIONS.map((look) => (
        <label
          key={look.id}
          className="look"
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') startPreview(look.id);
          }}
          onPointerLeave={stopPreview}
        >
          <input
            type="radio"
            name="palette"
            className="sr-only"
            checked={settings.palette === look.id}
            aria-describedby={`look-${look.id}`}
            onChange={() => {
              stopPreview();
              setPalette(look.id);
            }}
          />
          <span className="look-sample" aria-hidden="true">
            {[look.lightSwatches, look.darkSwatches].map(([page, quiet, accent]) => (
              <span key={page} style={{ background: page }}>
                <i style={{ background: quiet }} />
                <i style={{ background: quiet }} />
                <b style={{ background: accent }} />
              </span>
            ))}
          </span>
          <span className="look-name">{look.name}</span>
          <span id={`look-${look.id}`} className="sr-only">
            {look.description}
          </span>
        </label>
      ))}
    </div>
  );
}
