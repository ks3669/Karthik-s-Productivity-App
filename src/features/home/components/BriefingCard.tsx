import { RefreshCw } from 'lucide-react';
import type { BriefingPoint, DailyBriefing } from '../../../core/ai/buildBriefingContext';
import { setPendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import type { ServiceKey } from '../../../core/theme/ThemeContext';

export function BriefingCard({
  briefing,
  isRefreshing,
  refresh,
  prefetchService,
  onOpenService
}: {
  /** The summary Home loaded, or null while there is none to show. */
  briefing: DailyBriefing | null;
  isRefreshing: boolean;
  refresh: () => void;
  prefetchService: (service: ServiceKey) => void;
  onOpenService: (service: ServiceKey) => void;
}) {
  if (!briefing) return null;

  const open = (pt: BriefingPoint) => {
    setPendingHighlightTarget(pt.targetView, pt.targetId);
    onOpenService(pt.targetView);
  };

  const day = (name: string, side: 'left' | 'right', points: BriefingPoint[]) => (
    <div className={`briefing-col briefing-col-${side}`} role="rowgroup">
      <div className="briefing-col-header" role="columnheader">{name}</div>
      <ul className="briefing-points-list">
        {points.map((pt) => (
          <li key={pt.id}>
            <button
              type="button"
              onMouseEnter={() => prefetchService(pt.targetView)}
              onClick={() => open(pt)}
              className="briefing-point-btn"
            >
              <span className="briefing-point-label">{pt.label}</span>
              {pt.due && (
                <span className={pt.late ? 'briefing-point-due is-late' : 'briefing-point-due'}>
                  {pt.due}
                </span>
              )}
              {pt.targetView === 'notes' && <span className="briefing-point-due">Note</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <aside className="briefing-card" aria-label="Today and Tomorrow Summary">
      <div className="briefing-table" role="table" aria-label="Today and Tomorrow schedule grid">
        {day('Today', 'left', briefing.todayPoints)}
        {day('Tomorrow', 'right', briefing.tomorrowPoints)}
      </div>

      {briefing.nudge && <p>{briefing.nudge}</p>}

      <div className="briefing-tools">
        <span className="hint" title="This summary is put together here, on your device. Nothing is sent anywhere.">
          On device
        </span>
        <button
          type="button"
          onClick={refresh}
          disabled={isRefreshing}
          title="Refresh summary"
          aria-label="Refresh daily briefing"
          className="icon-btn"
        >
          <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
