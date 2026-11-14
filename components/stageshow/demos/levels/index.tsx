'use client'

import { Badge, Bar, Field, Roll, Stage, Tabs, Text, Window, type Act } from '../../kit'
import './levels.css'

// CarbonArchitect AI, the Level(s) tab of a project's sustainability page.
// The indicator table already holds what the app works out itself: 1.2 Life
// cycle GWP from the LCA and 2.1 Bill of quantities from the BoQ and IFC,
// both "Calculated". 2.2 Construction & demolition waste is only partially
// assessed (the recovery rate is known, the waste generated is not). The
// cursor types the missing figure into the scenario's Level(s) data; the
// table recalculates on each keystroke, as the real page does: the 2.2 value
// grows to "42 kg/m², 71% recovered", its badge turns from Partially assessed
// to Reported (imported), and the summary counts above roll a beat later.
// Loop: two backspaces clear the field (the seen cause), 2.2 rolls back.
//
// Layout after cai-compare and cai-mcp: one browser window pinned at one
// gutter from the top and left, off the right and the bottom. The field card
// sits in its own column, so the cursor never covers the row it changes.
//
// Real strings: the tabs, the summary line, three indicators (1.2, 2.1, 2.2)
// with their values and statuses, the field and its unit. Other indicators
// keep their codes and are bars.

type S = { focus: boolean; cdw: string }

const initial: S = { focus: false, cdw: '' }
const poster: S = { focus: false, cdw: '42' }

const REST = { wide: { x: 628, y: 396 }, compact: { x: 318, y: 396 } }

async function script(a: Act<S>) {
  await a.wait(1300)
  a.mark('focus')
  await a.click({ at: 'cdw', x: 0.3, y: 0.55 })
  a.put({ focus: true })
  await a.wait(450)
  a.mark('type')
  await a.type('cdw', '42', { interval: 260 })
  await a.wait(150)
  // Off the field, toward the table it changed, and the result holds
  a.mark('result')
  await a.move({ at: 'cdw', x: 0.62, y: 2.6 }, { duration: 700 })
  await a.wait(2600)

  // The reset, with its cause: back in the field, two backspaces
  a.mark('clear')
  await a.move({ at: 'cdw', x: 0.3, y: 0.55 })
  a.put({ focus: true })
  await a.key('backspace')
  a.put({ cdw: '4' })
  await a.wait(220)
  await a.key('backspace')
  a.put({ cdw: '' })
  await a.wait(1100)
  await a.click(REST)
  a.put({ focus: false })
  await a.wait(500)
}

type Status = 'calculated' | 'reported' | 'partial'
const LABEL: Record<Status, string> = { calculated: 'Calculated', reported: 'Reported (imported)', partial: 'Partially assessed' }
const TONE = { calculated: 'success', reported: 'neutral', partial: 'warning' } as const

function Status({ status }: { status: Status }) {
  return (
    <Badge tone={TONE[status]} className="lv-badge" data-status={status}>
      <Roll variant="fade">{LABEL[status]}</Roll>
    </Badge>
  )
}

function Indicator({ code, title, unit, value, status }: { code: string; title: string; unit: string; value: React.ReactNode; status: Status }) {
  return (
    <div className="lv-row">
      <span className="lv-code">{code}</span>
      <div className="lv-what">
        <div className="lv-title">{title}</div>
        <div className="lv-unit">{unit}</div>
      </div>
      <div className="lv-val">
        <div className="lv-num">{value}</div>
        <Status status={status} />
      </div>
    </div>
  )
}

function Filler({ code, w, v }: { code: string; w: number; v: number }) {
  return (
    <div className="lv-row">
      <span className="lv-code">{code}</span>
      <div className="lv-what lv-bars">
        <Bar w={w} h={6} tone={3} />
        <Bar w={Math.round(w * 0.45)} h={5} tone={2} />
      </div>
      <div className="lv-val lv-bars">
        <Bar w={v} h={6} tone={3} />
        <Bar w={64} h={14} r={7} tone={1} />
      </div>
    </div>
  )
}

