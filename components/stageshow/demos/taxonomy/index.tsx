'use client'

import { ChevronDown, Leaf } from 'lucide-react'
import { Badge, Bar, Button, Collapse, Field, Roll, Stage, Text, Window, type Act } from '../../kit'
import './taxonomy.css'

// "EU Taxonomy pre-assessment" for activity 7.1. One criterion still says
// Missing data: primary energy demand at least 10% below the NZEB threshold.
// Beats: the pointer opens that criterion, the scenario's PED is typed into
// its field and saved; the panel folds away, the check rolls from Missing
// data to Passed with the values it used, and a beat later the scenario's
// alignment rolls from "Incomplete: data missing" to "Potentially aligned
// (preliminary)". Plays once and holds the result (as table-edit does): an
// entered value is never taken back in view.
//
// Layout after compare (itself after static-card): a quiet browser window
// pinned a gutter from the top and sides, running off the bottom; compact is
// the app's page as one panel with no browser chrome.
//
// Real strings: the page title and activity, the alignment status, the two
// group labels, the PED criterion with its detail and status, the typed value.
// The other criteria are filler with their (passed) statuses.

type S = { open: boolean; val: string; focus: boolean; saved: boolean }

const NZEB = 60
const LIMIT = 54
const PED = '51.8'

const initial: S = { open: false, val: '', focus: false, saved: false }
const poster: S = { open: false, val: '', focus: false, saved: true }

// Filler criteria: title and detail widths, varied row to row
const SC_REST = [
  [212, 150],
  [176, 124],
]
const DNSH = [
  [190, 140],
  [148, 112],
  [204, 132],
]

const REST = { wide: { x: 668, y: 368 }, compact: { x: 318, y: 376 } }

async function script(a: Act<S>) {
  await a.wait(1000)
  a.mark('open')
  await a.click({ at: 'ped', x: 0.42, y: 0.32 })
  a.put({ open: true, focus: true })
  await a.wait(500)
  await a.move({ at: 'field', x: 0.32, y: 0.55 }, { duration: 500 })
  a.mark('type')
  await a.type('val', PED, { interval: 90 })
  await a.wait(350)
  a.mark('save')
  await a.click({ at: 'save', x: 0.86, y: 0.78 })
  // Saved: the panel folds, the check takes the value, the alignment follows
  a.put({ focus: false, open: false, saved: true })
  await a.wait(500)
  a.move('rest', { duration: 900 })
  a.mark('aligned')
  await a.wait(3200)
}

export default function TaxonomyDemo() {
  return (
    <Stage<S>
      width={720}
      height={400}
      compact={{ below: 720, width: 358, height: 400 }}
      initial={initial}
      poster={poster}
      script={script}
      play="once"
      cursor={{ at: REST }}
      tokens={{
        '--ss-font': "var(--font-manrope, 'Manrope'), ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
        '--ss-accent': '#1baf7a',
        '--ss-success': '#1baf7a',
        '--ss-success-soft': 'rgba(27, 175, 122, 0.12)',
        '--ss-success-text': '#12805a',
      }}
      className="ct"
    >
      {(s, _rect, layout) => {
        const compact = layout === 'compact'
        const detail = s.saved
          ? compact
            ? `PED ${PED} vs limit ${LIMIT.toFixed(1)} kWh/m²·yr.`
            : `PED ${PED} kWh/m²·yr vs limit ${LIMIT.toFixed(1)} kWh/m²·yr (NZEB ${NZEB.toFixed(1)} − 10%).`
          : 'PED of this scenario not entered.'
        const brand = (
          <span className="ct-brand">
            <Leaf size={16} strokeWidth={2} className="ct-leaf" aria-hidden />
            <span>CarbonArchitect AI</span>
          </span>
        )
        const align = (
          <Badge tone={s.saved ? 'success' : 'warning'} dot className="ct-align">
            <Roll variant="fade" delay={s.saved ? 650 : 0}>
              {s.saved ? 'Potentially aligned (preliminary)' : 'Incomplete: data missing'}
            </Roll>
          </Badge>
        )
        const filler = (rows: number[][]) =>
          rows.map(([t, d], i) => (
            <div key={i} className="ct-row">
              <div className="ct-row__text">
                <Bar w={compact ? Math.round(t! * 0.8) : t} h={6} tone={3} />
                <Bar w={compact ? Math.round(d! * 0.8) : d} h={5} tone={2} />
              </div>
              <Badge tone="success" className="ct-status">
                Passed
              </Badge>
            </div>
          ))
        const page = (
          <div className="ct-page">
            <div className="ct-head">
              <div className="ct-titles">
                <Text className="ct-h">EU Taxonomy pre-assessment</Text>
                <Text className="ct-sub">Activity 7.1 Construction of new buildings</Text>
              </div>
              {align}
            </div>

            <div className="ct-table">
              <div className="ct-group">Substantial contribution: climate change mitigation</div>
              <div className="ct-row ct-row--focus" data-target="ped" data-cursor="pointer" data-open={s.open || undefined}>
                <div className="ct-row__text">
                  <div className="ct-title">
                    Primary energy demand at least 10% below the NZEB threshold
                    <ChevronDown size={14} strokeWidth={2.2} className="ct-chev" aria-hidden />
                  </div>
                  <div className="ct-detail">
                    <Roll variant="fade" delay={200}>
                      {detail}
                    </Roll>
                  </div>
                </div>
                <Badge tone={s.saved ? 'success' : 'warning'} className="ct-status">
                  <Roll variant="fade" delay={200}>
                    {s.saved ? 'Passed' : 'Missing data'}
                  </Roll>
                </Badge>
              </div>
              <Collapse open={s.open}>
                <div className="ct-entry">
                  <Field
                    className="ct-field"
                    value={s.val}
                    focused={s.focus}
                    placeholder="PED"
                    trailing={<span className="ct-unit">kWh/m²·yr</span>}
                    box={{ 'data-target': 'field' }}
                  />
                  <Button variant="primary" data-target="save">
                    Save
                  </Button>
                </div>
              </Collapse>
              {filler(SC_REST)}
              <div className="ct-group">Do no significant harm (DNSH)</div>
              {filler(DNSH)}
            </div>
          </div>
        )
        return (
          <>
            {compact ? (
              <div className="ct-panel">
                <header className="ct-top">
                  {brand}
                  <Bar w={22} h={22} r={11} tone={2} />
                </header>
                {page}
              </div>
            ) : (
              <Window url="carbonarchitect.ai/projects/stavba-m/sustainability" urlShape="pill" className="ct-win">
                <div className="ct-app">
                  <header className="ct-top">
                    {brand}
                    <span className="ct-nav">
                      <Bar w={44} h={5} tone={2} />
                      <Bar w={36} h={5} tone={2} />
                      <Bar w={22} h={22} r={11} tone={2} />
                    </span>
                  </header>
                  {page}
                </div>
              </Window>
            )}
            <span data-target="rest" style={{ position: 'absolute', left: REST[layout].x, top: REST[layout].y }} />
          </>
        )
      }}
    </Stage>
  )
}
