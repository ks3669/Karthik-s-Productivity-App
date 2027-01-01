import { Component, type ReactNode } from 'react';

interface StillProps {
  /** When this changes, the page gets new words by itself and not because somebody pressed something. */
  when: unknown;
  children: ReactNode;
}

interface Place {
  page: Element;
  part: Element;
  top: number;
}

const topOf = (part: Element) => part.getBoundingClientRect().top;

/**
 * Keeps what somebody is looking at where it is, when the page gets new words by itself. Most parts keep their height
 * anyway (`useHeld`). This is for the rest, for example an open line further up. Not every browser does it by itself.
 */
export class Still extends Component<StillProps> {
  override getSnapshotBeforeUpdate(before: StillProps): Place | null {
    const page = document.querySelector('.ws-stage-body');
    // At the very top everything is seen from its beginning, and nothing above it can have moved it.
    if (before.when === this.props.when || !page?.scrollTop) return null;
    const edge = topOf(page);
    const part = [...page.querySelectorAll('.finance-sum, .finance-card, .finance-tools, .finance-day .row')]
      .find((one) => one.getBoundingClientRect().bottom > edge);
    return part ? { page, part, top: topOf(part) } : null;
  }

  override componentDidUpdate(_before: StillProps, _state: unknown, place: Place | null): void {
    if (!place?.part.isConnected) return;
    const moved = topOf(place.part) - place.top;
    if (moved) place.page.scrollTop += moved;
  }

  override render(): ReactNode {
    return this.props.children;
  }
}
