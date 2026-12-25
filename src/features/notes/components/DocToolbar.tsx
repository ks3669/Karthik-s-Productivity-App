import { useEditorState, type Editor } from '@tiptap/react';
import {
  Bell,
  Bold,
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
import { moveInList, readFormats, toggleFormat, type Format } from '../utils/noteEditor';

interface DocToolbarProps {
  editor: Editor | null;
  /** The tools keep their place while somebody reads, and only show while somebody writes. */
  isOn: boolean;
  canDiagram: boolean;
  isDictating: boolean;
  canDictate: boolean;
  onRemind: () => void;
  onDictate: () => void;
  onDiagram: () => void;
}

/** What it is, its sign, its name, and what can be typed instead. */
type Tool = [Format, LucideIcon, string, string?];

const LETTERS: Tool[] = [
  ['h1', Heading1, 'Large heading', '# and a space'],
  ['h2', Heading2, 'Small heading', '## and a space'],
  ['bold', Bold, 'Bold'],
  ['italic', Italic, 'Italic'],
  ['underline', Underline, 'Underline']
];
const LISTS: Tool[] = [
  ['ul', List, 'Bullet list', '- and a space'],
  ['ol', ListOrdered, 'Numbered list', '1. and a space'],
  ['checklist', ListChecks, 'Checklist', '[] and a space']
];

export function DocToolbar({
  editor,
  isOn,
  canDiagram,
  isDictating,
  canDictate,
  onRemind,
  onDictate,
  onDiagram
}: DocToolbarProps) {
  const formats = useEditorState({ editor, selector: ({ editor: now }) => now && readFormats(now) });
  const inList = Boolean(formats && (formats.ul || formats.ol || formats.checklist));

  const format = ([id, Icon, name, typed]: Tool) => (
    <button
      key={id}
      type="button"
      className="icon-btn"
      aria-label={name}
      title={typed ? `${name} (${typed})` : name}
      aria-pressed={Boolean(formats?.[id])}
      onClick={() => editor && toggleFormat(editor, id)}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  );
  const move = (deeper: boolean, Icon: LucideIcon, name: string, keys: string) => (
    <button
      type="button"
      className="icon-btn"
      aria-label={name}
      title={`${name} (${keys})`}
      disabled={!inList}
      onClick={() => editor && moveInList(editor, deeper)}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  );
  const dictate = isDictating ? 'Stop' : 'Dictate';
  const aboutVoice = isDictating
    ? 'Stop listening'
    : canDictate
      ? 'Speak, and it is written on this device'
      : 'On-device dictation unavailable in this browser';

  return (
    // Pressing a button must not take the cursor out of the text.
    <div
      className={`doc-toolbar${isOn ? ' is-on' : ''}`}
      role="group"
      aria-label="Formatting"
      onMouseDown={(event) => event.preventDefault()}
    >
      {LETTERS.map(format)}
      <span className="doc-tool-gap" />
      {LISTS.map(format)}
      {move(false, IndentDecrease, 'Move out', 'Shift+Tab')}
      {move(true, IndentIncrease, 'Move in', 'Tab')}
      <span className="doc-tool-gap" />
      <button
        type="button"
        className="btn btn-ghost"
        title="Make a reminder from the selected words or this line"
        aria-label="Remind"
        onClick={onRemind}
      >
        <Bell size={15} aria-hidden="true" />
        <span>Remind</span>
      </button>
      <button
        type="button"
        className={`btn btn-ghost doc-tool-voice${canDictate ? '' : ' is-unsupported'}`}
        title={aboutVoice}
        aria-label={dictate}
        aria-pressed={isDictating}
        onClick={onDictate}
      >
        {isDictating ? <Square size={13} aria-hidden="true" /> : <Mic size={15} aria-hidden="true" />}
        <span>{dictate}</span>
      </button>
      <button
        type="button"
        className="btn btn-ghost"
        title="Draw the outline of this note, on this device"
        aria-label="Diagram"
        disabled={!canDiagram}
        onClick={onDiagram}
      >
        <Workflow size={15} aria-hidden="true" />
        <span>Diagram</span>
      </button>
    </div>
  );
}
