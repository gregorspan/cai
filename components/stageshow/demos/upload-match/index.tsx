'use client'

import { Box, CloudUpload, FileSpreadsheet, Leaf } from 'lucide-react'
import { Avatar, Badge, Bar, Button, Count, Meter, Roll, Stage, States, Window, type Act, type Layout, type Point, type Rect } from '../../kit'
import './upload-match.css'

// CarbonArchitect AI, EPD forensics. Project "Stavba M": two files for the
// timber option are dragged in from outside the browser, the drop zone turns
// into the paired variant "C – timber" (the BOQ and the IFC model under one
// name), Import is pressed, and the variant's materials open. Each material
// resolves top to bottom into its matched ÖKOBAUDAT EPD with a confidence
// chip (auto in green, one needs review in amber) while the progress counts
// up; when the last one lands, the A1–A3 total rolls in: 248 t CO₂e.
// The loop's reset is the breadcrumb back to the project, where it began.
//
// Corner bleed on a white page: no plate, the browser one gutter in from the
// top and left, running off the right and the bottom. Content stops a gutter
// short of the stage's right edge so every chip and the total stay whole;
// only the last, wordless list row runs off the bottom.
//
// Real strings: brand, project and variant names, the two file names, the
// materials with their EPDs and chips, the progress and the total.

type View = 'project' | 'materials'
type Ghost = { on: boolean; dropped: boolean; at: Point }
type S = {
  view: View
  over: boolean
  paired: boolean
  ready: number // rows matched, top to bottom
  matched: number // of 38
  done: boolean
  ghost: Ghost
}

const GHOST0: Ghost = { on: false, dropped: false, at: { x: 0, y: 0 } }
const initial: S = { view: 'project', over: false, paired: false, ready: 0, matched: 12, done: false, ghost: GHOST0 }
const POSTER: S = { ...initial, view: 'materials', paired: true, ready: 4, matched: 38, done: true }

const BOQ = 'popis_Stavba_M_C_les.xlsx'
const IFC = 'Stavba_M_C_les.ifc'

const ROWS = [
  { mat: 'Beton C30/37', epd: 'Transportbeton C30/37', conf: '0.94', review: false, w: 132 },
  { mat: 'CLT plošča', epd: 'Brettsperrholz (CLT)', conf: '0.91', review: false, w: 118 },
  { mat: 'Opečni zidak', epd: 'Mauerziegel, ungefüllt', conf: '0.55', review: true, w: 128 },
  { mat: 'Armaturno jeklo', epd: 'Betonstahl in Stäben', conf: '0.88', review: false, w: 124 },
]
// Matched count after each row lands, then the last step to 38
const STEPS = [17, 23, 29, 34]

// Where the cursor waits off stage with the files, and where the drag image
// is held relative to it
const OFF: Record<Layout, Point> = { wide: { x: 470, y: 470 }, compact: { x: 150, y: 400 } }
const GRAB = { x: 18, y: 14 }

const inside = (p: Point, r: Rect) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height

async function script(a: Act<S>) {
  await a.wait(250)

  // 1. Two files arrive from outside the browser, already held
  a.mark('drag')
  const zone = a.rect('zone')
  const card = a.rect('ghost')
  const W = a.layout === 'wide' ? 720 : 358
  const H = a.layout === 'wide' ? 420 : 356
  // The drag image shows once it is wholly on stage: the files come from a
  // window past the crop, and a half card at the edge would read as cut
  await a.drag({ x: zone.x + zone.width * (a.layout === 'wide' ? 0.5 : 0.38), y: zone.y + zone.height * 0.55 }, (at) => {
    a.put({ ghost: { on: at.x - GRAB.x + card.width <= W - 8 && at.y - GRAB.y + card.height <= H - 8, dropped: false, at }, over: inside(at, zone) })
  }, { duration: 1100, cursor: 'preserve' })

  // 2. Drop: the zone becomes the paired variant
  a.mark('drop')
  await a.set((s) => ({ over: false, paired: true, ghost: { ...s.ghost, dropped: true } }))
  await a.wait(1300)

  // 3. Import
  a.mark('import')
  await a.move({ at: 'import', x: 0.82, y: 0.62 })
  await a.wait(150)
  await a.click({ at: 'import', x: 0.82, y: 0.62 })
  await a.wait(350)

  // 4. The variant opens and its materials match, top to bottom; the drop
  //    zone is emptied unseen once the project page has faded out
  a.mark('variant')
  a.put({ view: 'materials' })
  void a.move({ at: 'rest', x: 0.5, y: 0.5 }, { duration: 700 })
  await a.wait(400)
  await a.snap({ paired: false, ghost: GHOST0 })
  await a.wait(300)
  a.mark('match')
  for (let i = 0; i < ROWS.length; i++) {
    a.put({ ready: i + 1, matched: STEPS[i]! })
    await a.wait(560)
  }
  await a.set({ matched: 38 })
  await a.wait(350)

  // 5. Payoff: the total rolls in and holds
  a.mark('total')
  a.put({ done: true })
  await a.wait(2400)

  // Back to the project by its breadcrumb; reset what the loop added while
  // the project page covers it, then leave for the next files
  a.mark('back')
  await a.move({ at: 'back', x: 0.7, y: 0.6 })
  await a.wait(120)
  await a.click({ at: 'back', x: 0.7, y: 0.6 })
  a.put({ view: 'project' })
  await a.wait(350)
  await a.snap({ ready: 0, matched: 12, done: false })
  await a.move(OFF[a.layout], { duration: 650 })
}

