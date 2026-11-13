'use client';

import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell, ErrorBar } from 'recharts';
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

export type ModuleDatum = { stage: string; value: number; nonBiogenic: number; biogenic: number; isD: boolean };

/**
 * kg CO₂e per module A1-A3 … C4, plus D (muted: reported, never in the total). With biogenic
 * carbon included, the biogenic part is its own bar next to the rest, so the A1–A3 uptake
 * (negative) and its C3/C4 release are shown separately instead of hiding inside the net value.
 */
export function ModuleChart({ data, showBiogenic }: { data: ModuleDatum[]; showBiogenic: boolean }) {
  return (
    <div className="h-72 w-full" role="img" aria-label="Embodied carbon by life-cycle module">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barGap={1} barCategoryGap="18%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="stage" tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={{ stroke: GRID }} interval={0} />
          <YAxis tickFormatter={kg} tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={false} width={56} />
          <ReferenceLine y={0} stroke="#bdbcb5" />
          <Tooltip formatter={(v, name) => [`${Math.round(Number(v)).toLocaleString('en-US')} kg CO₂e`, String(name)]} contentStyle={tooltipStyle} cursor={{ fill: '#f4f4f2' }} />
          {showBiogenic && <Legend wrapperStyle={{ fontSize: 12, color: AXIS_TEXT }} iconType="square" />}
          {showBiogenic && (
            <Bar dataKey="nonBiogenic" name="Fossil + land use (GWP-total where no split)" fill={SERIES[0]} maxBarSize={28}>
              {data.map((d) => <Cell key={d.stage} fill={d.isD ? MUTED : SERIES[0]} />)}
            </Bar>
          )}
          {showBiogenic && (
            <Bar dataKey="biogenic" name="Biogenic (uptake below 0, release above 0)" fill={SERIES[2]} maxBarSize={28}>
              {data.map((d) => <Cell key={d.stage} fill={d.isD ? MUTED : SERIES[2]} />)}
            </Bar>
          )}
          {!showBiogenic && (
            <Bar dataKey="value" name="GWP" maxBarSize={40}>
              {data.map((d) => <Cell key={d.stage} fill={d.isD ? MUTED : SINGLE} />)}
            </Bar>
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export type ComparisonDatum = { group: string } & Record<string, number | string | [number, number]>;

/** Key of the error-bar field for a variant: [below, above] offsets from the bar value (P5–P95). */
export const rangeKey = (variant: string) => `${variant}__p5p95`;

/**
 * Variants side by side: grouped bars per stage group, one fixed hue per variant.
 * With `withRanges`, each bar carries a P5–P95 error bar from the Monte Carlo run (#8).
 */
export function ComparisonChart({ data, variants, withRanges = false }: { data: ComparisonDatum[]; variants: string[]; withRanges?: boolean }) {
  const shown = variants.slice(0, SERIES.length);
  return (
    <div className="h-72 w-full" role="img" aria-label={`Variant comparison by life-cycle stage group${withRanges ? ', with P5–P95 uncertainty ranges' : ''}`}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="group" tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={{ stroke: GRID }} interval={0} />
          <YAxis tickFormatter={kg} tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={false} width={56} />
          <ReferenceLine y={0} stroke="#bdbcb5" />
          <Tooltip
            formatter={(v, name, item) => {
              const value = `${Math.round(Number(v)).toLocaleString('en-US')} kg CO₂e`;
              const r = (item?.payload as Record<string, unknown> | undefined)?.[rangeKey(String(name))];
              if (!withRanges || !Array.isArray(r)) return [value, String(name)];
              const lo = Math.round(Number(v) - r[0]).toLocaleString('en-US');
              const hi = Math.round(Number(v) + r[1]).toLocaleString('en-US');
              return [`${value} (P5–P95 ${lo} to ${hi})`, String(name)];
            }}
            contentStyle={tooltipStyle}
            cursor={{ fill: '#f4f4f2' }}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: AXIS_TEXT }} iconType="square" />
          {shown.map((v, i) => (
            <Bar key={v} dataKey={v} name={v} fill={SERIES[i]} radius={[4, 4, 0, 0]} maxBarSize={40}>
              {withRanges && <ErrorBar dataKey={rangeKey(v)} width={4} strokeWidth={1.25} stroke="#3d3c38" direction="y" />}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export type StoreySeries = { key: string; label: string };
export type StoreyDatum = { storey: string } & Record<string, number | string>;

/** kg CO₂e per storey, stacked by life-cycle stage group (fixed hue per group; D is never stacked in). */
export function StoreyChart({ data, series }: { data: StoreyDatum[]; series: StoreySeries[] }) {
  const shown = series.slice(0, SERIES.length);
  return (
    <div className="h-72 w-full" role="img" aria-label="Embodied carbon per storey, stacked by life-cycle stage group">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} stackOffset="sign" barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="storey" tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={{ stroke: GRID }} interval={0} />
          <YAxis tickFormatter={kg} tick={{ fontSize: 11, fill: AXIS_TEXT }} tickLine={false} axisLine={false} width={56} />
          <ReferenceLine y={0} stroke="#bdbcb5" />
          <Tooltip formatter={(v, name) => [`${Math.round(Number(v)).toLocaleString('en-US')} kg CO₂e`, String(name)]} contentStyle={tooltipStyle} cursor={{ fill: '#f4f4f2' }} />
          {shown.length > 1 && <Legend wrapperStyle={{ fontSize: 12, color: AXIS_TEXT }} iconType="square" />}
          {shown.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} stackId="storey" fill={SERIES[i]} maxBarSize={64} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
