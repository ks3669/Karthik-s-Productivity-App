import { sanitizeRichHtml } from '../../../core/security/sanitizeHtml';

// A preview of exactly what will leave the private workspace. Never send raw HTML.
export function sharedText(html: string) {
  const root = document.createElement('div');
  root.innerHTML = sanitizeRichHtml(html);
  root.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
  root.querySelectorAll('li[data-type="taskItem"]').forEach((node) => {
    node.prepend(node.getAttribute('data-checked') === 'true' ? '☑ ' : '☐ ');
  });
  // Finish child paragraphs first so list wrappers do not add duplicate newlines.
  const blocks = root.querySelectorAll('p,h1,h2,h3,pre,li,div,blockquote');
  for (let i = blocks.length - 1; i >= 0; i--) {
    const node = blocks[i];
    if (!node.textContent?.endsWith('\n')) node.append('\n');
  }
  return (root.textContent || '').replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
}
