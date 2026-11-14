'use client'

import { ArrowRight, Check as Tick, Leaf, Link2 } from 'lucide-react'
import { Badge, Bar, Button, Check, Collapse, States, Stage, Tabs, Text, Window, type Act } from '../../kit'
import './receipt.css'

// "Carbon receipts": a signed receipt anyone can verify. Beats: on the
// Receipt tab of variant C – timber, Generate receipt is pressed and the new
// receipt drops in at the top of the list (signed, its hash, the total, the
// trace every kg follows); Copy verify link confirms on itself; the public
// verifier comes forward and re-checks it, one check at a time, ending on
// Receipt verified. Loop: the verifier leaves, the new receipt folds away
// around the list, and the tab is back where it began.
//
// Layout after hero-demo: the app window pinned top-left at one gutter and
// running off the right and bottom; the verifier, a smaller hairline window,
// comes forward over the app's filler column, never over the receipt.
//
// Real strings: the product, the variant, the tab, the button, the receipt
// (number, hash, total, lines, calc version, trace, its two actions), and
// the verifier's title, checks and result. Everything else is placeholder.

type S = { busy: boolean; receipt: boolean; copied: boolean; verifier: boolean; checks: number; verified: boolean }

const initial: S = { busy: false, receipt: false, copied: false, verifier: false, checks: 0, verified: false }
const poster: S = { busy: false, receipt: true, copied: true, verifier: true, checks: 3, verified: true }

const CHECKS = ['Signature valid', '38 of 38 lines re-calculated', 'Total matches 248.1 t']
const TRACE = ['Line item', 'IFC element', 'Quantity', 'EPD', 'Stage value']
const OLDER = [
  [74, 112],
  [62, 96],
  [80, 120],
  [68, 104],
  [76, 92],
  [60, 116],
]

const REST = { wide: { x: 262, y: 182 }, compact: { x: 150, y: 182 } }

async function script(a: Act<S>) {
  await a.wait(400)
  a.mark('generate')
  await a.click({ at: 'generate', x: 0.94, y: 0.8 })
  a.put({ busy: true })
  await a.wait(650)
  a.put({ busy: false, receipt: true })
  await a.wait(1300)

  a.mark('copy')
  await a.click({ at: 'copy', x: 0.93, y: 0.8 })
  a.put({ copied: true })
  await a.wait(450)

  // The link opens the public verifier: it comes forward and starts at once
  a.mark('verify')
  a.put({ verifier: true })
  // Narrow, the verifier covers the receipt: the pointer clears the way to the empty header
  if (a.layout === 'compact') a.move({ x: 300, y: 68 })
  await a.wait(700)
  for (let i = 1; i <= CHECKS.length; i++) {
    await a.wait(i === 1 ? 250 : 520)
    a.put({ checks: i })
    // The app's own button goes back to its label after 1.5s
    if (i === 2) a.put({ copied: false })
  }
  await a.wait(600)
  a.mark('verified')
  a.put({ verified: true })
  await a.wait(2400)

  // Exit around the anchor: the verifier first, then the receipt it checked
  a.mark('exit')
  a.put({ verifier: false })
  await a.wait(450)
  a.put({ receipt: false })
  a.move('rest')
  await a.wait(500)
  await a.snap({ checks: 0, verified: false })
}