export default function LevelsDemo() {
  return (
    <Stage<S>
      width={720}
      height={420}
      compact={{ below: 600, width: 358, height: 420 }}
      initial={initial}
      poster={poster}
      script={script}
      cursor={{ at: REST }}
      keys="bottom-right"
      tokens={{
        '--ss-font': "var(--font-manrope, 'Manrope'), ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
        '--ss-accent': '#1baf7a',
        '--ss-success': '#1baf7a',
        '--ss-success-soft': 'rgba(27, 175, 122, 0.1)',
        '--ss-success-text': '#12805a',
      }}
      className="lv"
    >
      {(s, _rect, layout) => {
        const wide = layout === 'wide'
        const done = s.cdw !== ''
        const reported = done ? 6 : 5
        const partial = done ? 1 : 2
        const tabs = (
          <Tabs
            className="lv-tabs"
            items={wide ? ['Overview', 'EU Taxonomy', 'Level(s)', 'New European Bauhaus', <Bar key="b1" w={44} h={5} tone={2} />, <Bar key="b2" w={58} h={5} tone={2} />] : ['Overview', 'EU Taxonomy', 'Level(s)', <Bar key="b1" w={40} h={5} tone={2} />]}
            value={2}
          />
        )
        const summary = (
          <div className="lv-sum">
            <b>C – timber:</b> 3 calculated · <Roll delay={350}>{String(reported)}</Roll> {wide ? 'reported (imported)' : 'reported'} · <Roll delay={420}>{String(partial)}</Roll>{' '}
            {wide ? 'partially assessed' : 'partial'} · 6 unavailable
          </div>
        )
        const table = (
          <div className="lv-table">
            {wide && (
              <>
                <div className="lv-macro">1. Greenhouse gas and air pollutant emissions along a building’s life cycle</div>
                <Filler code="1.1" w={150} v={88} />
                <Indicator code="1.2" title="Life cycle Global Warming Potential" unit="kg CO₂e/m²·yr" value="3.25 kg CO₂e/m²·yr" status="calculated" />
              </>
            )}
            <div className="lv-macro">2. Resource efficient and circular material life cycles</div>
            <Indicator code="2.1" title="Bill of quantities, materials and lifespans" unit="t" value="38 materials, 1,240.5 t" status="calculated" />
            <Indicator
              code="2.2"
              title="Construction & demolition waste and materials"
              unit="kg/m²"
              value={<Roll>{done ? `${s.cdw} kg/m², 71% recovered` : '71% recovered'}</Roll>}
              status={done ? 'reported' : 'partial'}
            />
            <Filler code="2.3" w={170} v={70} />
            {!wide && <Filler code="2.4" w={140} v={96} />}
          </div>
        )
        const form = (
          <div className="lv-card">
            <Text className="lv-card__title">Scenario data: C – timber</Text>
            {wide && (
              <div className="lv-ghost">
                <Bar w={150} h={6} tone={3} />
                <div className="lv-ghost__box" />
              </div>
            )}
            <div className="lv-fieldwrap">
              <Field
                className="lv-field"
                label="Construction and demolition waste generated"
                value={s.cdw}
                focused={s.focus}
                trailing={<span className="lv-suffix">kg/m²</span>}
                box={{ 'data-target': 'cdw' }}
              />
              <span className="lv-hint">Level(s) 2.2.</span>
            </div>
            {wide && (
              <div className="lv-ghost">
                <Bar w={120} h={6} tone={3} />
                <div className="lv-ghost__box" />
              </div>
            )}
          </div>
        )
        if (!wide)
          return (
            <div className="lv-panel">
              <div className="lv-page">
                {tabs}
                {summary}
                {form}
                {table}
              </div>
            </div>
          )
        return (
          <Window url="carbonarchitect.ai/projects/stavba-m/sustainability" urlShape="pill" className="lv-win">
            <div className="lv-page">
              {tabs}
              {summary}
              <div className="lv-cols">
                {table}
                {form}
              </div>
            </div>
          </Window>
        )
      }}
    </Stage>
  )
}