export default function CaiUploadMatch() {
  return (
    <Stage<S>
      width={720}
      height={420}
      compact={{ below: 600, width: 358, height: 356 }}
      initial={initial}
      poster={POSTER}
      script={script}
      accent="#1baf7a"
      cursor={{ at: { wide: OFF.wide, compact: OFF.compact } }}
      className="cum"
    >
      {(s, _rect, layout) => {
        const project = s.view === 'project'
        return (
          <>
            <Window
              className="cum-win"
              url={
                <>
                  carbonarchitect.ai/projects/<Roll>{project ? 'stavba-m' : 'stavba-m/c-timber'}</Roll>
                </>
              }
              body={{ className: 'cum-body', 'data-crop': true }}
            >
              <div className="cum-app">
                <header className="cum-top">
                  <span className="cum-brand">
                    <Leaf size={16} strokeWidth={2} className="cum-leaf" />
                    CarbonArchitect AI
                  </span>
                  <span className="cum-top__end">
                    {layout === 'wide' && (
                      <>
                        <Bar w={44} h={6} tone={2} />
                        <Bar w={52} h={6} tone={2} />
                      </>
                    )}
                    <Avatar size={22} plain />
                  </span>
                </header>

                <div className="cum-views">
                  <section className="cum-view" data-on={project || undefined} aria-hidden={!project || undefined}>
                    <ProjectView s={s} />
                  </section>
                  <section className="cum-view" data-on={!project || undefined} aria-hidden={project || undefined}>
                    <MaterialsView s={s} layout={layout} />
                  </section>
                </div>
              </div>
            </Window>

            <div
              className="cum-drag"
              data-show={(s.ghost.on && !s.ghost.dropped) || undefined}
              data-dropped={s.ghost.dropped || undefined}
              style={{ transform: `translate(${s.ghost.at.x - GRAB.x}px, ${s.ghost.at.y - GRAB.y}px)` }}
              aria-hidden
            >
              <div className="cum-drag__card" data-target="ghost" style={{ transformOrigin: `${GRAB.x}px ${GRAB.y}px` }}>
                <span className="cum-file"><FileSpreadsheet size={14} strokeWidth={2} className="cum-xls" />{BOQ}</span>
                <span className="cum-file"><Box size={14} strokeWidth={2} className="cum-ifc" />{IFC}</span>
              </div>
            </div>
          </>
        )
      }}
    </Stage>
  )
}

