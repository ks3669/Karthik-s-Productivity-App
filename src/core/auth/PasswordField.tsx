import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { AS_TYPED } from './asTyped';

interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Lets the browser offer the saved password, or make up a new one. */
  isNew?: boolean;
  describedBy?: string;
}

/** A password box that can show what was typed. */
export function PasswordField({ label, value, onChange, isNew = false, describedBy }: PasswordFieldProps) {
  const [shown, setShown] = useState(false);
  return (
    <label className="field-label">
      {label}
      <span className="auth-secret">
        <input
          type={shown ? 'text' : 'password'}
          {...AS_TYPED}
          required
          autoComplete={isNew ? 'new-password' : 'current-password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={describedBy}
          className="field"
        />
        <button
          type="button"
          className="icon-btn"
          aria-label={shown ? 'Hide password' : 'Show password'}
          onClick={() => setShown((v) => !v)}
        >
          {shown ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
        </button>
      </span>
    </label>
  );
}