export default function CaiReceipt() {
  return (
    <Stage<S>
      width={720}
      height={420}
      compact={{ below: 600, width: 358, height: 358 }}
      initial={initial}
      poster={poster}
      script={script}
      cursor={{ at: REST }}
      tokens={{
        '--ss-font': "var(--font-manrope, 'Manrope'), ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
        '--ss-accent': '#1baf7a',
        '--ss-success': '#1baf7a',
        '--ss-success-soft': 'rgba(27, 175, 122, 0.1)',
        '--ss-success-text': '#12805a',
      }}
      className="cr"
    >
      {(s, _rect, layout) => {
        const wide = layout === 'wide'
        return (
          <>
            <Window url="carbonarchitect.ai/projects/stavba-m" urlShape="pill" className="cr-app">
              <div className="cr-top">
                <span className="cr-brand">
                  <Leaf size={16} strokeWidth={2.2} className="cr-leaf" />
                  <span>CarbonArchitect AI</span>
                </span>
                {wide && (
                  <span className="cr-crumbs">
                    <span className="cr-sep">/</span>
                    <span>Stavba M</span>
                    <span className="cr-sep">/</span>
                    <span className="cr-strong">C – timber</span>
                  </span>
                )}
              </div>
              <div className="cr-tabs-wrap">
                <Tabs className="cr-tabs" items={[<Bar key="a" w={50} h={6} tone={2} />, <Bar key="b" w={22} h={6} tone={2} />, <Bar key="c" w={40} h={6} tone={2} />, 'Receipt']} value={3} />
              </div>

              <div className="cr-body" data-crop>
                <section className="cr-col">
                  <div className="cr-head">
                    <Text className="cr-h">Carbon receipts</Text>
                    {/* Both labels share one footprint, so the button never resizes */}
                    <Button variant="primary" data-target="generate" className="cr-generate">
                      <States value={s.busy ? 'busy' : 'idle'} states={{ idle: 'Generate receipt', busy: 'Generating…' }} />
                    </Button>
                  </div>

                  <div className="cr-list">
                    <Collapse open={s.receipt} reveal="drop">
                      <div className="cr-receipt">
                        <div className="cr-line1">
                          <span className="cr-strong cr-num">Receipt #12</span>
                          <Badge tone="success">Signed</Badge>
                          <span className="cr-hash">sha256 9f3a…c71e</span>
                        </div>
                        <div className="cr-total">
                          <span className="cr-big">248 t CO₂e</span>
                          <span className="cr-stage">A1–A3</span>
                        </div>
                        <div className="cr-meta">38 lines · calc 1.1.0 · ÖKOBAUDAT</div>
                        <div className="cr-trace">
                          {TRACE.map((t, i) => (
                            <span key={t} className="cr-step">
                              {i > 0 && <ArrowRight size={10} strokeWidth={2.4} className="cr-arrow" />}
                              <span>{t}</span>
                            </span>
                          ))}
                        </div>
                        <div className="cr-actions">
                          <Button size="small">Download JSON</Button>
                          <Button
                            size="small"
                            data-target="copy"
                            className="cr-copy"
                            data-done={s.copied || undefined}
                            icon={<States value={s.copied ? 'done' : 'link'} states={{ link: <Link2 size={12} strokeWidth={2.4} />, done: <Tick size={12} strokeWidth={2.6} /> }} />}
                          >
                            {s.copied ? 'Copied' : 'Copy verify link'}
                          </Button>
                        </div>
                      </div>
                    </Collapse>
                    {OLDER.map(([a, b], i) => (
                      <div key={i} className="cr-old">
                        <div className="cr-old-text">
                          <Bar w={a} h={6} tone={3} />
                          <Bar w={b} h={5} tone={2} />
                        </div>
                        <Bar w={56} h={18} r={6} tone={1} />
                      </div>
                    ))}
                  </div>
                </section>

                {wide && (
                  <aside className="cr-side">
                    <Bar w={64} h={6} tone={3} />
                    <Bar w={96} h={14} r={4} tone={3} />
                    <div className="cr-side-rows">
                      {[120, 92, 136, 104, 84, 116].map((w, i) => (
                        <div key={i} className="cr-side-row">
                          <Bar w={w} h={5} tone={2} />
                          <Bar w={34} h={5} tone={2} />
                        </div>
                      ))}
                    </div>
                  </aside>
                )}
              </div>
            </Window>

            <Window url="carbonarchitect.ai/verify" chrome="hairline" className="cr-verify" data-show={s.verifier || undefined}>
              <div className="cr-v">
                <div className="cr-v-head">
                  <Text className="cr-v-title">Verify a carbon receipt</Text>
                  {wide && <Text className="cr-v-sub">Stavba M · C – timber · no login</Text>}
                </div>
                <div className="cr-v-checks">
                  {CHECKS.map((c, i) => (
                    <div key={c} className="cr-v-check" data-on={s.checks > i || undefined}>
                      <Check size={16} on={s.checks > i} pending={s.verifier && s.checks === i} />
                      <span>{c}</span>
                    </div>
                  ))}
                </div>
                <div className="cr-v-result" data-ok={s.verified || undefined}>
                  <States
                    value={s.verified ? 'ok' : 'busy'}
                    align="start"
                    states={{
                      busy: <span className="cr-v-label">Re-checking receipt…</span>,
                      ok: (
                        <span className="cr-v-label cr-v-label--ok">
                          <Tick size={16} strokeWidth={2.6} />
                          Receipt verified
                        </span>
                      ),
                    }}
                  />
                </div>
              </div>
            </Window>
            <span data-target="rest" style={{ position: 'absolute', left: REST[layout].x, top: REST[layout].y }} />
          </>
        )
      }}
    </Stage>
  )
}
