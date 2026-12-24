import { Component, createRef, type ReactNode } from 'react';
import type { InListHand } from '../carry/useCarryInList';
import { keepFocus, placesIn, settle, whereFocusIs, type Places } from './settling';

interface SettlingListProps {
  /** What the list shows, in its order. It only moves when this changes, not with every letter typed. */
  order: string;
  className?: string;
  much?: 'few' | 'many';
  /** While something is carried, the list also moves whenever that has another place. */
  inHand?: InListHand;
  children: ReactNode;
}

interface Snapshot {
  places: Places | null;
  focus: number;
}

/**
 * A list that closes up and opens softly when something comes, goes or moves. It is a class because
 * only a class is asked right before the page changes, and that is when the old places can be read.
 */
export class SettlingList extends Component<SettlingListProps> {
  box = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(before: SettlingListProps): Snapshot | null {
    if (before.order === this.props.order && before.inHand === this.props.inHand) return null;
    return { places: placesIn(this.box.current), focus: whereFocusIs(this.box.current) };
  }

  componentDidUpdate(before: SettlingListProps, _state: unknown, snapshot: Snapshot | null) {
    if (!snapshot) return;
    settle(this.box.current, snapshot.places, { isCarrying: Boolean(before.inHand || this.props.inHand) });
    keepFocus(this.box.current, snapshot.focus);
  }

  render() {
    const { className = '', much, children } = this.props;
    return (
      <div ref={this.box} className={`rows ${className}`} data-much={much}>
        {children}
      </div>
    );
  }
}
