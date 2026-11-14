'use client'

import { Award, Leaf } from 'lucide-react'
import { Bar, Roll, Segmented, Stage, Text, Window, type Act } from '../../kit'
import './compare.css'

// CarbonArchitect AI, "Compare variants". The project page of Stavba M with
// its Recommendation card: three variants ranked by embodied carbon, timber
// first in green. The cursor switches the basis from the product stage
// (A1–A3) to the whole life (A–C): every bar grows, every value rolls, and the
// ranking holds. It clicks back to A1–A3 (the seen cause of the reset), so
// the loop ends where it began.
//
// Copied from static-card (quiet browser window, URL pill, rows of real words
// only where the story is) with the rolling readout of chart-scrub.
//
// Real strings: the product name, the project and its floor area,
// "Recommendation", the headline, the basis line and the three ranked rows.
// The variants table under the card is filler that runs off the bottom.

type Basis = 'a13' | 'ac'
type S = { basis: Basis }

const VARIANTS = [
  { name: 'C – timber', a13: 248, ac: 301 },
  { name: 'B – brick', a13: 365, ac: 421 },
  { name: 'A – concrete', a13: 412, ac: 468 },
]
// A fixed scale, so the whole-life bars visibly grow rather than renormalize
const SCALE = 500
const LABEL: Record<Basis, string> = {
  a13: 'Product stage (A1–A3) · t CO₂e',
  ac: 'Whole life (A–C, module D excluded) · t CO₂e',
}

const SHORT: Record<Basis, string> = {
  a13: 'Product stage · t CO₂e',
  ac: 'Whole life · t CO₂e',
}

async function script(a: Act<S>) {
  await a.wait(1400)
  a.mark('switch')
  await a.move({ at: 'seg-ac', x: 0.72, y: 0.72 })
  await a.click()
  a.mark('grow')
  a.put({ basis: 'ac' })
  // Bars grow and values roll, row by row; the pointer drifts down to the
  // end of timber's bar it grew, and the result holds
  await a.wait(1300)
  await a.move({ at: 'best', x: 0.97, y: 0.9 }, { duration: 900 })
  a.mark('hold')
  await a.wait(2300)
  a.mark('back')
  await a.move({ at: 'seg-a13', x: 0.72, y: 0.72 })
  await a.click()
  a.put({ basis: 'a13' })
  await a.wait(1600)
  await a.move(a.layout === 'compact' ? { x: 330, y: 382 } : { x: 690, y: 404 }, { duration: 800 })
  await a.wait(400)
}

export default function CaiCompare() {
  return (
    <Stage<S>
      width={720}
      height={420}
      compact={{ below: 720, width: 358, height: 400 }}
      initial={{ basis: 'a13' }}
      poster={{ basis: 'ac' }}
      script={script}
      cursor={{ at: { wide: { x: 690, y: 404 }, compact: { x: 330, y: 382 } } }}
      tokens={{
        '--ss-font': "var(--font-manrope, 'Manrope'), ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
        '--ss-accent': '#1baf7a',
      }}
      className="cc"
    >
      {(s, _rect, layout) => {
        const compact = layout === 'compact'
        const best = VARIANTS[0]!
        const worst = VARIANTS[VARIANTS.length - 1]!
        const gap = worst[s.basis] - best[s.basis]
        const seg = (
          <Segmented
            className="cc-seg"
            items={['A1–A3', 'A–C']}
            value={s.basis === 'a13' ? 0 : 1}
            targets={['seg-a13', 'seg-ac']}
            cursor="pointer"
          />
        )
        const brand = (
          <span className="cc-brand">
            <Leaf size={16} strokeWidth={2} className="cc-leaf" aria-hidden />
            <span>CarbonArchitect AI</span>
          </span>
        )
        const rec = (
          <section className="cc-rec">
            <div className="cc-rec__head">
              <Award size={18} strokeWidth={2} className="cc-award" aria-hidden />
              <div className="cc-rec__text">
                <div className="cc-rec__title">Recommendation</div>
                <div className="cc-headline">
                  {best.name} has the lowest embodied carbon: <Roll delay={420} stagger={40}>{`${gap} t`}</Roll> less than {worst.name}.
                </div>
              </div>
            </div>

            <div className="cc-basis">
              <span className="cc-basis__label">
                <Roll variant="fade">{(compact ? SHORT : LABEL)[s.basis]}</Roll>
              </span>
              {seg}
            </div>

            <ol className="cc-rank">
              {VARIANTS.map((v, i) => {
                const value = v[s.basis]
                const diff = value - best[s.basis]
                return (
                  <li key={v.name} className="cc-row" data-best={i === 0 || undefined}>
                    <span className="cc-name">
                      {i + 1}. {v.name}
                    </span>
                    <span className="cc-track">
                      <span className="cc-fill" data-target={i === 0 ? 'best' : undefined} style={{ width: `${(value / SCALE) * 100}%`, transitionDelay: `${i * 90}ms` }} />
                    </span>
                    <span className="cc-value">
                      <span className="cc-t">
                        <Roll delay={i * 90} stagger={40}>{`${value} t`}</Roll>
                      </span>
                      <span className="cc-diff">{i === 0 ? 'best' : <Roll delay={i * 90 + 120} stagger={40}>{`+${diff} t`}</Roll>}</span>
                    </span>
                  </li>
                )
              })}
            </ol>
          </section>
        )
        const table = (
          <div className="cc-table">
            {[64, 52, 70, 58, 46].map((w, i) => (
              <div key={i} className="cc-table__row">
                <Bar w={w} h={5} tone={3} />
                <Bar w={28} h={5} tone={2} />
                <Bar w={24} h={5} tone={2} />
              </div>
            ))}
          </div>
        )
        if (compact)
          // The phone column: no browser chrome (a desktop window this narrow
          // would be taller than wide). The app's page as one panel, its
          // header carrying the brand and the project, running off the bottom
          return (
            <div className="cc-panel">
              <header className="cc-top">
                {brand}
                <Text className="cc-crumb">Stavba M</Text>
              </header>
              <div className="cc-page">
                {rec}
                {table}
              </div>
            </div>
          )
        return (
          <Window url="carbonarchitect.ai/projects/stavba-m" urlShape="pill" className="cc-win">
            <div className="cc-app">
              <header className="cc-top">
                {brand}
                <span className="cc-nav">
                  <Bar w={44} h={5} tone={2} />
                  <Bar w={36} h={5} tone={2} />
                  <Bar w={22} h={22} r={11} tone={2} />
                </span>
              </header>
              <div className="cc-page">
                <div className="cc-project">
                  <div className="cc-title">Stavba M</div>
                  <Text className="cc-sub">Residential · 1,850 m² GFA</Text>
                </div>
                {rec}
              </div>
            </div>
          </Window>
        )
      }}
    </Stage>
  )
}
