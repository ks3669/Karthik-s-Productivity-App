export interface NoteDiagramResult {
  mermaid: string;
  nodeCount: number;
  truncated: boolean;
}

const MAX_NODES = 30;
const MAX_LABEL_LEN = 56;
const MAX_MERMAID_CHARS = 4000;
const MAX_SAFE_URL_LEN = 3800;

const ALLOWED_HEADER_RE =
  /^(?:flowchart\s+(?:TD|TB|BT|RL|LR)|graph\s+(?:TD|TB|BT|RL|LR)|mindmap|sequenceDiagram|stateDiagram(?:-v2)?|timeline|erDiagram|classDiagram)\b/i;

const UNSAFE_LINE_RE = /(?:^\s*click\s|^\s*%%\{|\bhref\s|javascript:|<\s*script\b)/i;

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
  const addNode = (id: string, label: string, shape: 'round' | 'rect' = 'rect') => {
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
        lines.push(`  ${rootId} --> ${id}`);
        currentSectionId = id;
        currentSubSectionId = id;
      } else {
        lines.push(`  ${currentSectionId} --> ${id}`);
        currentSubSectionId = id;
      }
      lastStepId = null;
    } else if (block.kind === 'step') {
      addNode(id, block.text);
      if (block.groupStart || !lastStepId) {
        lines.push(`  ${currentSubSectionId} --> ${id}`);
      } else {
        lines.push(`  ${lastStepId} --> ${id}`);
      }
      lastStepId = id;
    } else if (block.kind === 'bullet') {
      addNode(id, block.text);
      lines.push(`  ${currentSubSectionId} --> ${id}`);
      lastStepId = null;
    } else {
      addNode(id, block.text);
      if (hasHeadings) {
        lines.push(`  ${currentSubSectionId} --> ${id}`);
      } else {
        lines.push(`  ${prevParaId} --> ${id}`);
        prevParaId = id;
      }
      lastStepId = null;
    }
  }

  return {
    mermaid: lines.join('\n'),
    nodeCount: counter,
    truncated
  };
}

/**
 * Extracts plain text from note HTML for optional signed-in AI diagram generation.
 */
export function extractNotePlainText(html: string, maxChars = 6000): string {
  return html
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
    .slice(0, maxChars);
}

/**
 * Strips code fences, verifies a safe Mermaid header, and removes interactive/script
 * directives so rendered/exported diagrams remain strictly static and safe.
 */
export function sanitizeMermaidCode(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  const fenced = cleaned.match(/^```(?:mermaid)?\s*([\s\S]*?)```$/i);
  if (fenced) cleaned = fenced[1].trim();
  cleaned = cleaned.replace(/\r\n/g, '\n').trim();
  if (!cleaned || cleaned.length > MAX_MERMAID_CHARS) return null;

  const lines = cleaned.split('\n').filter((line) => !UNSAFE_LINE_RE.test(line));
  while (lines.length > 0 && !lines[0].trim()) lines.shift();
  if (lines.length < 2 || !ALLOWED_HEADER_RE.test(lines[0].trim())) {
    return null;
  }
  return lines.join('\n').trim();
}

/**
 * Official draw.io hash link (`#create={"type":"mermaid","data":...}`).
 * Everything after `#` stays in the browser until the user edits or exports.
 */
export function buildDrawIoMermaidUrl(mermaidCode: string): string {
  const payload = JSON.stringify({ type: 'mermaid', data: mermaidCode });
  return `https://app.diagrams.net/#create=${encodeURIComponent(payload)}`;
}

/**
 * Mermaid Live Editor hash link (`#base64:...`) using pure browser UTF-8 encoding.
 */
export function buildMermaidLiveUrl(mermaidCode: string): string {
  const stateJson = JSON.stringify({
    code: mermaidCode,
    mermaid: { theme: 'default' }
  });
  const bytes = new TextEncoder().encode(stateJson);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `https://mermaid.live/edit#base64:${encodeURIComponent(btoa(binary))}`;
}

export function isDiagramUrlSafeLength(url: string): boolean {
  return url.length <= MAX_SAFE_URL_LEN;
}
