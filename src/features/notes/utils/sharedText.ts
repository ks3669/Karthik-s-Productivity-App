import { sanitizeRichHtml } from '../../../core/security/sanitizeHtml';

// A preview of exactly what will leave the private workspace. Never send raw HTML.
export function sharedText(html: string) {
  const root = document.createElement('div');
  root.innerHTML = sanitizeRichHtml(html);
  root.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
  root.querySelectorAll('input').forEach((node) => node.replaceWith(node.checked ? '☑ ' : '☐ '));
  root.querySelectorAll('p,h1,h2,h3,pre,li,div,blockquote').forEach((node) => {
    if (!node.textContent?.endsWith('\n')) node.append('\n');
  });
  return (root.textContent || '').replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
}
