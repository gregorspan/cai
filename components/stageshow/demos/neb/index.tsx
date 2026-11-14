'use client'

import { ChevronDown, Leaf } from 'lucide-react'
import { Bar, Button, Collapse, Field, Menu, Popover, Roll, Row, Stage, Text, Window, type Act } from '../../kit'
import './neb.css'

// CarbonArchitect AI, the New European Bauhaus tab of Stavba M's
// sustainability page. Beats: under Beautiful, the design team rates the
// timber variant's "Sensory experience: materials, light, acoustics": the
// C – timber cell opens its ambition levels, Ambition level 3 is picked and
// the three dots fill. Then the evidence behind it is recorded: the decision
// is typed in Design decisions and feedback (the NEB value is already
// Beautiful), Add drops it into the list and the count rolls 2 → 3. Payoff
// holds; the loop unwinds what it added in a reverse stagger (the decision
// folds away, the count rolls back, the dots empty last to first).
//
// No overall NEB score: the product keeps measured values and the team's
// qualitative ambition levels apart, so the demo shows levels, never a score.
//
// Layout after cai-mcp: the app window pinned top-left at one gutter, off the
// right and the bottom; the decisions card is a reserved column, present
// from the first frame. Compact: the tab's page as one panel, the table on
// top and the decisions card under it, running off the bottom.
//
// Real strings: the tab, "Beautiful", the criterion, the two variants, the
// ambition levels, the decisions card's title, the typed decision with its
// value, and Add. Everything else is placeholder.

type S = {
  menu: boolean
  hover: number // the menu row under the cursor, -1 for none
  level: number // C – timber's ambition level for sensory experience
  focus: boolean
  text: string
  added: boolean
}

const DECISION = 'Exposed CLT ceilings kept for warmth'
const LEVELS = ['Not addressed', 'Ambition level 1', 'Ambition level 2', 'Ambition level 3']

const initial: S = { menu: false, hover: -1, level: 0, focus: false, text: '', added: false }
const poster: S = { menu: false, hover: -1, level: 3, focus: false, text: '', added: true }

// Filler criteria around the real one: label widths and the two variants' levels
const OTHER = [
  { w: [148, 96], a: 1, c: 2 },
  { w: [132, 70], a: 2, c: 2 },
]

const REST = { wide: { x: 650, y: 380 }, compact: { x: 320, y: 384 } }

function Level({ n, stagger = false }: { n: number; stagger?: boolean }) {
  return (
    <span className="nb-level" title={n === 0 ? 'Not addressed' : `Ambition level ${n}`}>
      {[1, 2, 3].map((i) => (
        <span key={i} className="nb-dot" data-on={i <= n || undefined} style={stagger ? { transitionDelay: `${(i - 1) * 90}ms` } : undefined} />
      ))}
    </span>
  )
}

async function script(a: Act<S>) {
  await a.wait(700)
  a.mark('open')
  await a.click({ at: 'cell', x: 0.62, y: 0.5 })
  a.put({ menu: true })
  await a.wait(500)
  await a.move({ at: 'lvl3', x: 0.82, y: 0.55 })
  a.put({ hover: 3 })
  await a.wait(180)
  a.mark('pick')
  await a.click()
  a.put({ menu: false, hover: -1 })
  await a.wait(120)
  a.put({ level: 3 })
  await a.wait(1100)

  // The evidence behind the rating, in the decisions card
  a.mark('type')
  await a.click({ at: 'field', x: 0.4, y: 0.5 })
  a.put({ focus: true })
  void a.move({ at: 'field', x: 0.5, y: 1.9 }, { duration: 450 })
  await a.wait(200)
  await a.type('text', DECISION, { interval: 45 })
  await a.wait(350)
  a.mark('add')
  await a.click({ at: 'add', x: 0.7, y: 0.6 })
  a.put({ added: true, text: '', focus: false })
  await a.wait(700)
  await a.move('rest', { duration: 900 })
  a.mark('hold')
  await a.wait(2600)

  // Unwind what the loop added, last change first
  a.mark('exit')
  a.put({ added: false })
  await a.wait(500)
  a.put({ level: 0 })
  await a.wait(900)
}

