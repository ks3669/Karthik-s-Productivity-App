import { useId, useState, type ReactNode } from 'react';
import { Unfold } from '../../core/ui/Unfold';

/** How something went. It stands where the explanation was, so nothing on the page moves. */
export interface Answer {
  words: string;
  failed?: boolean;
}

interface SettingRowProps {
  name: ReactNode;
  /** What it is good for, in a sentence. */
  hint?: ReactNode;
  /** For a row that can say how it went: null as long as there is nothing to say. */
  answer?: Answer | null;
  /** The control on the right. */
  children?: ReactNode;
  /** The control needs much room, so on a phone it has a line of its own. */
  wide?: boolean;
  /** The control has the name of the row itself, so it is not read out twice. */
  saysName?: boolean;
  /** Always there, below the words. */
  below?: ReactNode;
  /** What opens below, in place, as long as `open`. */
  more?: ReactNode;
  open?: boolean;
  /** Stands apart at the end of the page, with a name as big as the one of a group. */
  apart?: boolean;
}

/** One setting: what it is on the left, the control on the right. */
export function SettingRow(row: SettingRowProps) {
  const { name, hint, answer, children, wide, saysName, below, more, open = false, apart } = row;
  const id = useId();
  const Name = apart ? 'h2' : 'h3';
  // "Clear" and "Reload" say little alone. The name of the row is read out before them.
  const isGroup = children && !saysName;
  return (
    <div className="settings-row" role={isGroup ? 'group' : undefined} aria-labelledby={isGroup ? id : undefined}>
      <div className={`settings-line hover-row${wide ? ' is-wide' : ''}`}>
        <Name id={id} className="settings-name">
          {name}
        </Name>
        {answer !== undefined ? (
          // Always there, so a screen reader notices when the words change.
          <p role="status" className={`hint${answer?.failed ? ' is-wrong' : ''}`}>
            {answer?.words ?? hint}
          </p>
        ) : (
          hint && <p className="hint">{hint}</p>
        )}
        {children && <div className="settings-control">{children}</div>}
      </div>
      {below}
      {more && <Unfold open={open}>{more}</Unfold>}
    </div>
  );
}

interface SettingSwitchProps {
  name: string;
  hint?: ReactNode;
  on: boolean;
  onChange: (on: boolean) => void;
  /** More to choose, as long as it is on. */
  more?: ReactNode;
}

export function SettingSwitch({ name, hint, on, onChange, more }: SettingSwitchProps) {
  const id = useId();
  return (
    <SettingRow name={name} hint={hint && <span id={id}>{hint}</span>} saysName more={more} open={on}>
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={on}
        aria-label={name}
        aria-describedby={hint ? id : undefined}
        onClick={() => onChange(!on)}
      />
    </SettingRow>
  );
}

interface SettingQuestionProps extends Pick<SettingRowProps, 'name' | 'hint' | 'answer' | 'apart'> {
  /** The button in the row. It opens the question and takes it back, so a double press does nothing at all. */
  press: string;
  question: string;
  yes: string;
  no: string;
  /** What the answer says while it works. */
  working: string;
  /** Something is lost for good. */
  danger?: boolean;
  run: () => Promise<void>;
}

/** A deed that is asked about first. The question opens below the row, and only its answer does something. */
export function SettingQuestion({ press, question, yes, no, working, danger, run, ...row }: SettingQuestionProps) {
  const [isAsking, setIsAsking] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const answer = async () => {
    if (isWorking) return;
    setIsWorking(true);
    try {
      await run();
    } finally {
      setIsWorking(false);
      setIsAsking(false);
    }
  };
  return (
    <SettingRow
      {...row}
      open={isAsking}
      more={
        <div
          className="settings-ask"
          role="group"
          aria-label={question}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !isWorking) setIsAsking(false);
          }}
        >
          <span>{question}</span>
          {/* Not switched off while it works: the keyboard would lose its place. */}
          <button type="button" className={`btn${danger ? ' btn-danger' : ''}`} onClick={() => void answer()}>
            {isWorking ? working : yes}
          </button>
          <button type="button" className="btn btn-ghost" disabled={isWorking} onClick={() => setIsAsking(false)}>
            {no}
          </button>
        </div>
      }
    >
      <button
        type="button"
        className="btn"
        aria-expanded={isAsking}
        disabled={isWorking}
        onClick={() => setIsAsking((asking) => !asking)}
      >
        {press}
      </button>
    </SettingRow>
  );
}

/** A group of rows that belong together. */
export function SettingGroup({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="settings-group">
      <div className="grp">
        <h2>{name}</h2>
      </div>
      {children}
    </section>
  );
}
