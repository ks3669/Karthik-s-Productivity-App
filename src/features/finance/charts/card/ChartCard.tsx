import { useState, type Ref } from 'react';
import { DaySquares } from '../DaySquares';
import { InAndOut } from '../InAndOut';
import { MoneyFlow } from '../MoneyFlow';
import { OverTime } from '../OverTime';
import { WhereItWent } from '../WhereItWent';
import { Choose } from './Choose';
import { HeadPlace } from './InHead';
import { useRemembered } from './remembered';
import type { ChartProps } from './types';
import './card.css';

const CHARTS = [
  { value: 'where', name: 'Where it went', Chart: WhereItWent },
  { value: 'in-out', name: 'In and out', Chart: InAndOut },
  { value: 'over-time', name: 'Over time', Chart: OverTime },
  { value: 'flow', name: 'Money flow', Chart: MoneyFlow },
  { value: 'days', name: 'Day by day', Chart: DaySquares }
] as const;
type Name = (typeof CHARTS)[number]['value'];
const NAMES = CHARTS.map(({ value }) => value);

/** One card with five charts. Its heading says which one it is and is also the way to the others. */
export function ChartCard({ ref, ...props }: ChartProps & { ref: Ref<HTMLElement> }) {
  const [name, setName] = useRemembered<Name>('workspace.finance.chart', NAMES, 'where');
  const [place, setPlace] = useState<HTMLElement | null>(null);
  const { Chart } = CHARTS.find(({ value }) => value === name) ?? CHARTS[0];
  return (
    <section ref={ref} tabIndex={-1} className="finance-card" aria-labelledby="finance-chart">
      <div className="finance-card-head">
        <h2 id="finance-chart">
          <Choose label="Chart" value={name} options={CHARTS} onChange={setName} />
        </h2>
        <div ref={setPlace} className="finance-card-beside" />
      </div>
      <HeadPlace.Provider value={place}>
        <div key={name} className="fade-in">
          <Chart {...props} />
        </div>
      </HeadPlace.Provider>
    </section>
  );
}
