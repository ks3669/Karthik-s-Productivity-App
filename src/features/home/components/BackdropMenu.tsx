import { Check, Image, Palette, Square } from 'lucide-react';
import { BACKDROP_OPTIONS, useOptionalAppTheme } from '../../../core/theme/ThemeContext';
import { MoreMenu } from '../../../core/ui/MoreMenu';

const SIGNS = { picture: Image, colors: Palette, plain: Square };

/** What lies behind Home, right where one looks at it. Settings has the same choice. */
export function BackdropMenu({ onMore }: { onMore: () => void }) {
  const theme = useOptionalAppTheme();
  if (!theme) return null;
  const { settings, updateAccountSettings } = theme;
  return (
    <MoreMenu label="Background" icon={<Image size={18} aria-hidden="true" />}>
      {(close) => (
        <>
          {BACKDROP_OPTIONS.map(({ id, name, about }) => {
            const Sign = SIGNS[id];
            const isOn = settings.backdrop === id;
            return (
              <button
                key={id}
                type="button"
                className="menu-item"
                aria-pressed={isOn}
                onClick={() => {
                  updateAccountSettings({ backdrop: id });
                  close();
                }}
              >
                <Sign size={16} aria-hidden="true" />
                <span>
                  {name}
                  <small className="menu-about">{about}</small>
                </span>
                {isOn && <Check size={16} className="menu-on" aria-hidden="true" />}
              </button>
            );
          })}
          <button type="button" className="menu-item" onClick={onMore}>
            <span>Other themes…</span>
          </button>
        </>
      )}
    </MoreMenu>
  );
}
