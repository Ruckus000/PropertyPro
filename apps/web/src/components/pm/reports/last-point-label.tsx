import type { ReactElement } from 'react';

interface LabelProps {
  x?: number | string;
  y?: number | string;
  value?: number | string;
  index?: number;
}

/**
 * A recharts `LabelList` `content` that writes a value only beside a series'
 * last point, so a time series says where it ended up without a label on every
 * month. Fill is a token, not a literal.
 */
export function lastPointLabel(count: number, format: (value: number) => string) {
  return function LastPointLabel({ x, y, value, index }: LabelProps): ReactElement | null {
    if (index !== count - 1 || value === undefined || value === null) return null;
    const n = Number(value);
    if (Number.isNaN(n)) return null;
    return (
      <text x={Number(x)} y={Number(y) - 6} textAnchor="end" fontSize={12} style={{ fill: 'var(--text-primary)' }}>
        {format(n)}
      </text>
    );
  };
}
