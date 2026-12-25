import { useId } from 'react';
import { AS_TYPED } from './asTyped';

interface UsernameFieldProps {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  /** The last try failed because of this name. Then the rule below it turns red. */
  wrong: boolean;
}

export function UsernameField({ value, onChange, autoFocus, wrong }: UsernameFieldProps) {
  const rule = useId();
  return (
    <label className="field-label">
      Username
      <input
        type="text"
        {...AS_TYPED}
        required
        autoFocus={autoFocus}
        autoComplete="username"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={wrong}
        aria-describedby={rule}
        className="field"
      />
      <span id={rule} className="hint font-normal">
        3 to 24 letters, numbers, dots, _ or -
      </span>
    </label>
  );
}
