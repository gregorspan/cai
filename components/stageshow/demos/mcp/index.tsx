'use client'

import { Check as Tick, Copy, Leaf } from 'lucide-react'
import { Bar, Button, Caret, Collapse, Prompt, Roll, Stage, States, Text, Window, type Act } from '../../kit'
import './mcp.css'

// "MCP connector": connect an AI client to CarbonArchitect AI. Beats: on
// Settings → MCP access, Create token is pressed and the new token drops in
// at the top of the list; Copy confirms on itself; a terminal comes forward,
// the server is added to Claude Code, and a question is asked. The answer
// comes from a CarbonArchitect tool, and at that moment the token's row reads
// "last used just now". Loop: the terminal leaves, the token folds away.
//
// Layout after cai-receipt (itself after hero-demo): the app window pinned
// top-left at one gutter, off the right and bottom; the terminal comes
// forward over the app's filler column, never over the token row.
//
// Real strings: the product, the page, the button, the token row, the two
// commands, the tool call and the answer. Everything else is placeholder.

type S = {
  token: boolean
  copied: boolean
  used: boolean
  terminal: boolean
  cmd1: string
  added: boolean
  cmd2: string
  typing: 0 | 1 | 2
  tool: boolean
  answer: number
}

const CMD1 = 'claude mcp add carbonarchitect'
const CMD2 = 'claude "Lowest-carbon variant?"'

const initial: S = { token: false, copied: false, used: false, terminal: false, cmd1: '', added: false, cmd2: '', typing: 0, tool: false, answer: 0 }
const poster: S = { token: true, copied: false, used: true, terminal: true, cmd1: CMD1, added: true, cmd2: CMD2, typing: 0, tool: true, answer: 2 }

const OLDER = [
  [70, 128],
  [58, 112],
  [76, 120],
  [64, 104],
  [72, 116],
]

const REST = { wide: { x: 236, y: 352 }, compact: { x: 300, y: 70 } }

async function script(a: Act<S>) {
  await a.wait(400)
  a.mark('create')
  await a.click({ at: 'create', x: 0.9, y: 0.75 })
  a.put({ token: true })
  await a.wait(1100)

  a.mark('copy')
  await a.click({ at: 'copy', x: 0.88, y: 0.8 })
  a.put({ copied: true })
  await a.wait(450)

  // Over to the terminal: it comes forward, the pointer clicks into it
  a.mark('terminal')
  a.put({ terminal: true })
  await a.wait(650)
  await a.click({ at: 'term', x: 0.5, y: 0.3 })
  a.move('rest')
  a.put({ typing: 1 })
  await a.type('cmd1', CMD1)
  await a.wait(250)
  // The app's own button goes back to its label after a moment
  a.put({ typing: 0, added: true, copied: false })
  await a.wait(650)

  a.put({ typing: 2 })
  await a.type('cmd2', CMD2)
  await a.wait(250)
  a.put({ typing: 0 })
  await a.wait(450)
  a.mark('tool')
  a.put({ tool: true })
  await a.wait(350)
  // The call came in with the token: its row says so
  a.put({ used: true })
  await a.wait(700)
  a.put({ answer: 1 })
  await a.wait(220)
  a.mark('answer')
  a.put({ answer: 2 })
  await a.wait(2800)

  // Exit around the anchor: the terminal first, then the token it used
  a.mark('exit')
  a.put({ terminal: false })
  await a.wait(450)
  // Narrow, the terminal covered the row: let its new state read first
  await a.wait(a.layout === 'compact' ? 1300 : 0)
  a.put({ token: false })
  await a.wait(600)
  await a.snap({ cmd1: '', cmd2: '', added: false, tool: false, used: false, answer: 0 })
}

