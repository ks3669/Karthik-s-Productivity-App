// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { normalizeLegacyNoteHtml } from '../../features/notes/utils/tiptapConfig';
import { sanitizeRichHtml } from './sanitizeHtml';

describe('Security hardening: DOMPurify HTML sanitization', () => {
  it('strips XSS vectors while keeping legitimate TipTap headings and task checklists', () => {
    const hostile =
      '<h1>Meeting</h1>' +
      '<script>alert(1)</script>' +
      '<img src="x" onerror="fetch(\'https://evil.example\')" />' +
      '<iframe src="https://evil.example"></iframe>' +
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p><strong>Pay bill</strong></p></li></ul>';

    const clean = sanitizeRichHtml(hostile);
    expect(clean).not.toMatch(/<script|<iframe|onerror=|evil\.example/i);
    expect(clean).toContain('<h1>Meeting</h1>');
    expect(clean).toContain('data-type="taskList"');
    expect(clean).toContain('data-type="taskItem"');
    expect(clean).toContain('data-checked="true"');
    expect(clean).toContain('<strong>Pay bill</strong>');
  });

  it('keeps checklist state without importing controls or page styling', () => {
    const clean = sanitizeRichHtml(
      '<li data-type="taskItem" data-checked="true" class="overlay" data-extra="x" aria-hidden="true">' +
      '<input type="text"><p>Review</p></li>'
    );
    expect(clean).toBe('<li data-type="taskItem" data-checked="true"><p>Review</p></li>');
    const legacy = normalizeLegacyNoteHtml(
      '<div class="note-check-row"><input type="checkbox" checked>' +
      '<span class="note-check-text">Plan</span></div>'
    );
    expect(legacy).toContain('data-checked="true"');
    expect(legacy).toContain('<p>Plan</p>');
  });
});
