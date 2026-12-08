import type { ReactElement } from 'react';

interface LabelProps {
  x?: number | string;
  y?: number | string;
  index?: number;
}

/**
 * A recharts `LabelList` `content` that writes one piece of text beside a
 * series' LAST point and nothing at any other. `text` is given the last index,
 * so the words can come from the row (a stack's total) rather than from the
 * series value, which for a stacked area is a [base, top] pair. Fill is a token,
 * not a literal. Build it with `useMemo`: a new function each render remounts
 * every `<text>`.
 */
export function lastPointLabel(count: number, text: (index: number) => string) {
  return function LastPointLabel({ x, y, index }: LabelProps): ReactElement | null {
    if (index === undefined || index !== count - 1) return null;
    return (
      <text x={Number(x)} y={Number(y) - 6} textAnchor="end" fontSize="0.75rem" style={{ fill: 'var(--text-primary)' }}>
        {text(index)}
      </text>
    );
  };
}

/**
 * Push labels apart so none sits within `minGap` px of its neighbour. Sorts by
 * position, spreads downward, and returns the nudged positions in the INPUT
 * order. Two labels already far enough apart do not move. Nothing goes below
 * `maxY` (the plot's bottom edge): a run that would is pulled back up.
 */
export function spreadLabelYs(ys: number[], minGap = 14, maxY = Infinity): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < order.length; k++) {
    const prev = order[k - 1]!;
    const cur = order[k]!;
    if (cur.y - prev.y < minGap) cur.y = prev.y + minGap;
  }
  // Spreading downward can run past the plot's bottom; pull the run back up.
  let limit = maxY;
  for (let k = order.length - 1; k >= 0; k--) {
    const o = order[k]!;
    if (o.y > limit) o.y = limit;
    limit = o.y - minGap;
  }
  const out = new Array<number>(ys.length);
  for (const o of order) out[o.i] = o.y;
  return out;
}

export interface EndLabelSeries {
  /** The chart-config key, so the label wears the line's own colour. */
  key: string;
  month: string;
  value: number;
}

interface AxisMap {
  [id: string]: { scale: ((v: unknown) => number) & { bandwidth?: () => number } };
}

interface CustomizedChartProps {
  xAxisMap?: AxisMap;
  yAxisMap?: AxisMap;
  offset?: { top?: number; height?: number };
}

/**
 * A recharts `Customized` component: each line's last value, to the right of
 * its last point, in that line's colour, nudged apart where lines end close
 * together. Needs a chart right margin wide enough for the text.
 */
export function endLabels(series: EndLabelSeries[], format: (value: number) => string) {
  return function EndLabels({ xAxisMap, yAxisMap, offset }: CustomizedChartProps): ReactElement | null {
    const xScale = xAxisMap ? Object.values(xAxisMap)[0]?.scale : undefined;
    const yScale = yAxisMap ? Object.values(yAxisMap)[0]?.scale : undefined;
    if (!xScale || !yScale || series.length === 0) return null;
    const bottom = (offset?.top ?? 0) + (offset?.height ?? Infinity) - 4;
    const ys = spreadLabelYs(series.map((s) => yScale(s.value)), 14, bottom);
    return (
      <g>
        {series.map((s, i) => {
          const x = xScale(s.month) + (xScale.bandwidth?.() ?? 0) / 2;
          return (
            <text
              key={s.key}
              x={x + 8}
              y={ys[i]! + 4}
              textAnchor="start"
              fontSize="0.75rem"
              style={{ fill: `var(--color-${s.key})` }}
            >
              {format(s.value)}
            </text>
          );
        })}
      </g>
    );
  };
}
