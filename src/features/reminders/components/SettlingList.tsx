import { Component, createRef, type ReactNode } from 'react';
import { placesIn, settle, type Places } from './settling';

interface SettlingListProps {
  /** What the list shows, in its order. It only moves when this changes, not with every letter typed. */
  order: string;
  className?: string;
  much?: 'few' | 'many';
  children: ReactNode;
}

/**
 * A list that closes up and opens softly when something comes, goes or moves. It is a class because
 * only a class is asked right before the page changes, and that is when the old places can be read.
 */
export class SettlingList extends Component<SettlingListProps> {
  box = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(before: SettlingListProps): Places | null {
    return before.order === this.props.order ? null : placesIn(this.box.current);
  }

  componentDidUpdate(_before: SettlingListProps, _state: unknown, places: Places | null) {
    settle(this.box.current, places);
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
