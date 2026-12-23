import {
  Bell,
  Bold,
  ChevronsDownUp,
  Heading1,
  Heading2,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Mic,
  Square,
  Underline,
  Workflow,
  type LucideIcon
} from 'lucide-react';

export type Format = 'h1' | 'h2' | 'bold' | 'italic' | 'underline' | 'ul' | 'ol' | 'checklist';
export type DocCommand = Format | 'indent' | 'outdent' | 'collapseOutline' | 'remind' | 'dictate' | 'diagram';
export type ActiveFormatMap = Partial<Record<Format, boolean>>;

interface DocToolbarProps {
  activeFormats: ActiveFormatMap;
  outlineCollapsed: boolean;
  /** Only a list with steps inside steps can be folded. */
  canFold: boolean;
  canDiagram: boolean;
  isDictating: boolean;
  voiceSupported: boolean;
  onCommand: (cmd: DocCommand) => void;
}

const LETTERS: Array<[Format, LucideIcon, string]> = [
  ['h1', Heading1, 'Large heading'],
  ['h2', Heading2, 'Small heading'],
  ['bold', Bold, 'Bold'],
  ['italic', Italic, 'Italic'],
  ['underline', Underline, 'Underline']
];
const LISTS: Array<[Format, LucideIcon, string]> = [
  ['ul', List, 'Bullet list'],
  ['ol', ListOrdered, 'Numbered list'],
  ['checklist', ListChecks, 'Checklist']
];

export function DocToolbar({
  activeFormats,
  outlineCollapsed,
  canFold,
  canDiagram,
  isDictating,
  voiceSupported,
  onCommand
}: DocToolbarProps) {
  const inList = Boolean(activeFormats.ul || activeFormats.ol || activeFormats.checklist);
  const format = ([id, Icon, name]: [Format, LucideIcon, string]) => (
    <button
      key={id}
      type="button"
      className="icon-btn"
      aria-label={name}
      title={name}
      aria-pressed={Boolean(activeFormats[id])}
      onClick={() => onCommand(id)}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  );
  const dictate = isDictating ? 'Stop' : 'Dictate';

  return (
    // Pressing a button must not take the cursor out of the text.
    <div className="doc-toolbar" role="group" aria-label="Formatting" onMouseDown={(event) => event.preventDefault()}>
      {LETTERS.map(format)}
      <span className="doc-tool-gap" />
      {LISTS.map(format)}
      <button
        type="button"
        className="icon-btn"
        aria-label="Move out"
        title="Move out (Shift+Tab)"
        disabled={!inList}
        onClick={() => onCommand('outdent')}
      >
        <IndentDecrease size={17} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Move in"
        title="Move in (Tab)"
        disabled={!inList}
        onClick={() => onCommand('indent')}
      >
        <IndentIncrease size={17} aria-hidden="true" />
      </button>
      {(canFold || outlineCollapsed) && (
        <button
          type="button"
          className="icon-btn"
          aria-label="First level only"
          title={outlineCollapsed ? 'Show all levels' : 'Show first level only'}
          aria-pressed={outlineCollapsed}
          onClick={() => onCommand('collapseOutline')}
        >
          <ChevronsDownUp size={17} aria-hidden="true" />
        </button>
      )}

      <div className="doc-tool-more">
        <button
          type="button"
          className="btn btn-ghost"
          title="Make a reminder from the selected words or this line"
          aria-label="Remind"
          onClick={() => onCommand('remind')}
        >
          <Bell size={15} aria-hidden="true" />
          Remind
        </button>
        <button
          type="button"
          className={`btn btn-ghost${isDictating ? ' is-listening' : ''}`}
          title={voiceSupported ? 'Speak, and it is written on this device' : 'On-device dictation unavailable in this browser'}
          aria-label={dictate}
          aria-pressed={isDictating}
          onClick={() => onCommand('dictate')}
        >
          {isDictating ? <Square size={13} aria-hidden="true" /> : <Mic size={15} aria-hidden="true" />}
          {dictate}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          title="Draw the outline of this note, on this device"
          aria-label="Diagram"
          disabled={!canDiagram}
          onClick={() => onCommand('diagram')}
        >
          <Workflow size={15} aria-hidden="true" />
          Diagram
        </button>
      </div>
    </div>
  );
}
