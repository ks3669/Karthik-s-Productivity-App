import { Component, createRef, type ReactNode } from 'react';
import { keepFocus, placesIn, settle, whereFocusIs, type Focus, type Places } from './settling';

interface SettlingListProps {
  /** What the list shows, in its order. It only moves when this changes, not with every letter typed. */
  order: string;
  className?: string;
  /** What it is for a screen reader, for example a `list`, and how it is called. */
  role?: string;
  'aria-label'?: string;
  much?: 'few' | 'many';
  /** What is carried now and where it would land. The list also moves whenever that is another one. */
  inHand?: object | null;
  children: ReactNode;
}

interface Snapshot {
  places: Places | null;
  focus: Focus | null;
}

/**
 * A list that closes up and opens softly when something comes, goes or moves. It is a class because
 * only a class is asked right before the page changes, and that is when the old places can be read.
 */
export class SettlingList extends Component<SettlingListProps> {
  box = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(before: SettlingListProps): Snapshot | null {
    if (before.order === this.props.order && before.inHand === this.props.inHand) return null;
    return { places: placesIn(this.box.current), focus: whereFocusIs(this.box.current) };
  }

  override componentDidUpdate(before: SettlingListProps, _state: unknown, snapshot: Snapshot | null) {
    if (!snapshot) return;
    settle(this.box.current, snapshot.places, { isCarrying: Boolean(before.inHand || this.props.inHand) });
    keepFocus(this.box.current, snapshot.focus);
  }

  override render() {
    const { className = '', role, 'aria-label': label, much, children } = this.props;
    return (
      <div ref={this.box} className={`rows ${className}`} role={role} aria-label={label} data-much={much}>
        {children}
      </div>
    );
  }
}
