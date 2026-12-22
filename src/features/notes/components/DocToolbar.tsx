import { Bell, ChevronsUpDown, GitBranch, Mic, Sparkles, Square } from 'lucide-react';

export type DocCommand =
  | 'h1'
  | 'h2'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'ul'
  | 'ol'
  | 'indent'
  | 'outdent'
  | 'checklist'
  | 'collapseOutline'
  | 'remind'
  | 'dictate'
  | 'tidy'
  | 'diagram';

export type ActiveFormatMap = Partial<
  Record<'h1' | 'h2' | 'bold' | 'italic' | 'underline' | 'ul' | 'ol' | 'checklist', boolean>
>;

interface DocToolbarProps {
  wordCount: number;
  activeFormats?: ActiveFormatMap;
  outlineCollapsed?: boolean;
  isDictating?: boolean;
  voiceSupported?: boolean;
  isTidying?: boolean;
  canTidy?: boolean;
  onCommand: (cmd: DocCommand) => void;
}

export function DocToolbar({
  wordCount,
  activeFormats,
  outlineCollapsed = false,
  isDictating = false,
  voiceSupported = true,
  isTidying = false,
  canTidy = false,
  onCommand
}: DocToolbarProps) {
  const handleMouseDown = (cmd: DocCommand) => (e: React.MouseEvent) => {
    e.preventDefault();
    onCommand(cmd);
  };

  const btnClass = (key?: keyof ActiveFormatMap, extra = '') =>
    `doc-tool-btn${key && activeFormats?.[key] ? ' is-active' : ''}${extra ? ` ${extra}` : ''}`;

  return (
    <div className="doc-toolbar" role="toolbar" aria-label="Document formatting">
      <div className="flex items-center gap-1 flex-wrap">
        <button
          type="button"
          className={btnClass('h1')}
          title="Heading 1"
          aria-pressed={Boolean(activeFormats?.h1)}
          onMouseDown={handleMouseDown('h1')}
        >
          H1
        </button>
        <button
          type="button"
          className={btnClass('h2')}
          title="Heading 2"
          aria-pressed={Boolean(activeFormats?.h2)}
          onMouseDown={handleMouseDown('h2')}
        >
          H2
        </button>
        <button
          type="button"
          className={btnClass('bold')}
          title="Bold"
          aria-pressed={Boolean(activeFormats?.bold)}
          onMouseDown={handleMouseDown('bold')}
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className={btnClass('italic')}
          title="Italic"
          aria-pressed={Boolean(activeFormats?.italic)}
          onMouseDown={handleMouseDown('italic')}
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className={btnClass('underline')}
          title="Underline"
          aria-pressed={Boolean(activeFormats?.underline)}
          onMouseDown={handleMouseDown('underline')}
        >
          <u>U</u>
        </button>

        <span className="doc-tool-sep" aria-hidden="true" />

        <button
          type="button"
          className={btnClass('ul')}
          title="Bullet list"
          aria-pressed={Boolean(activeFormats?.ul)}
          onMouseDown={handleMouseDown('ul')}
        >
          &bull; List
        </button>
        <button
          type="button"
          className={btnClass('ol')}
          title="Numbered list (1. / 1.1.)"
          aria-pressed={Boolean(activeFormats?.ol)}
          onMouseDown={handleMouseDown('ol')}
        >
          1. List
        </button>
        <button
          type="button"
          className="doc-tool-btn"
          title="Indent (Tab)"
          onMouseDown={handleMouseDown('indent')}
        >
          &rarr; Sub
        </button>
        <button
          type="button"
          className="doc-tool-btn"
          title="Outdent (Shift+Tab)"
          onMouseDown={handleMouseDown('outdent')}
        >
          &larr; Out
        </button>

        <span className="doc-tool-sep" aria-hidden="true" />

        <button
          type="button"
          className={btnClass('checklist')}
          title="Checklist"
          aria-pressed={Boolean(activeFormats?.checklist)}
          onMouseDown={handleMouseDown('checklist')}
        >
          &#9745; Check
        </button>
        <button
          type="button"
          className={`doc-tool-btn inline-flex items-center gap-1${outlineCollapsed ? ' is-active' : ''}`}
          title={outlineCollapsed ? 'Expand sub-items' : 'Collapse sub-items'}
          aria-pressed={outlineCollapsed}
          onMouseDown={handleMouseDown('collapseOutline')}
        >
          <ChevronsUpDown size={12} aria-hidden="true" />
          <span>{outlineCollapsed ? 'Unfold' : 'Fold'}</span>
        </button>
        <button
          type="button"
          className="doc-tool-btn inline-flex items-center gap-1"
          title="Turn selected text (or your current line) into a Reminder"
          onMouseDown={handleMouseDown('remind')}
        >
          <Bell size={12} aria-hidden="true" />
          <span>Remind</span>
        </button>

        <span className="doc-tool-sep" aria-hidden="true" />

        <button
          type="button"
          className={`doc-tool-btn inline-flex items-center gap-1${isDictating ? ' is-listening' : ''}${!voiceSupported ? ' opacity-55' : ''}`}
          aria-pressed={isDictating}
          title={
            !voiceSupported
              ? 'Voice dictation requires Chrome, Edge, or Safari'
              : isDictating
                ? 'Stop voice dictation'
                : 'Dictate note by voice (0 AI credits)'
          }
          onMouseDown={handleMouseDown('dictate')}
        >
          {isDictating ? <Square size={11} aria-hidden="true" /> : <Mic size={12} aria-hidden="true" />}
          <span>{isDictating ? 'Stop' : 'Dictate'}</span>
        </button>

        <button
          type="button"
          className={`doc-tool-btn inline-flex items-center gap-1${isTidying ? ' is-active' : ''}`}
          disabled={!canTidy || isTidying}
          title="Preview formatting for this note or up to 6,000 selected characters"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onCommand('tidy')}
        >
          <Sparkles size={12} aria-hidden="true" />
          <span>{isTidying ? 'Tidying...' : 'Tidy'}</span>
        </button>

        <button
          type="button"
          className="doc-tool-btn inline-flex items-center gap-1"
          disabled={!canTidy}
          title="Generate an editable draw.io or Mermaid diagram from this note"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onCommand('diagram')}
        >
          <GitBranch size={12} aria-hidden="true" />
          <span>Diagram</span>
        </button>
      </div>

      <span className="doc-meta">
        {wordCount} {wordCount === 1 ? 'word' : 'words'}
      </span>
    </div>
  );
}
