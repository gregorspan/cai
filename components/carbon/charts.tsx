'use client';

import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell } from 'recharts';
import { AXIS_TEXT, GRID, MUTED, SERIES, SINGLE } from './palette';

const kg = (v: number) => `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} t`;
const tooltipStyle = { borderRadius: 8, border: '1px solid #e5e5e5', fontSize: 12 };

export type StageGroupDatum = { label: string; key: string; value: number };

/** One variant: kg CO₂e per stage group. D is muted: it is reported but never in the total. */
export function StageGroupChart({ data }: { data: StageGroupDatum[] }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Embodied carbon by life-cycle stage group">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={{ stroke: GRID }} interval={0} />
          <YAxis tickFormatter={kg} tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={false} width={56} />
          <ReferenceLine y={0} stroke="#bdbcb5" />
          <Tooltip formatter={(v) => [`${Math.round(Number(v)).toLocaleString('en-US')} kg CO₂e`, 'GWP']} contentStyle={tooltipStyle} cursor={{ fill: '#f4f4f2' }} />
          <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={56}>
            {data.map((d) => (
              <Cell key={d.key} fill={d.key === 'd' ? MUTED : SINGLE} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export type ComparisonDatum = { group: string } & Record<string, number | string>;

/** Variants side by side: grouped bars per stage group, one fixed hue per variant. */
export function ComparisonChart({ data, variants }: { data: ComparisonDatum[]; variants: string[] }) {
  const shown = variants.slice(0, SERIES.length);
  return (
    <div className="h-72 w-full" role="img" aria-label="Variant comparison by life-cycle stage group">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="group" tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={{ stroke: GRID }} interval={0} />
          <YAxis tickFormatter={kg} tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={false} width={56} />
          <ReferenceLine y={0} stroke="#bdbcb5" />
          <Tooltip formatter={(v, name) => [`${Math.round(Number(v)).toLocaleString('en-US')} kg CO₂e`, String(name)]} contentStyle={tooltipStyle} cursor={{ fill: '#f4f4f2' }} />
          <Legend wrapperStyle={{ fontSize: 12, color: AXIS_TEXT }} iconType="square" />
          {shown.map((v, i) => (
            <Bar key={v} dataKey={v} name={v} fill={SERIES[i]} radius={[4, 4, 0, 0]} maxBarSize={40} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
