export interface DiagramNode {
  id: string;
  label: string;
  children: DiagramNode[];
}

export interface NoteDiagramResult {
  root: DiagramNode;
  mermaid: string;
  nodeCount: number;
  truncated: boolean;
}

const MAX_NODES = 30;
const MAX_LABEL_LEN = 56;
function sanitizeLabel(raw: string, maxLen = MAX_LABEL_LEN): string {
  const clean = raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/["'`[\]{}|\\<>#;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function escapeMermaidText(raw: string): string {
  return raw.replace(/"/g, "'");
}

function extractBlocksFromHtml(html: string): Array<
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'step'; text: string; groupStart: boolean }
  | { kind: 'bullet'; text: string }
  | { kind: 'para'; text: string }
> {
  if (!html || !html.trim()) return [];
  const blocks: Array<
    | { kind: 'heading'; level: number; text: string }
    | { kind: 'step'; text: string; groupStart: boolean }
    | { kind: 'bullet'; text: string }
    | { kind: 'para'; text: string }
  > = [];

  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const walk = (el: Element) => {
        const tag = el.tagName.toLowerCase();
        if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
          const text = sanitizeLabel(el.textContent || '');
          if (text) blocks.push({ kind: 'heading', level: Number(tag[1]), text });
          return;
        }
        if (tag === 'ol') {
          let first = true;
          for (const child of Array.from(el.children)) {
            if (child.tagName.toLowerCase() !== 'li') continue;
            const clone = child.cloneNode(true) as Element;
            clone.querySelectorAll('ul, ol').forEach((nested) => nested.remove());
            const text = sanitizeLabel(clone.textContent || '');
            if (text) {
              blocks.push({ kind: 'step', text, groupStart: first });
              first = false;
            }
            for (const nested of Array.from(child.children)) {
              const nt = nested.tagName.toLowerCase();
              if (nt === 'ul' || nt === 'ol') walk(nested);
            }
          }
          return;
        }
        if (tag === 'ul') {
          for (const child of Array.from(el.children)) {
            if (child.tagName.toLowerCase() !== 'li') continue;
            const isTask = child.getAttribute('data-type') === 'taskItem';
            const done = child.getAttribute('data-checked') === 'true';
            const clone = child.cloneNode(true) as Element;
            clone.querySelectorAll('ul, ol').forEach((nested) => nested.remove());
            const text = sanitizeLabel(clone.textContent || '');
            if (text) {
              blocks.push({
                kind: 'bullet',
                text: isTask ? `${done ? '[x] ' : '[ ] '}${text}` : text
              });
            }
            for (const nested of Array.from(child.children)) {
              const nt = nested.tagName.toLowerCase();
              if (nt === 'ul' || nt === 'ol') walk(nested);
            }
          }
          return;
        }
        if (tag === 'p' || tag === 'blockquote') {
          const text = sanitizeLabel(el.textContent || '');
          if (text) blocks.push({ kind: 'para', text });
          return;
        }
        for (const child of Array.from(el.children)) {
          walk(child);
        }
      };
      for (const child of Array.from(doc.body.children)) {
        walk(child);
      }
      return blocks;
    } catch {
      // Fall through to plain-text fallback.
    }
  }

  const plain = html.replace(/<\/(?:p|div|li|h[1-6]|br)>/gi, '\n').replace(/<[^>]+>/g, ' ');
  for (const line of plain.split(/\n+/)) {
    const clean = sanitizeLabel(line);
    if (clean) blocks.push({ kind: 'para', text: clean });
  }
  return blocks;
}

/**
 * Pure local, zero-cost outline -> Mermaid flowchart builder.
 * Turns headings into branches, numbered lists into sequential step chains,
 * and bullets/checklists/paragraphs into structured child nodes.
 */
export function buildLocalMermaidFromNote(title: string, html: string): NoteDiagramResult | null {
  const blocks = extractBlocksFromHtml(html);
  const rootLabel = sanitizeLabel(title || 'Note Diagram', 48) || 'Note Diagram';
  if (blocks.length === 0) return null;

  const lines: string[] = ['flowchart TD'];
  const nodes = new Map<string, DiagramNode>();
  const connect = (parent: string, child: string) => {
    nodes.get(parent)!.children.push(nodes.get(child)!);
    lines.push(`  ${parent} --> ${child}`);
  };
  const addNode = (id: string, label: string, shape: 'round' | 'rect' = 'rect') => {
    nodes.set(id, { id, label, children: [] });
    const safe = escapeMermaidText(label);
    lines.push(shape === 'round' ? `  ${id}(["${safe}"])` : `  ${id}["${safe}"]`);
  };

  let counter = 0;
  let truncated = false;
  const nextId = () => `n${counter++}`;

  const rootId = nextId();
  addNode(rootId, rootLabel, 'round');

  let currentSectionId = rootId;
  let currentSubSectionId = rootId;
  let lastStepId: string | null = null;
  let hasHeadings = blocks.some((b) => b.kind === 'heading');
  let prevParaId = rootId;

  for (const block of blocks) {
    if (counter >= MAX_NODES) {
      truncated = true;
      break;
    }
    const id = nextId();
    if (block.kind === 'heading') {
      addNode(id, block.text, 'round');
      if (block.level <= 2) {
        connect(rootId, id);
        currentSectionId = id;
        currentSubSectionId = id;
      } else {
        connect(currentSectionId, id);
        currentSubSectionId = id;
      }
      lastStepId = null;
    } else if (block.kind === 'step') {
      addNode(id, block.text);
      if (block.groupStart || !lastStepId) {
        connect(currentSubSectionId, id);
      } else {
        connect(lastStepId, id);
      }
      lastStepId = id;
    } else if (block.kind === 'bullet') {
      addNode(id, block.text);
      connect(currentSubSectionId, id);
      lastStepId = null;
    } else {
      addNode(id, block.text);
      if (hasHeadings) {
        connect(currentSubSectionId, id);
      } else {
        connect(prevParaId, id);
        prevParaId = id;
      }
      lastStepId = null;
    }
  }

  return {
    root: nodes.get(rootId)!,
    mermaid: lines.join('\n'),
    nodeCount: counter,
    truncated
  };
}
