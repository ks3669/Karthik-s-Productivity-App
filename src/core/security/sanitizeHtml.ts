import DOMPurify from 'dompurify';

const SAFE_RICH_HTML_CONFIG = {
  ALLOWED_TAGS: [
    'h1',
    'h2',
    'h3',
    'p',
    'br',
    'strong',
    'em',
    'u',
    'code',
    'pre',
    'ul',
    'ol',
    'li',
    'blockquote',
    'label',
    'span',
    'div'
  ],
  // TipTap reconstructs checkboxes from these two attributes.
  ALLOWED_ATTR: ['data-type', 'data-checked'],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false
};

/**
 * Escapes HTML special characters for safe interpolation into generated markup.
 */
export function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Strips scripts, inline event handlers (`onerror`, `onclick`), iframes, and
 * unsafe attributes before rendering or importing HTML into TipTap / previews.
 */
export function sanitizeRichHtml(rawHtml: string): string {
  if (!rawHtml || !rawHtml.trim()) return '';
  return DOMPurify.sanitize(rawHtml, SAFE_RICH_HTML_CONFIG);
}
