import { useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Stars } from '../../../core/ui/Ai';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { takeKeyboard } from '../../../core/ui/useFocusTrap';
import type { BatchCluster } from '../../../domain/reminders/batchMode';
import type { ReminderFilters } from '../hooks/useReminderFilters';
import { useNarrow } from '../../../core/ui/useNarrow';

/** So many groups stand in the line itself. All others wait behind "more". */
const IN_LINE = 2;

const REASONS: Record<BatchCluster['kind'], string> = {
  place: 'Grouped by place or action',
  category: 'Grouped by category',
  fuzzy: 'Grouped by shared word or similar spelling',
  semantic: 'Grouped by meaning, on this device'
};

/**
 * What goes well together, found on this device. Pressing a group shows only that one. Most groups
 * share a word or a category. Only the one the model found by meaning has the stars.
 */
export function Together({ filters }: { filters: ReminderFilters }) {
  const { batches, selectedBatchId } = filters;
  const isNarrow = useNarrow();
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ groups: IN_LINE });

  // Takes one group out of the line until all of it fits, and begins again when the width changes.
  useLayoutEffect(() => {
    const line = box.current;
    const before = line?.previousElementSibling as HTMLElement | null;
    if (!line || !before || isNarrow || room.groups === 0) return;
    if (line.offsetTop > before.offsetTop + before.offsetHeight) setRoom({ groups: room.groups - 1 });
  }, [room, isNarrow, batches, selectedBatchId]);
  useLayoutEffect(() => {
    const around = box.current?.parentElement;
    if (!around || typeof ResizeObserver === 'undefined') return;
    let width = around.clientWidth;
    const watch = new ResizeObserver(() => {
      if (around.clientWidth === width) return;
      width = around.clientWidth;
      setRoom({ groups: IN_LINE });
    });
    watch.observe(around);
    return () => watch.disconnect();
  }, []);

  // A place or something to do says more than a category, which the Sort button shows as well.
  const ordered = [...batches].sort((a, b) => Number(a.kind === 'category') - Number(b.kind === 'category'));
  // On a phone the line is pushed sideways, so there all of them have room.
  const inLine = ordered.filter(({ id }, index) => isNarrow || index < room.groups || id === selectedBatchId);
  const others = ordered.filter((batch) => !inLine.includes(batch));

  return (
    <div className="rem-together" role="region" aria-label="Batch mode suggestions" ref={box}>
      <span className="rem-together-name">Do together</span>
      {inLine.map(({ id, kind, count, label }) => {
        const isChosen = selectedBatchId === id;
        return (
          <button
            key={id}
            type="button"
            className={`chip${isChosen ? ' is-active' : ''}${kind === 'semantic' ? ' ai-near' : ''}`}
            aria-pressed={isChosen}
            title={REASONS[kind]}
            onClick={() => (isChosen ? filters.showFilter('all') : filters.showBatch(id))}
          >
            {kind === 'semantic' && <Stars />}
            {count} {label}
          </button>
        );
      })}
      {others.length > 0 && (
        <MoreMenu
          label={`${others.length} ${inLine.length > 0 ? 'more ' : ''}that go together`}
          className="chip"
          icon={inLine.length > 0 ? `${others.length} more` : others.length}
        >
          {(close) =>
            others.map(({ id, kind, count, label }) => (
              <button
                key={id}
                type="button"
                className="menu-item"
                title={REASONS[kind]}
                onClick={() => {
                  filters.showBatch(id);
                  close();
                }}
              >
                <span>
                  {kind === 'semantic' && <Stars />}
                  {label}
                </span>
                <span className="count ms-auto">{count}</span>
              </button>
            ))
          }
        </MoreMenu>
      )}
      <button
        type="button"
        className="icon-btn"
        title="Not now"
        aria-label="Dismiss batch suggestions"
        onClick={() => {
          // This line goes away and its button with it.
          if (box.current?.parentElement) takeKeyboard(box.current.parentElement);
          filters.dismissBatches();
        }}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