export default function CaiMcp() {
  return (
    <Stage<S>
      width={720}
      height={400}
      compact={{ below: 600, width: 358, height: 330 }}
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
      className="cm"
    >
      {(s, _rect, layout) => {
        const wide = layout === 'wide'
        return (
          <>
            <Window url="carbonarchitect.ai/settings/mcp" urlShape="pill" className="cm-app">
              <div className="cm-top">
                <span className="cm-brand">
                  <Leaf size={16} strokeWidth={2.2} className="cm-leaf" />
                  <span>CarbonArchitect AI</span>
                </span>
                {wide && (
                  <span className="cm-crumbs">
                    <span className="cm-sep">/</span>
                    <span>Settings</span>
                  </span>
                )}
              </div>

              <div className="cm-body" data-crop>
                <section className="cm-col">
                  <div className="cm-head">
                    <div className="cm-titles">
                      <Text className="cm-h">MCP access</Text>
                      <Bar w={wide ? 168 : 132} h={5} tone={2} />
                    </div>
                    <Button variant="primary" data-target="create">
                      Create token
                    </Button>
                  </div>

                  <div className="cm-list">
                    <Collapse open={s.token} reveal="drop">
                      <div className="cm-token">
                        <div className="cm-token-text">
                          <div className="cm-line1">
                            <span className="cm-strong">Claude Code</span>
                            <span className="cm-prefix">cai_7f2c…</span>
                          </div>
                          <div className="cm-meta">
                            Last used{' '}
                            <span className="cm-used" data-on={s.used || undefined}>
                              <Roll variant="fade">{s.used ? 'just now' : 'never'}</Roll>
                            </span>
                          </div>
                        </div>
                        <Button
                          size="small"
                          data-target="copy"
                          className="cm-copy"
                          data-done={s.copied || undefined}
                          icon={<States value={s.copied ? 'done' : 'copy'} states={{ copy: <Copy size={12} strokeWidth={2.4} />, done: <Tick size={12} strokeWidth={2.6} /> }} />}
                        >
                          {s.copied ? 'Copied' : 'Copy'}
                        </Button>
                      </div>
                    </Collapse>
                    {OLDER.map(([x, y], i) => (
                      <div key={i} className="cm-old">
                        <div className="cm-old-text">
                          <Bar w={x} h={6} tone={3} />
                          <Bar w={y} h={5} tone={2} />
                        </div>
                        <Bar w={52} h={18} r={6} tone={1} />
                      </div>
                    ))}
                  </div>
                </section>

                {wide && (
                  <aside className="cm-side">
                    <Bar w={92} h={6} tone={3} />
                    <Bar w={180} h={5} tone={2} />
                    <div className="cm-side-code">
                      {[200, 150, 176, 120].map((w, i) => (
                        <Bar key={i} w={w} h={5} tone={2} />
                      ))}
                    </div>
                    <Bar w={120} h={6} tone={3} />
                    <div className="cm-side-code">
                      {[168, 204, 132].map((w, i) => (
                        <Bar key={i} w={w} h={5} tone={2} />
                      ))}
                    </div>
                  </aside>
                )}
              </div>
            </Window>

            <Window chrome="terminal" lights="grey" title={wide ? 'stavba-m — zsh' : undefined} className="cm-term" data-show={s.terminal || undefined}>
              <div className="ss-term cm-term-body" data-target="term" data-cursor="ibeam">
                <Prompt path="~">
                  {s.cmd1}
                  {s.typing === 1 && <Caret still />}
                </Prompt>
                <div className="cm-out" data-show={s.added || undefined}>
                  <span className="ok">✓</span> Added carbonarchitect <span className="dim">· 8 tools</span>
                </div>
                <Prompt path="~" className="cm-out" data-show={s.added || undefined}>
                  {s.cmd2}
                  {s.typing === 2 && <Caret still />}
                </Prompt>
                <div className="cm-out" data-show={s.tool || undefined}>
                  <span className="cm-dot">⏺</span> <span className="dim">carbonarchitect ·</span> compare_variants
                </div>
                <div className="cm-out cm-answer" data-show={s.answer > 0 || undefined}>
                  C – timber: 248 t CO₂e,
                </div>
                <div className="cm-out cm-answer" data-show={s.answer > 1 || undefined}>
                  164 t less than A – concrete.
                </div>
                {wide && (
                  <Prompt path="~" className="cm-out" data-show={s.answer > 1 || undefined}>
                    <Caret />
                  </Prompt>
                )}
              </div>
            </Window>
            <span data-target="rest" style={{ position: 'absolute', left: REST[layout].x, top: REST[layout].y }} />
          </>
        )
      }}
    </Stage>
  )
}