export default function NebDemo() {
  return (
    <Stage<S>
      width={720}
      height={400}
      compact={{ below: 600, width: 358, height: 400 }}
      initial={initial}
      poster={poster}
      script={script}
      cursor={{ at: REST }}
      tokens={{
        '--ss-font': "var(--font-manrope, 'Manrope'), ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
        '--ss-accent': '#1baf7a',
        '--ss-accent-soft': 'rgba(27, 175, 122, 0.16)',
      }}
      className="nb"
    >
      {(s, _rect, layout) => {
        const wide = layout === 'wide'

        const table = (
          <section className="nb-value">
            <div className="nb-value__head">
              <Text className="nb-h">Beautiful</Text>
            </div>
            <div className="nb-table">
              <div className="nb-tr nb-tr--head">
                <Bar w={wide ? 96 : 72} h={5} tone={2} />
                <span>A – concrete</span>
                <span>C – timber</span>
              </div>
              <div className="nb-tr nb-tr--real">
                <span className="nb-crit">Sensory experience: materials, light, acoustics</span>
                <span className="nb-td">
                  <Level n={1} />
                </span>
                <span className="nb-td">
                  <span className="nb-cell" data-target="cell" data-open={s.menu || undefined}>
                    <Level n={s.level} stagger />
                    <ChevronDown size={12} strokeWidth={2.4} className="nb-chev" aria-hidden />
                  </span>
                </span>
              </div>
              {(wide ? OTHER : []).map((o, i) => (
                <div key={i} className="nb-tr">
                  <span className="nb-crit nb-crit--bars">
                    <Bar w={o.w[0]!} h={6} tone={3} />
                    <Bar w={o.w[1]!} h={6} tone={3} />
                  </span>
                  <span className="nb-td">
                    <Level n={o.a} />
                  </span>
                  <span className="nb-td">
                    <Level n={o.c} />
                  </span>
                </div>
              ))}
              <Popover show={s.menu} origin="top right" className="nb-pop">
                <Menu items={LEVELS} value={s.hover >= 0 ? s.hover : s.level} targets={[undefined, undefined, undefined, 'lvl3']} />
              </Popover>
            </div>
          </section>
        )

        const decisions = (
          <section className="nb-dec">
            <div className="nb-dec__head">
              <div className="nb-dec__titles">
                <span className="nb-dec__title">Design decisions and feedback</span>
                <span className="nb-dec__sub">C – timber</span>
              </div>
              <span className="nb-count">
                <Roll>{s.added ? '3' : '2'}</Roll>
              </span>
            </div>
            <Field
              className="nb-field"
              value={s.text}
              focused={s.focus}
              placeholder="Decision or feedback"
              box={{ 'data-target': 'field', 'data-cursor': 'ibeam' }}
            />
            <div className="nb-actions">
              <Button size="small" trailingIcon={<ChevronDown size={12} strokeWidth={2.4} />}>
                Beautiful
              </Button>
              <Button size="small" variant="primary" data-target="add">
                Add
              </Button>
            </div>
            <div className="nb-list">
              <Collapse open={s.added} reveal="drop">
                <Row className="nb-row" pad={0} title={<span className="nb-row__text">{DECISION}</span>} subtitle={<span className="nb-row__meta">2026-11-14 · Beautiful</span>} />
              </Collapse>
              {[
                [176, 92],
                [150, 104],
              ].map(([x, y], i) => (
                <Row key={i} className="nb-row" pad={0} title={<Bar w={x!} h={6} tone={3} />} subtitle={<Bar w={y!} h={5} tone={2} />} />
              ))}
            </div>
          </section>
        )

        const brand = (
          <span className="nb-brand">
            <Leaf size={16} strokeWidth={2.2} className="nb-leaf" aria-hidden />
            <span>CarbonArchitect AI</span>
          </span>
        )

        const tabs = (
          <nav className="nb-tabs">
            {wide && (
              <>
                <span className="nb-tab"><Bar w={48} h={5} tone={2} /></span>
                <span className="nb-tab"><Bar w={62} h={5} tone={2} /></span>
                <span className="nb-tab"><Bar w={40} h={5} tone={2} /></span>
              </>
            )}
            <span className="nb-tab" data-active>
              New European Bauhaus
            </span>
            <span className="nb-tab"><Bar w={44} h={5} tone={2} /></span>
            <span className="nb-tab"><Bar w={52} h={5} tone={2} /></span>
          </nav>
        )

        const rest = <span data-target="rest" style={{ position: 'absolute', left: REST[layout].x, top: REST[layout].y }} />

        if (!wide)
          // The phone column: no browser chrome, no brand bar. The tab's page
          // as one panel: the criterion's row, then the decisions card
          return (
            <>
              <div className="nb-panel">
                {tabs}
                <div className="nb-page">
                  {table}
                  {decisions}
                </div>
              </div>
              {rest}
            </>
          )

        return (
          <>
            <Window url="carbonarchitect.ai/projects/stavba-m/sustainability" urlShape="pill" className="nb-win">
              <div className="nb-app">
                <header className="nb-top">
                  {brand}
                  {tabs}
                </header>
                <div className="nb-page">
                  {table}
                  {decisions}
                </div>
              </div>
            </Window>
            {rest}
          </>
        )
      }}
    </Stage>
  )
}
