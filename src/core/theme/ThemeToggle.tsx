import { Moon, Sun } from 'lucide-react';
import { useAppTheme, type ServiceKey } from './ThemeContext';

interface ThemeToggleProps {
  service: ServiceKey;
  variant?: 'ocean' | 'surface';
}

export function ThemeToggle({ service, variant = 'ocean' }: ThemeToggleProps) {
  const { getTheme, toggleTheme } = useAppTheme();
  const mode = getTheme(service);
  const isDark = mode === 'dark';

  const variantClass = variant === 'surface' ? 'theme-toggle-light-surface' : '';

  return (
    <button
      type="button"
      data-theme-toggle={service}
      aria-pressed={isDark}
      aria-label={`Toggle ${service} dark or light mode`}
      onClick={() => toggleTheme(service)}
      className={`theme-toggle-btn ${variantClass}`}
    >
      <span className="theme-toggle-track" aria-hidden="true">
        <span className="theme-toggle-thumb" />
      </span>
      <span className="inline-flex items-center gap-1.5">
        {isDark ? <Moon size={13} aria-hidden="true" /> : <Sun size={13} aria-hidden="true" />}
        <span className="theme-toggle-label">{isDark ? 'Dark' : 'Light'}</span>
      </span>
    </button>
  );
}
