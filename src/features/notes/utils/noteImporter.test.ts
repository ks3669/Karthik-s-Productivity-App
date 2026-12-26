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

  it('keeps malformed headings as text and closes lists between kinds', () => {
    const html = markdownToTipTapHtml('### Read\n1. First\n- Second\n☐ Third\n✔ Fourth\n#### Too deep\n#No gap');
    expect(html).toContain('<h3>Read</h3><ol><li><p>First</p></li></ol><ul><li><p>Second</p></li></ul>');
    expect(html).toContain('data-checked="false"><p>Third</p>');
    expect(html).toContain('data-checked="true"><p>Fourth</p>');
    expect(html).toContain('</ul><p>#### Too deep</p><p>#No gap</p>');
  });

  it.each([
    ['5 * 3 * 2 = 30', '5 * 3 * 2 = 30'],
    ['5*3*2 = 30', '5*3*2 = 30'],
    ['2 ** 3 ** 4 and 2**3**4', '2 ** 3 ** 4 and 2**3**4'],
    ['Delete *.txt and *.doc', 'Delete *.txt and *.doc'],
    ['*slanted*, **bold** and (*so*)', '<em>slanted</em>, <strong>bold</strong> and (<em>so</em>)'],
    ['3 * 4 m, *really*', '3 * 4 m, <em>really</em>'],
    ['これは**重要**です', 'これは<strong>重要</strong>です']
  ])('reads the stars in "%s"', (text, html) => {
    expect(markdownToTipTapHtml(text)).toBe(`<p>${html}</p>`);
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
