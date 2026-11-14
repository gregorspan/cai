'use client'

import type { ReactNode } from 'react'
import { Leaf, Check as CheckIcon } from 'lucide-react'
import { Badge, Bar, Button, Check, Count, Meter, Row, Segmented, Spinner, Stage, States, Tabs, Window, type Act } from '../../kit'
import './optimize.css'

// CarbonArchitect AI, the Optimizer. Variant "C – timber" of Stavba M on its
// Reduce tab, target 20 %. Beats: the cursor presses Find swaps, the button
// searches, the three hotspot rows turn into swaps one after another (each
// row's share bar gives way to "→ alternative" and the saving), the cursor
// presses Apply 3 swaps, and the header becomes the new version: a v2 pill
// opens beside v1 and is selected, the A1–A3 total rolls 248 → 203 with a
// green −18 % beside it, kg/m² 134 → 110. Reset: the cursor picks v1, the
// original version, so the numbers go back up for a reason; the swaps fold
// back into the hotspot rows and the v2 pill closes as the loop restarts.
//
// Gold: table-edit (the cell changes in place, the total rolls a beat later),
// framed like hero-demo (corner bleed on the page's own white ground).

type Btn = 'find' | 'search' | 'apply' | 'saving' | 'saved'
type S = { btn: Btn; found: number; v2: boolean; ver: 1 | 2 }

const SWAPS = [
  { from: 'Beton C30/37', kg: '92.4 t', share: 0.37, to: 'Beton CEM III/B (slag)', short: 'CEM III/B (slag)', saved: '−27.4 t', cost: '+€3,100' },
  { from: 'Armaturno jeklo', kg: '38.5 t', share: 0.16, to: 'Recycled rebar (EAF)', short: 'Recycled rebar (EAF)', saved: '−11.8 t', cost: '+€1,250' },
  { from: 'Mineralna volna', kg: '14.2 t', share: 0.06, to: 'Lesena vlakna', short: 'Lesena vlakna', saved: '−5.6 t', cost: '+€640' },
]

const LABEL: Record<Btn, string> = {
  find: 'Find swaps',
  search: 'Searching Quarry…',
  apply: 'Apply 3 swaps',
  saving: 'Saving v2…',
  saved: 'Saved as v2',
}

const REST = { wide: { x: 560, y: 336 }, compact: { x: 290, y: 330 } }

const SHORT: Record<Btn, string> = { find: 'Find swaps', search: 'Searching…', apply: 'Apply 3', saving: 'Saving…', saved: 'Saved v2' }

const initial: S = { btn: 'find', found: 0, v2: false, ver: 1 }
const POSTER: S = { btn: 'saved', found: 3, v2: true, ver: 2 }

async function script(a: Act<S>) {
  await a.wait(700)
  a.mark('find')
  await a.move({ at: 'go', x: 0.8, y: 0.62 })
  await a.wait(200)
  await a.click()
  await a.set({ btn: 'search' })
  // Off the button while it works, onto the empty surface beside it
  await a.move({ at: 'go', x: 1.35, y: 1.6 }, { duration: 500 })
  await a.wait(900)
  a.mark('swaps')
  for (let i = 1; i <= 3; i++) {
    await a.set({ found: i })
    await a.wait(260)
  }
  await a.set({ btn: 'apply' })
  await a.wait(1300)
  a.mark('apply')
  await a.move({ at: 'go', x: 0.82, y: 0.62 })
  await a.wait(150)
  await a.click()
  await a.set({ btn: 'saving' })
  await a.wait(550)
  // The new version: its pill opens, it is selected, the total follows
  a.mark('v2')
  await a.set({ btn: 'saved', v2: true, ver: 2 })
  await a.move({ at: 'go', x: 1.35, y: 1.6 }, { duration: 600 })
  await a.wait(2600)
  // Back to the original version: its numbers return because it is v1
  a.mark('back')
  await a.move({ at: 'v1', x: 0.88, y: 0.9 })
  await a.wait(150)
  await a.click()
  await a.set({ ver: 1, btn: 'find' })
  await a.wait(120)
  for (let i = 2; i >= 0; i--) {
    await a.set({ found: i })
    await a.wait(70)
  }
  await a.wait(400)
  await a.set({ v2: false })
  await a.move(REST[a.layout], { duration: 600 })
  await a.wait(200)
}

