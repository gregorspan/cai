'use client';

import { CartesianGrid, Legend, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS_TEXT, GRID, SERIES } from './palette';

const tonnes = (v: number) => `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} t`;
const tooltipStyle = { borderRadius: 8, border: '1px solid #e5e5e5', fontSize: 12 };

export type CumulativeSeries = { key: string; name: string };
export type CumulativeDatum = { year: number } & Record<string, number>;
export type CumulativeMarker = { year: number; seriesKey: string; y: number; label: string };

/**
 * Whole-life carbon (#16): cumulative kg CO₂e per year, one line per variant (fixed hue per
 * variant). Break-even years are dashed vertical lines; replacement and end-of-life events are
 * open dots on the variant's line; the inspected year is a solid grey line.
 */
export function CumulativeChart({
  data,
  series,
  crossings,
  events,
  selectedYear,
}: {
  data: CumulativeDatum[];
  series: CumulativeSeries[];
  crossings: number[];
  events: CumulativeMarker[];
  selectedYear?: number | null;
}) {
  const shown = series.slice(0, SERIES.length);
  const colour = (key: string) => SERIES[Math.max(0, shown.findIndex((s) => s.key === key))];
  return (
    <div className="h-80 w-full" role="img" aria-label="Cumulative carbon over the building's life, one line per variant">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 20, right: 16, left: 8, bottom: 12 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis
            dataKey="year"
            type="number"
            domain={['dataMin', 'dataMax']}
            allowDecimals={false}
            tick={{ fontSize: 11, fill: AXIS_TEXT }}
            tickLine={false}
            axisLine={{ stroke: GRID }}
            label={{ value: 'Building age (years)', position: 'insideBottom', offset: -8, fontSize: 11, fill: AXIS_TEXT }}
          />
          <YAxis tickFormatter={tonnes} tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={false} width={64} />
          <Tooltip
            labelFormatter={(y) => `Year ${y}`}
            formatter={(v, name) => [`${tonnes(Number(v))} CO₂e`, String(name)]}
            contentStyle={tooltipStyle}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: AXIS_TEXT }} iconType="plainline" verticalAlign="top" />
          {selectedYear != null && <ReferenceLine x={selectedYear} stroke="#bdbcb5" />}
          {crossings.map((y) => (
            <ReferenceLine key={`x${y}`} x={y} stroke={AXIS_TEXT} strokeDasharray="4 3" label={{ value: `break-even ${y}`, position: 'top', fontSize: 10, fill: AXIS_TEXT }} />
          ))}
          {shown.map((s) => (
            <Line key={s.key} dataKey={s.key} name={s.name} stroke={colour(s.key)} strokeWidth={2} dot={false} type="linear" isAnimationActive={false} />
          ))}
          {events
            .filter((e) => shown.some((s) => s.key === e.seriesKey))
            .map((e) => (
              <ReferenceDot key={`${e.seriesKey}-${e.year}-${e.label}`} x={e.year} y={e.y} r={4} fill="#fff" stroke={colour(e.seriesKey)} strokeWidth={2} />
            ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
