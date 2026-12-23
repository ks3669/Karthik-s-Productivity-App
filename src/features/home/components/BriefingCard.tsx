import { RefreshCw, Sparkles } from 'lucide-react';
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

  const handlePointClick = (pt: BriefingPoint) => {
    setPendingHighlightTarget(pt.targetView, pt.targetId);
    onOpenService(pt.targetView);
  };

  return (
    <aside className="briefing-card" aria-label="Today and Tomorrow Summary">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          <Sparkles size={13} className="briefing-sparkles" aria-hidden="true" />
          <span className="briefing-heading">Today &amp; Tomorrow</span>
          <span className="briefing-source-pill">On device</span>
        </div>

        <button
          type="button"
          onClick={refresh}
          disabled={isRefreshing}
          title="Refresh summary"
          aria-label="Refresh daily briefing"
          className="briefing-refresh-btn"
        >
          <RefreshCw size={12} className={isRefreshing ? 'animate-spin' : ''} aria-hidden="true" />
        </button>
      </div>

      {/* Modern 2-Column Tabular Grid */}
      <div className="briefing-table" role="table" aria-label="Today and Tomorrow schedule grid">
        <div className="briefing-col briefing-col-left" role="rowgroup">
          <div className="briefing-col-header" role="columnheader">
            <span className="briefing-dot briefing-dot-today" aria-hidden="true" />
            <span>Today</span>
          </div>
          <ul className="briefing-points-list">
            {briefing.todayPoints.map((pt) => (
              <li key={pt.id} className="briefing-row-cell">
                <button
                  type="button"
                  onMouseEnter={() => prefetchService(pt.targetView)}
                  onClick={() => handlePointClick(pt)}
                  className="briefing-point-btn"
                >
                  <span className="briefing-bullet briefing-bullet-today" aria-hidden="true" />
                  <span className="briefing-point-label">{pt.label}</span>
                  {pt.due && (
                    <span className={pt.late ? 'briefing-point-due is-late' : 'briefing-point-due'}>
                      {pt.due}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="briefing-col briefing-col-right" role="rowgroup">
          <div className="briefing-col-header" role="columnheader">
            <span className="briefing-dot briefing-dot-tomorrow" aria-hidden="true" />
            <span>Tomorrow</span>
          </div>
          <ul className="briefing-points-list">
            {briefing.tomorrowPoints.map((pt) => (
              <li key={pt.id} className="briefing-row-cell">
                <button
                  type="button"
                  onMouseEnter={() => prefetchService(pt.targetView)}
                  onClick={() => handlePointClick(pt)}
                  className="briefing-point-btn"
                >
                  <span className="briefing-bullet briefing-bullet-tomorrow" aria-hidden="true" />
                  <span className="briefing-point-label">{pt.label}</span>
                  {pt.due && (
                    <span className={pt.late ? 'briefing-point-due is-late' : 'briefing-point-due'}>
                      {pt.due}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {briefing.nudge && (
        <p className="mt-2.5 pt-2 border-t border-white/10 text-[0.76rem] text-[#b9dce8] m-0">
          {briefing.nudge}
        </p>
      )}
    </aside>
  );
}
