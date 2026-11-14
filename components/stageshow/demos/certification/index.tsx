'use client'

import { Check as Tick, ChevronDown, CircleAlert, CircleCheck, Leaf } from 'lucide-react'
import { Bar, Button, Menu, Popover, Stage, States, Text, Window, type Act } from '../../kit'
import './certification.css'

// CarbonArchitect AI, "Certification readiness" for Stavba M under LEED v5
// BD+C: New Construction. The readiness card shows the internally
// substantiated points (52 of 110) on a 0–110 meter with the level
// thresholds, the potential points as a paler best case, and the forecast.
// Beats: the desired level is Silver, which the project already reaches
// (green flag on 50, a tick in the forecast); the cursor opens Desired level
// and picks Gold; the flag slides to 60 and turns amber, the gap between 52
// and 60 is marked on the meter, and the forecast says "8 more substantiated
// points are needed for the Gold point range (60+)". It holds, then the
// cursor picks Silver again (the seen cause of the reset).
//
// Copied from cai-compare (quiet browser window pinned a gutter in, off the
// bottom; the one card the story is about) with share's menu under its
// trigger.
//
// Real strings: the scheme, Desired level and the four levels, the 52 of 110,
// the thresholds and the forecast sentence. The actions card under it is
// filler that runs off the bottom.

type Level = 'silver' | 'gold'
type S = { level: Level; menu: boolean }

const TOTAL = 110
const SUBST = 52
const BEST = 66
const LEVELS = [
  { key: 'certified', name: 'Certified', min: 40, range: '40–49' },
  { key: 'silver', name: 'Silver', min: 50, range: '50–59' },
  { key: 'gold', name: 'Gold', min: 60, range: '60–79' },
  { key: 'platinum', name: 'Platinum', min: 80, range: '80+' },
] as const
const MIN: Record<Level, number> = { silver: 50, gold: 60 }

const pct = (v: number) => `${(v / TOTAL) * 100}%`

const REST = { wide: { x: 560, y: 330 }, compact: { x: 300, y: 372 } }

async function script(a: Act<S>) {
  await a.wait(1300)
  a.mark('open')
  await a.move({ at: 'level', x: 0.6, y: 0.6 })
  await a.click()
  await a.set({ menu: true })
  await a.wait(350)
  await a.move({ at: 'lvl-gold', x: 0.4, y: 0.55 })
  await a.wait(150)
  await a.click()
  a.mark('gold')
  // The tick moves first, then the menu goes
  await a.set({ level: 'gold' })
  await a.wait(160)
  await a.set({ menu: false })
  // Off the menu, down onto the empty card surface beside the forecast
  await a.move(a.layout === 'compact' ? { x: 300, y: 330 } : { x: 600, y: 300 }, { duration: 900 })
  a.mark('hold')
  await a.wait(2800)
  a.mark('back')
  await a.move({ at: 'level', x: 0.6, y: 0.6 })
  await a.click()
  await a.set({ menu: true })
  await a.wait(300)
  await a.move({ at: 'lvl-silver', x: 0.4, y: 0.55 })
  await a.wait(120)
  await a.click()
  await a.set({ level: 'silver' })
  await a.wait(160)
  await a.set({ menu: false })
  await a.move(REST[a.layout], { duration: 800 })
  await a.wait(900)
}

