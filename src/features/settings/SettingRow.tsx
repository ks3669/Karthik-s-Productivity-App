import type { ReactNode } from 'react';

interface SettingRowProps {
  id?: string;
  name: ReactNode;
  hint?: ReactNode;
  /** The control on the right. */
  children?: ReactNode;
  /** A line of its own under both. */
  below?: ReactNode;
}

/** One setting: what it is on the left, the control on the right. */
export function SettingRow({ id, name, hint, children, below }: SettingRowProps) {
  return (
    <div className="settings-row">
      <div className="settings-words">
        <h3 id={id} className="settings-name">
          {name}
        </h3>
        {hint && <p className="hint">{hint}</p>}
      </div>
      {children && <div className="settings-control">{children}</div>}
      {below && <div className="settings-below">{below}</div>}
    </div>
  );
}

interface SettingSwitchProps {
  id: string;
  name: string;
  hint?: ReactNode;
  on: boolean;
  onChange: (on: boolean) => void;
}

export function SettingSwitch({ id, name, hint, on, onChange }: SettingSwitchProps) {
  return (
    <SettingRow id={id} name={name} hint={hint}>
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={on}
        aria-labelledby={id}
        onClick={() => onChange(!on)}
      />
    </SettingRow>
  );
}
