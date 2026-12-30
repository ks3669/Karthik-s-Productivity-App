import { useId } from 'react';
import { CALLED_MAX } from './calledName';

interface CalledFieldProps {
  value: string;
  onChange: (value: string) => void;
}

/** Asked once, with a new account. Nobody has to answer: then Home greets with the username. */
export function CalledField({ value, onChange }: CalledFieldProps) {
  const about = useId();
  return (
    <label className="field-label">
      What should we call you?
      <input
        type="text"
        autoComplete="given-name"
        // A name is a word of its own, so nothing is corrected. The capital letter at its start is welcome.
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="words"
        maxLength={CALLED_MAX}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={about}
        className="field"
      />
      <span id={about} className="hint font-normal">
        Your first name or a nickname, if you like. Only you see it.
      </span>
    </label>
  );
}