export default function CertificationDemo() {
  return (
    <Stage<S>
      width={720}
      height={380}
      compact={{ below: 600, width: 358, height: 400 }}
      initial={{ level: 'silver', menu: false }}
      poster={{ level: 'gold', menu: false }}
      script={script}
      cursor={{ at: REST }}
      tokens={{
        '--ss-font': "var(--font-manrope, 'Manrope'), ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
        '--ss-accent': '#1baf7a',
        '--ss-success': '#1baf7a',
        '--ss-success-soft': 'rgba(27, 175, 122, 0.1)',
        '--ss-success-text': '#12805a',
      }}
      className="cert"
    >
      {(s, rect, layout) => {
        const compact = layout === 'compact'
        const reached = SUBST >= MIN[s.level]
        const gap = MIN[s.level] - SUBST
        const brand = (
          <span className="cert-brand">
            <Leaf size={16} strokeWidth={2.2} className="cert-leaf" aria-hidden />
            <span>CarbonArchitect AI</span>
          </span>
        )

        const head = (
          <div className="cert-head">
            <div className="cert-titles">
              <div className="cert-h">{compact ? 'LEED v5 BD+C' : 'LEED v5 BD+C: New Construction'}</div>
              <Bar w={compact ? 96 : 150} h={5} tone={2} />
            </div>
            <div className="cert-level">
              <span className="cert-level__label">Desired level</span>
              <Button
                size="small"
                data-target="level"
                data-open={s.menu || undefined}
                className="cert-trigger"
                trailingIcon={<ChevronDown size={12} strokeWidth={2.4} />}
              >
                <States align="start" value={s.level} states={{ silver: 'Silver', gold: 'Gold' }} />
              </Button>
            </div>
          </div>
        )

        const card = (
          <section className="cert-card">
            <div className="cert-stat">
              <span className="cert-big">{SUBST}</span>
              <span className="cert-of">of {TOTAL} points substantiated</span>
            </div>

            <div className="cert-meter">
              <div className="cert-rail" style={{ transform: `translateX(${(MIN[s.level] / TOTAL) * 100}%)` }}>
                <div className="cert-flag" data-reached={reached || undefined}>
                  <span className="cert-flag__pill">
                    <States value={s.level} states={{ silver: 'Silver · 50+', gold: 'Gold · 60+' }} />
                  </span>
                  <span className="cert-flag__stem" />
                </div>
              </div>
              <div className="cert-track">
                <span className="cert-best" style={{ width: pct(BEST) }} />
                <span className="cert-fill" style={{ width: pct(SUBST) }} />
                <span className="cert-gap" data-show={!reached || undefined} style={{ left: pct(SUBST), width: pct(Math.max(gap, 0) || 8) }} />
                {LEVELS.map((l) => (
                  <span key={l.key} className="cert-tick" data-on={l.min === MIN[s.level] || undefined} style={{ left: pct(l.min) }} />
                ))}
              </div>
            </div>

            <div className="cert-forecast" data-reached={reached || undefined}>
              <span className="cert-forecast__icon">
                <States
                  value={reached ? 'ok' : 'gap'}
                  states={{ ok: <CircleCheck size={16} strokeWidth={2.2} />, gap: <CircleAlert size={16} strokeWidth={2.2} /> }}
                />
              </span>
              <span className="cert-forecast__text">
                <States
                  align="start"
                  value={s.level}
                  states={{
                    silver: <>The substantiated points reach the <b>Silver</b> point range (50+).</>,
                    gold: <><b>{MIN.gold - SUBST} more</b> substantiated points are needed for the <b>Gold</b> point range (60+).</>,
                  }}
                />
              </span>
            </div>
          </section>
        )

        const actions = (
          <div className="cert-actions">
            {[
              [150, 56],
              [118, 44],
              [170, 56],
              [132, 44],
            ].map(([w, p], i) => (
              <div key={i} className="cert-action">
                <Bar w={30} h={6} tone={3} />
                <Bar w={compact ? w * 0.7 : w} h={6} tone={2} />
                <span className="cert-action__pts">
                  <Bar w={p} h={16} r={8} tone={1} />
                </span>
              </div>
            ))}
          </div>
        )

        const menuStyle = (() => {
          const t = rect('level')
          const page = rect('page')
          const width = compact ? 148 : 156
          return { left: t.x + t.width - page.x - width + 4, top: t.y - page.y + t.height + 6, width }
        })()

        const menu = (
          <Popover show={s.menu} origin="top right" className="cert-menu" style={menuStyle}>
            <Menu
              items={LEVELS.map((l) => (
                <span className="cert-menu__item" key={l.key}>
                  <span className="cert-menu__tick">{l.key === s.level && <Tick size={12} strokeWidth={2.6} />}</span>
                  <span className="cert-menu__name">{l.name}</span>
                  <span className="cert-menu__range">{l.range}</span>
                </span>
              ))}
              targets={LEVELS.map((l) => `lvl-${l.key}`)}
            />
          </Popover>
        )

        const page = (
          <div className="cert-page" data-target="page">
            {head}
            {card}
            {actions}
            {menu}
          </div>
        )

        if (compact)
          return (
            <div className="cert-panel">
              <header className="cert-top">
                {brand}
                <Text className="cert-crumb">Stavba M</Text>
              </header>
              {page}
            </div>
          )
        return (
          <Window url="carbonarchitect.ai/projects/stavba-m/certification" urlShape="pill" className="cert-win">
            <div className="cert-app">
              <header className="cert-top">
                <span className="cert-crumbs">
                  {brand}
                  <span className="cert-sep">/</span>
                  <span>Stavba M</span>
                  <span className="cert-sep">/</span>
                  <span>Certification</span>
                </span>
                <span className="cert-nav">
                  <Bar w={44} h={5} tone={2} />
                  <Bar w={22} h={22} r={11} tone={2} />
                </span>
              </header>
              {page}
            </div>
          </Window>
        )
      }}
    </Stage>
  )
}