function ProjectView({ s }: { s: S }) {
  return (
    <div className="cum-page">
      <div className="cum-head">
        <div className="cum-head__titles">
          <span className="cum-crumb">Projects</span>
          <div className="cum-title">Stavba M</div>
        </div>
        <span className="cum-meta">GFA 1,850 m²</span>
      </div>

      <div className="cum-label">Add variants</div>
      <div className="cum-zone" data-target="zone" data-over={s.over || undefined} data-paired={s.paired || undefined}>
        <span className="cum-zone__dash" />
        <States
          value={s.paired ? 'paired' : 'empty'}
          align="start"
          className="cum-zone__states"
          states={{
            empty: (
              <span className="cum-empty">
                <CloudUpload size={22} strokeWidth={1.75} className="cum-empty__icon" />
                <span className="cum-empty__lines">
                  <span className="cum-empty__title">Drop files here or click to choose</span>
                  <span className="cum-empty__sub">Excel and IFC with similar names are paired</span>
                </span>
              </span>
            ),
            paired: (
              <span className="cum-paired">
                <span className="cum-paired__name">C – timber</span>
                <span className="cum-file"><FileSpreadsheet size={14} strokeWidth={2} className="cum-xls" />{BOQ}</span>
                <span className="cum-file"><Box size={14} strokeWidth={2} className="cum-ifc" />{IFC}</span>
              </span>
            ),
          }}
        />
        <Button variant="primary" className="cum-import" data-target="import" data-show={s.paired || undefined}>
          Import 1 variant
        </Button>
      </div>

      <div className="cum-label cum-label--gap">Variants</div>
      <div className="cum-vars">
        {[
          ['A – concrete', 412],
          ['B – brick', 365],
        ].map(([name, t]) => (
          <div key={name} className="cum-var">
            <span className="cum-var__name">{name}</span>
            <span className="cum-var__track"><span className="cum-var__fill" style={{ width: `${((t as number) / 412) * 100}%` }} /></span>
            <span className="cum-var__value">{t} t CO₂e</span>
          </div>
        ))}
        <div className="cum-var">
          <Bar w={92} h={7} tone={2} />
          <span className="cum-var__track" />
          <Bar w={56} h={7} tone={2} />
        </div>
      </div>
    </div>
  )
}

function MaterialsView({ s, layout }: { s: S; layout: Layout }) {
  return (
    <div className="cum-page">
      <div className="cum-head">
        <div className="cum-head__titles">
          <span className="cum-crumb" data-target="back" data-cursor="pointer">Stavba M</span>
          <div className="cum-title">C – timber</div>
        </div>
        <div className="cum-total">
          <span className="cum-total__value" data-done={s.done || undefined}>
            <Roll align="end">{s.done ? '248' : '–'}</Roll>
            <span className="cum-total__unit">t CO₂e</span>
          </span>
          <span className="cum-total__sub">A1–A3 · 134 kg/m²</span>
        </div>
      </div>

      <div className="cum-prog">
        <span className="cum-prog__text">
          <Roll>{s.done ? 'Matched' : 'Matching'}</Roll>
          <span className="cum-prog__num"><Count value={s.matched} duration={420} /></span>
          of 38 materials
        </span>
        <span className="cum-prog__src">ÖKOBAUDAT</span>
      </div>
      <Meter className="cum-meter" tone={s.done ? 'success' : 'accent'} value={s.matched / 38} />

      <div className="cum-table" data-layout={layout}>
        {layout === 'wide' && (
          <div className="cum-tr cum-tr--head">
            <span>Material</span>
            <span>Matched EPD</span>
            <span className="cum-end">Match</span>
          </div>
        )}
        {(layout === 'wide' ? ROWS : ROWS.slice(0, 3)).map((r, i) => {
          const ready = s.ready > i
          return (
            <div key={r.mat} className="cum-tr" data-ready={ready || undefined}>
              <span className="cum-mat">
                <span className="cum-mat__name">{r.mat}</span>
                {layout === 'compact' && (
                  <span className="cum-slot cum-mat__epd">
                    <Bar w={r.w - 16} h={7} tone={2} className="cum-sk" />
                    <span className="cum-real">{r.epd}</span>
                  </span>
                )}
              </span>
              {layout === 'wide' && (
                <span className="cum-slot">
                  <Bar w={r.w} h={8} tone={2} className="cum-sk" />
                  <span className="cum-real cum-epd">{r.epd}</span>
                </span>
              )}
              <span className="cum-slot cum-end">
                <Bar w={r.review ? 112 : 70} h={20} r={10} tone={2} className="cum-sk" />
                <span className="cum-real">
                  <Badge tone={r.review ? 'warning' : 'success'}>{r.review ? `needs review ${r.conf}` : `auto ${r.conf}`}</Badge>
                </span>
              </span>
            </div>
          )
        })}
        <div className="cum-tr cum-tr--filler">
          <span className="cum-mat"><Bar w={96} h={8} tone={2} /></span>
          {layout === 'wide' && <Bar w={140} h={8} tone={2} />}
          <span className="cum-end"><Bar w={64} h={8} tone={2} /></span>
        </div>
      </div>
      <span className="cum-rest" data-target="rest" />
    </div>
  )
}