export default function CaiOptimize() {
  return (
    <Stage<S>
      width={720}
      height={420}
      compact={{ below: 600, width: 358, height: 358 }}
      initial={initial}
      poster={POSTER}
      script={script}
      play="loop"
      cursor={{ at: REST }}
      tokens={{
        '--ss-accent': '#1baf7a',
        '--ss-accent-2': '#1baf7a',
        '--ss-accent-soft': 'rgba(27, 175, 122, 0.12)',
        '--ss-success': '#1baf7a',
        '--ss-font': "var(--font-manrope, 'Manrope'), ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
      }}
      className="cx"
    >
      {(s, _rect, layout) => {
        const compact = layout === 'compact'
        const v2 = s.ver === 2
        const crumb = (
          <div className="cx-crumb">
            <Leaf size={14} strokeWidth={2.25} className="cx-leaf" aria-hidden />
            <span className="cx-brand">CarbonArchitect AI</span>
            <span className="cx-slash">/</span>
            <span>Stavba M</span>
          </div>
        )
        const delta = (
          <span className="cx-delta" data-show={v2 || undefined}>
            <Badge tone="success">−18 %</Badge>
          </span>
        )
        const labels = compact ? SHORT : LABEL
        const glyph = (b: Btn) => (b === 'search' || b === 'saving' ? <Spinner size={14} /> : b === 'saved' ? <CheckIcon size={14} strokeWidth={2.5} /> : <Leaf size={14} strokeWidth={2.25} />)
        const go = (
          <Button variant="primary" className="cx-go" data-state={s.btn} data-target="go">
            <States
              className="cx-go__label"
              value={s.btn}
              states={Object.fromEntries((Object.keys(LABEL) as Btn[]).map((b) => [b, <span key={b} className="cx-go__in">{glyph(b)}{labels[b]}</span>])) as Record<Btn, ReactNode>}
            />
          </Button>
        )
        return (
          <Window url="carbonarchitect.ai/projects/stavba-m" className="cx-win">
            <div className="cx-body">
              {compact && crumb}
              <div className="cx-head">
                <div className="cx-left">
                  {!compact && crumb}
                  <div className="cx-name">
                    <span className="cx-title">C – timber</span>
                    <span className="cx-vers">
                      <Badge className="cx-ver" data-on={!v2 || undefined} data-target="v1" data-cursor="pointer">v1</Badge>
                      <span className="cx-ver-slot" data-open={s.v2 || undefined}>
                        <Badge className="cx-ver" data-on={v2 || undefined}>v2</Badge>
                      </span>
                    </span>
                  </div>
                </div>
                <div className="cx-stat">
                  <span className="cx-stat__line">
                    {!compact && delta}
                    <Count className="cx-stat__value" value={v2 ? 203 : 248} duration={900} />
                    <span className="cx-stat__unit">t CO₂e</span>
                  </span>
                  <span className="cx-stat__sub">
                    {compact ? delta : 'A1–A3 · '}
                    <Count value={v2 ? 110 : 134} duration={900} /> kg/m²
                  </span>
                </div>
              </div>

              {compact ? (
                <div className="cx-tabrow">
                  <Tabs className="cx-tabs" items={['Overview', 'Reduce', '3D']} value={1} />
                  {go}
                </div>
              ) : (
                <>
                  <Tabs className="cx-tabs" items={['Overview', 'Materials', 'Missing data', 'Reduce', '3D', 'Ask']} value={3} />
                  <div className="cx-controls">
                    <span className="cx-cut">Cut A1–A3 by</span>
                    <Segmented className="cx-seg" items={['10 %', '20 %', '30 %']} value={1} />
                    {go}
                  </div>
                </>
              )}

              <div className="cx-list">
                {SWAPS.map((w, i) => {
                  const on = s.found > i
                  return (
                    <Row
                      key={w.from}
                      className="cx-row"
                      pad={9}
                      lead={<Check on={on} size={16} />}
                      title={w.from}
                      meta={<States className="cx-meta" align="end" value={on ? 'saved' : 'kg'} states={{ kg: <span className="cx-kg">{w.kg}</span>, saved: <span className="cx-saved">{w.saved}</span> }} />}
                      subtitle={
                        <States
                          className="cx-sub"
                          align="start"
                          value={on ? 'swap' : 'share'}
                          states={{
                            share: (
                              <span className="cx-share">
                                <Meter value={w.share} tone="ink" className="cx-meter" />
                                <span className="cx-pct">{Math.round(w.share * 100)} % of total</span>
                              </span>
                            ),
                            swap: (
                              <span className="cx-swap">
                                <span className="cx-to">→ {compact ? w.short : w.to}</span>
                                {!compact && <span className="cx-cost">{w.cost}</span>}
                              </span>
                            ),
                          }}
                        />
                      }
                    />
                  )
                })}
                {[
                  [86, 34],
                  [70, 28],
                ].map(([t, m], i) => (
                  <Row key={i} className="cx-row cx-row--old" pad={9} lead={<Bar w={16} h={16} r={8} tone={1} />} title={<Bar w={t} h={6} tone={3} />} meta={<Bar w={m} h={6} tone={2} />} subtitle={<Bar w={140 - i * 30} h={5} tone={2} />} />
                ))}
              </div>
            </div>
          </Window>
        )
      }}
    </Stage>
  )
}
