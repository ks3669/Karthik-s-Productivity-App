import { useId } from 'react';
import type { KnownKind } from '../../domain/finance/read';
import type { AccountKind } from '../../domain/finance/types';
import { KIND_NAMES } from './accountNames';

const KINDS: readonly KnownKind[] = ['checking', 'savings', 'card'];

interface KindFieldProps {
  kind: AccountKind;
  onKind: (kind: KnownKind) => void;
  /** Says that the kind is only a guess. */
  hint?: string;
}

/** Whether an account is one of a bank or a credit card. What counts as earned and as spent depends on it. */
export function KindField({ kind, onKind, hint }: KindFieldProps) {
  const id = useId();
  return (
    <div>
      <label className="field-label">
        Kind of account
        <select className="field" value={kind} aria-describedby={hint && id} onChange={(event) => onKind(event.target.value as KnownKind)}>
          {KINDS.map((one) => <option key={one} value={one}>{KIND_NAMES[one]}</option>)}
        </select>
      </label>
      {hint && <p id={id} className="hint finance-hint">{hint}</p>}
    </div>
  );
}
