// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractTextFromImportedFile,
  markdownToTipTapHtml,
} from './noteImporter';

describe('On-device note import', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('converts markdown headings, checklists, lists, and escapes unsafe HTML', () => {
    const html = markdownToTipTapHtml(
      [
        '# CS 401 Syllabus',
        '## Schedule',
        '- [ ] Read Chapter 1',
        '- [x] Setup **Repo**',
        '1. Midterm exam',
        '- Bullet <script>alert(1)</script>'
      ].join('\n')
    );

    expect(html).toContain('<h1>CS 401 Syllabus</h1>');
    expect(html).toContain('<h2>Schedule</h2>');
    expect(html).toContain('<ul data-type="taskList">');
    expect(html).toContain('data-checked="false"');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('<strong>Repo</strong>');
    expect(html).toContain('<ol><li><p>Midterm exam</p></li></ol>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('rejects oversized PDFs before extracting partial content and releases the worker', async () => {
    const destroy = vi.fn();
    const getPage = vi.fn();
    vi.doMock('pdfjs-dist', () => ({
      GlobalWorkerOptions: {},
      getDocument: () => ({ promise: Promise.resolve({ numPages: 41, getPage }), destroy })
    }));
    try {
      const file = new File(['sample'], 'long.pdf');
      Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(6) });
      await expect(extractTextFromImportedFile(file)).rejects.toThrow('40 pages');
      expect(getPage).not.toHaveBeenCalled();
      expect(destroy).toHaveBeenCalledOnce();
    } finally {
      vi.doUnmock('pdfjs-dist');
    }
  });
});
