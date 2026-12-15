import { RefreshCw, Sparkles } from 'lucide-react';
import type { BriefingPoint } from '../../../core/ai/buildBriefingContext';
import { useDailyBriefing } from '../../../core/ai/useDailyBriefing';
import { setPendingHighlightTarget, setPendingNoteId } from '../../../core/bridge/playgroundBridge';
import type { ServiceKey } from '../../../core/theme/ThemeContext';
import { prefetchService } from '../../../core/ui/prefetch';

const SOURCE_LABELS = {
  local: 'AI Summary',
  ollama: 'AI · Ollama',
  gemini: 'AI · Gemini',
  openai: 'AI · OpenAI'
} as const;

export function BriefingCard({
  onOpenService
}: {
  onOpenService: (service: ServiceKey) => void;
}) {
  const { briefing, isRefreshing, refresh } = useDailyBriefing();

  if (!briefing) return null;

  const handlePointClick = (pt: BriefingPoint) => {
    if (pt.targetView === 'notes' && pt.targetId) {
      setPendingNoteId(pt.targetId);
    }
    setPendingHighlightTarget(pt.targetView, pt.targetId);
    onOpenService(pt.targetView);
  };

  return (
    <aside className="briefing-card" aria-label="Today and Tomorrow Summary">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          <Sparkles size={13} className="text-[#e89294]" aria-hidden="true" />
          <span className="text-[0.74rem] font-bold uppercase tracking-[0.06em] text-[#e6f3f8]">
            Today &amp; Tomorrow
          </span>
          <span className="briefing-source-pill">{SOURCE_LABELS[briefing.source]}</span>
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
