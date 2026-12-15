export function stripHtmlToPreview(html: string): string {
  if (!html) return 'Blank note';
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  doc.body.querySelectorAll('p, div, li, ol, ul, h1, h2, h3, br').forEach((el) => {
    el.before(' ');
    el.after(' ');
  });
  const txt = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  return txt || 'Blank note';
}

export function getClosestElement(node: Node | null, selector: string): HTMLElement | null {
  if (!node) return null;
  const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement);
  return el && typeof el.closest === 'function' ? el.closest<HTMLElement>(selector) : null;
}

interface CaretPoint {
  node: Node;
  offset: number;
}

function saveSelectionPoint(): CaretPoint | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  return { node: range.startContainer, offset: range.startOffset };
}

function restoreSelectionPoint(point: CaretPoint | null): void {
  if (!point) return;
  const sel = window.getSelection();
  if (!sel) return;
  try {
    const range = document.createRange();
    range.setStart(point.node, point.offset);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    // Ignore invalid selection restoration.
  }
}

export function indentListItem(li: HTMLElement): boolean {
  const parentList = li.parentElement;
  if (!parentList || (parentList.tagName !== 'OL' && parentList.tagName !== 'UL')) {
    return false;
  }
  const prevLi = li.previousElementSibling as HTMLElement | null;
  if (!prevLi || prevLi.tagName !== 'LI') {
    return false;
  }

  const pt = saveSelectionPoint();
  let subList = Array.from(prevLi.children).find(
    (child) => child.tagName === 'OL' || child.tagName === 'UL'
  ) as HTMLElement | undefined;

  if (!subList) {
    subList = document.createElement(parentList.tagName.toLowerCase());
    prevLi.appendChild(subList);
  }

  subList.appendChild(li);
  restoreSelectionPoint(pt);
  return true;
}

export function outdentListItem(li: HTMLElement): boolean {
  const list = li.parentElement;
  if (!list || (list.tagName !== 'OL' && list.tagName !== 'UL')) {
    return false;
  }

  const pt = saveSelectionPoint();
  const parentLi = list.parentElement;

  if (parentLi && parentLi.tagName === 'LI' && parentLi.parentElement) {
    const outerList = parentLi.parentElement;
    const followingSiblings: Element[] = [];
    let next = li.nextElementSibling;
    while (next) {
      followingSiblings.push(next);
      next = next.nextElementSibling;
    }

    outerList.insertBefore(li, parentLi.nextSibling);

    if (followingSiblings.length > 0) {
      let nested = Array.from(li.children).find(
        (child) => child.tagName === 'OL' || child.tagName === 'UL'
      ) as HTMLElement | undefined;
      if (!nested) {
        nested = document.createElement(list.tagName.toLowerCase());
        li.appendChild(nested);
      }
      followingSiblings.forEach((sib) => nested!.appendChild(sib));
    }

    if (list.children.length === 0) {
      list.remove();
    }
    restoreSelectionPoint(pt);
    return true;
  }

  // Top-level list item -> unwrap into a paragraph
  const p = document.createElement('p');
  while (li.firstChild) {
    p.appendChild(li.firstChild);
  }
  if (!p.textContent && !p.querySelector('br')) {
    p.appendChild(document.createElement('br'));
  }

  const afterItems: Element[] = [];
  let sib = li.nextElementSibling;
  while (sib) {
    afterItems.push(sib);
    sib = sib.nextElementSibling;
  }

  li.remove();
  const parentContainer = list.parentElement;
  if (!parentContainer) return false;

  parentContainer.insertBefore(p, list.nextSibling);
  if (afterItems.length > 0) {
    const restList = document.createElement(list.tagName.toLowerCase());
    afterItems.forEach((item) => restList.appendChild(item));
    parentContainer.insertBefore(restList, p.nextSibling);
  }

  if (list.children.length === 0) {
    list.remove();
  }

  restoreSelectionPoint(pt);
  return true;
}

export function createChecklistRow(initialText = ''): {
  row: HTMLDivElement;
  textSpan: HTMLSpanElement;
} {
  const row = document.createElement('div');
  row.className = 'note-check-row';

  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.contentEditable = 'false';

  const textSpan = document.createElement('span');
  textSpan.className = 'note-check-text';
  if (initialText) {
    textSpan.textContent = initialText;
  } else {
    textSpan.appendChild(document.createElement('br'));
  }

  row.appendChild(cb);
  row.appendChild(textSpan);
  return { row, textSpan };
}
