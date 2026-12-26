// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildLocalMermaidFromNote,
} from './noteDiagram';
import { DiagramDialog } from '../components/DiagramDialog';

describe('noteDiagram local builder', () => {
  it('converts headings, ordered steps, and checklist items into valid Mermaid flowchart', () => {
    const html = [
      '<h2>Launch Checklist</h2>',
      '<ol><li>Build app</li><li>Run tests</li></ol>',
      '<ul data-type="taskList">',
      '<li data-type="taskItem" data-checked="true"><p>Setup auth</p></li>',
      '<li data-type="taskItem" data-checked="false"><p>Approve deploy</p></li>',
      '</ul>'
    ].join('');

    const res = buildLocalMermaidFromNote('My Release', html);
    expect(res).not.toBeNull();
    expect(res!.mermaid).toMatch(/^flowchart TD/);
    expect(res!.mermaid).toContain('["My Release"]');
    expect(res!.mermaid).toContain('(["Launch Checklist"])');
    expect(res!.mermaid).toContain('n2 --> n3'); // ordered step chain
    expect(res!.mermaid).toContain('[x] Setup auth');
    expect(res!.mermaid).toContain('[ ] Approve deploy');
    expect(res!.root.children[0].label).toBe('Launch Checklist');
  });

  it('reads nested lists once and excludes their words from the parent label', () => {
    const html = '<ol><li>Start<ul><li data-type="taskItem" data-checked="true">Ready</li></ul></li>'
      + '<li><ol><li>Step A</li><li>Step B</li></ol></li></ol>';
    const result = buildLocalMermaidFromNote('Trip', html);
    expect(result?.root.children.map((node) => node.label)).toEqual(['Start', '[x] Ready', 'Step A']);
    expect(result?.root.children.at(-1)?.children.map((node) => node.label)).toEqual(['Step B']);
    expect(result?.nodeCount).toBe(5);
  });

  it('returns null when a note has no content blocks', () => {
    expect(buildLocalMermaidFromNote('Empty', '')).toBeNull();
  });
});

describe('DiagramDialog UI', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('shows a local preview without a third-party link or network request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const onClose = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <DiagramDialog title="Sprint" html="<ul><li>Design</li><li>Code</li></ul>" onClose={onClose} />
      );
    });

    expect(container.textContent).toContain('Design');
    expect(container.textContent).toContain('Download .mmd');
    expect(container.querySelector('a[href^="http"]')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });
});
