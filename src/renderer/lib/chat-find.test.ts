// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ToolCall, ToolPart, Thought } from '../../shared/chat-view'
import { en } from '../../shared/i18n/en'
import {
  MAX_MATCHES,
  MERMAID_REVEAL_EVENT,
  countInText,
  findQuery,
  foldedMatchesOf,
  innerScrollTarget,
  keepActiveIndex,
  outerScrollTarget,
  pickInitialIndex,
  revealMermaidMatches,
  revealMounted,
  revealRange,
  scanChatFind,
  stepIndex,
  type FoldedFindMatch,
} from './chat-find'
import type { ShownItem } from './steps'

afterEach(() => {
  document.body.innerHTML = ''
})

const context = { folder: '/work', words: en.chatView }

function mount(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.append(root)
  return root
}

function thought(id: string, text: string, status: Thought['status'] = 'done'): Thought {
  return { id, text, status }
}

function call(id: string, parts: ToolPart[], extra: Partial<ToolCall> = {}): ToolCall {
  return {
    id,
    name: 'Bash',
    subject: '',
    file: null,
    lines: null,
    status: 'done',
    parts,
    ...extra,
  }
}

function steps(id: string, ...each: (Thought | ToolCall)[]): ShownItem {
  return { kind: 'steps', id, steps: each }
}

function folded(matches: FoldedFindMatch[]): [string | null, number][] {
  return matches.map(({ stepId, occurrence }) => [stepId, occurrence])
}

describe('findQuery and counts', () => {
  it('matches case-insensitive plain substrings, and treats regex marks as themselves', () => {
    expect(findQuery('  Foo.Bar ')).toBe('foo.bar')
    expect(findQuery('   ')).toBe('')
    expect(countInText('Foo foo FOO', 'foo')).toBe(3)
    expect(countInText('a.b axb a.b', 'a.b')).toBe(2)
    expect(countInText('abcabc', 'abc')).toBe(2)
  })
})

describe('scanChatFind in the DOM', () => {
  it('matches across inline markup in a block', () => {
    const root = mount('<div data-find-item="a"><p>foo <code>bar</code> baz</p></div>')
    const { matches, capped } = scanChatFind({ root, query: 'FOO BAR' })
    expect(capped).toBe(false)
    expect(matches).toHaveLength(1)
    const [match] = matches
    expect(match).toMatchObject({ kind: 'dom', itemId: 'a', stepId: null, occurrence: 0 })
    if (match?.kind !== 'dom') throw new Error('not dom')
    expect(match.range.toString()).toBe('foo bar')
  })

  it('does not match across block boundaries', () => {
    const root = mount(
      '<div data-find-item="a"><p>foo</p><p>bar</p><table><tr><td>foo</td><td>bar</td></tr></table></div>',
    )
    expect(scanChatFind({ root, query: 'foo bar' }).matches).toHaveLength(0)
    expect(scanChatFind({ root, query: 'foo' }).matches).toHaveLength(2)
    expect(scanChatFind({ root, query: 'bar' }).matches).toHaveLength(2)
  })

  it('matches across inline elements in table cells but not between them', () => {
    const root = mount(
      '<div data-find-item="a"><table><tr><td><b>foo</b> <i>bar</i></td><td>foo</td></tr></table></div>',
    )
    expect(scanChatFind({ root, query: 'foo bar' }).matches).toHaveLength(1)
    expect(scanChatFind({ root, query: 'bar foo' }).matches).toHaveLength(0)
  })

  it('collapses HTML whitespace (including pre-line), but keeps the spaces of pre and pre-wrap', () => {
    const root = mount(
      '<div data-find-item="a"><p style="white-space: pre-line">foo   <span>bar</span></p><pre><code><span>foo   bar</span></code></pre><div style="white-space: pre-wrap">baz   qux</div></div>',
    )
    expect(scanChatFind({ root, query: 'foo bar' }).matches).toHaveLength(1)
    expect(scanChatFind({ root, query: 'foo   bar' }).matches).toHaveLength(1)
    expect(scanChatFind({ root, query: 'baz   qux' }).matches).toHaveLength(1)
  })

  it('keeps exact range offsets after characters whose lowercasing changes length', () => {
    const root = mount('<div data-find-item="a"><p>İstanbul needle</p></div>')
    const { matches } = scanChatFind({ root, query: 'needle' })
    expect(matches).toHaveLength(1)
    const [match] = matches
    if (match?.kind !== 'dom') throw new Error('not dom')
    expect(match.range.toString()).toBe('needle')
  })

  it('skips aria-hidden, inert, hidden, sr-only and ignored chrome', () => {
    const root = mount(
      `<div data-find-item="a">
        <p>needle</p>
        <p aria-hidden="true">needle</p>
        <p inert>needle</p>
        <p hidden>needle</p>
        <span class="sr-only">needle</span>
        <span data-find-ignore="">needle</span>
        <div data-find-ignore="">needle</div>
        <p>needle</p>
      </div>`,
    )
    const { matches } = scanChatFind({ root, query: 'needle' })
    expect(matches).toHaveLength(2)
    expect(matches.map((match) => match.occurrence)).toEqual([0, 1])
  })

  it('numbers occurrences per item and step', () => {
    const root = mount(`
      <div data-find-item="a">
        <div data-find-step="s1"><p>needle</p><p>needle</p></div>
        <div data-find-step="s2"><p>needle</p></div>
        <p>needle</p>
      </div>
      <div data-find-item="b"><p>needle</p></div>
    `)
    const { matches } = scanChatFind({ root, query: 'needle' })
    expect(matches.map(({ itemId, stepId, occurrence }) => [itemId, stepId, occurrence])).toEqual([
      ['a', 's1', 0],
      ['a', 's1', 1],
      ['a', 's2', 0],
      ['a', null, 0],
      ['b', null, 0],
    ])
  })

  it('walks diffs-container shadow DOM content lines only', () => {
    const root = mount('<div data-find-item="d"></div>')
    const host = document.createElement('diffs-container')
    const shadow = host.attachShadow({ mode: 'open' })
    shadow.innerHTML = `
      <div data-gutter aria-hidden="true"><div data-column-number="12">12</div></div>
      <div data-content>
        <div data-line>const needle = 12</div>
        <div data-line>let foo</div>
        <div data-line>bar needle</div>
      </div>
    `
    root.querySelector('[data-find-item]')!.append(host)
    expect(scanChatFind({ root, query: 'needle' }).matches).toHaveLength(2)
    expect(scanChatFind({ root, query: '12' }).matches).toHaveLength(1)
    expect(scanChatFind({ root, query: 'foo bar' }).matches).toHaveLength(0)
    expect(scanChatFind({ root, query: '12' }).matches[0]).toMatchObject({
      kind: 'dom',
      itemId: 'd',
      occurrence: 0,
    })
  })

  it('caps matches at MAX_MATCHES and says so', () => {
    expect(MAX_MATCHES).toBe(5_000)
    const root = mount(`<div data-find-item="big"><p>${'a'.repeat(40)}</p></div>`)
    const capped = scanChatFind({ root, query: 'a', limit: 25 })
    expect(capped.matches).toHaveLength(25)
    expect(capped.capped).toBe(true)
    const exact = scanChatFind({ root, query: 'a', limit: 40 })
    expect(exact.matches).toHaveLength(40)
    expect(exact.capped).toBe(false)
  })
})

describe('foldedMatchesOf', () => {
  it('scans a thought body in a single-step run, not its header', () => {
    const item = steps('s1', thought('t1', 'Check the **needle** here'))
    expect(folded(foldedMatchesOf(item, 'needle'))).toEqual([['t1', 0]])
    expect(foldedMatchesOf(item, '  ')).toEqual([])
  })

  it('scans every step header and body in a closed multi-step run, stripping ANSI', () => {
    const item = steps(
      's2',
      thought('t1', 'Look around\nneedle here'),
      call('c1', [
        { kind: 'command', text: 'echo needle', language: 'sh', purpose: 'greet finder' },
        { kind: 'output', text: '\x1b[32mneedle\x1b[0m', failed: false },
      ]),
    )
    const found = foldedMatchesOf(item, 'needle', {}, context)
    // The thought's header is its first sentence, which has no needle; its body has one.
    expect(folded(found.filter(({ stepId }) => stepId === 't1'))).toEqual([['t1', 0]])
    // The command's body counts the command and the output, without ANSI codes.
    expect(folded(found.filter(({ stepId }) => stepId === 'c1'))).toEqual([
      ['c1', 0],
      ['c1', 1],
    ])
    expect(foldedMatchesOf(item, '32m', {}, context)).toEqual([])
    // The purpose is already in the header, so the body does not count it again.
    expect(folded(foldedMatchesOf(item, 'greet', {}, context))).toEqual([['c1', 0]])
  })

  it('scans only the body of a closed step row in an open run', () => {
    const item = steps('s3', thought('t1', 'first needle'), thought('t2', 'second needle needle'))
    const found = foldedMatchesOf(
      item,
      'needle',
      { groupClosed: false, closedSteps: new Set(['t2']) },
      context,
    )
    expect(folded(found)).toEqual([
      ['t2', 0],
      ['t2', 1],
    ])
  })

  it('scans tool call parts: code, input, edit, patch, prose, todos and pages', () => {
    const parts: ToolPart[] = [
      { kind: 'code', text: 'const needle = 1', name: 'a.ts' },
      { kind: 'input', input: { path: 'src/needle.ts', count: 2 } },
      { kind: 'edit', name: 'b.ts', before: 'one\nneedle\ntwo', after: 'one\nchanged\nthree' },
      { kind: 'patch', patch: '--- a\n+++ b\n+needle' },
      { kind: 'prose', text: 'Prose with **needle** in it' },
      { kind: 'todos', todos: [{ text: 'fix needle', status: 'open' }] },
      {
        kind: 'pages',
        pages: [
          { title: 'Needle docs', address: 'https://example.com/needle', excerpt: 'find needle' },
        ],
      },
    ]
    const item = steps('s4', call('c1', parts, { file: null }))
    const count = foldedMatchesOf(item, 'needle', {}, context).length
    // code 1, input 1, edit changed line 1, patch 1, prose 1, todo 1, pages 3
    expect(count).toBe(9)
    // Unchanged context lines of an edit are counted once (not dropped, not doubled).
    expect(foldedMatchesOf(item, 'one', {}, context)).toHaveLength(1)
    // Unified patch headers and leading diff signs are excluded.
    expect(foldedMatchesOf(item, '---', {}, context)).toEqual([])
    expect(foldedMatchesOf(item, '+++', {}, context)).toEqual([])
    expect(foldedMatchesOf(item, '+needle', {}, context)).toEqual([])
    // Markdown marks are stripped.
    expect(foldedMatchesOf(item, '**needle**', {}, context)).toEqual([])
    // Input keys are shown, so they are searched too.
    expect(foldedMatchesOf(item, 'path', {}, context)).toHaveLength(1)
  })

  it('scans a closed plan and compacted summary as stripped Markdown', () => {
    const plan: ShownItem = {
      kind: 'plan',
      id: 'p1',
      text: '# Plan\n\nUse the **needle** here.',
      approved: true,
    }
    expect(folded(foldedMatchesOf(plan, 'needle'))).toEqual([[null, 0]])
    expect(foldedMatchesOf(plan, 'needle', { planClosed: false })).toEqual([])
    expect(foldedMatchesOf(plan, '**needle**')).toEqual([])

    const compacted: ShownItem = { kind: 'compacted', id: 'k1', summary: 'A needle summary' }
    expect(folded(foldedMatchesOf(compacted, 'needle'))).toEqual([[null, 0]])
    expect(foldedMatchesOf(compacted, 'needle', { compactedClosed: false })).toEqual([])
    const empty: ShownItem = { kind: 'compacted', id: 'k2', summary: '' }
    expect(foldedMatchesOf(empty, 'needle')).toEqual([])
  })
})

describe('scanChatFind with folded content', () => {
  it('counts folded body matches after the header, and maps them onto the DOM once open', () => {
    const root = mount(`
      <div data-find-item="s1" data-testid="chat-steps" data-find-step="t1">
        <div>header needle</div>
      </div>
    `)
    const item = steps('s1', thought('t1', 'body needle needle'))
    const models = new Map<string, ShownItem>([['s1', item]])
    const closed = scanChatFind({ root, models, query: 'needle', context })
    expect(closed.matches.map(({ kind, occurrence }) => [kind, occurrence])).toEqual([
      ['dom', 0],
      ['folded', 1],
      ['folded', 2],
    ])

    const element = root.querySelector('[data-find-item]')!
    element.setAttribute('data-open', '')
    const body = document.createElement('p')
    body.textContent = 'body needle needle'
    element.append(body)
    const open = scanChatFind({ root, models, query: 'needle', context })
    expect(open.matches.map(({ kind, occurrence }) => [kind, occurrence])).toEqual([
      ['dom', 0],
      ['dom', 1],
      ['dom', 2],
    ])
    expect(open.matches.every((match) => match.kind === 'dom')).toBe(true)
  })

  it('scans closed step rows of an open multi-step run, without double counting open ones', () => {
    const root = mount(`
      <div data-find-item="s2" data-testid="chat-steps" data-open>
        <div>Ran two commands</div>
        <div data-find-step="a" data-open><div>header a needle</div><div>body a needle</div></div>
        <div data-find-step="b"><div>header b needle</div></div>
      </div>
    `)
    const item = steps('s2', thought('a', 'body a needle'), thought('b', 'body b needle needle'))
    const models = new Map<string, ShownItem>([['s2', item]])
    const scan = scanChatFind({ root, models, query: 'needle', context })
    expect(scan.matches.map(({ kind, stepId, occurrence }) => [kind, stepId, occurrence])).toEqual([
      ['dom', 'a', 0],
      ['dom', 'a', 1],
      ['dom', 'b', 0],
      ['folded', 'b', 1],
      ['folded', 'b', 2],
    ])
  })
})

describe('active match and stepping', () => {
  it('picks the first match at or below the viewport top with room for the bar, else wraps', () => {
    expect(pickInitialIndex([10, 50, 100, 200], 0)).toBe(2)
    expect(pickInitialIndex([10, 20], 0)).toBe(0)
    expect(pickInitialIndex([], 0)).toBe(-1)
    expect(pickInitialIndex([72], 0)).toBe(0)
  })

  it('keeps an overlapping match active as the query is refined', () => {
    const root = mount('<div data-find-item="a"><p>err error</p></div>')
    const before = scanChatFind({ root, query: 'err' }).matches
    expect(before).toHaveLength(2)
    const after = scanChatFind({ root, query: 'error' }).matches
    expect(after).toHaveLength(1)
    expect(keepActiveIndex(before[1]!, after)).toBe(0)
    expect(keepActiveIndex(before[0]!, after)).toBe(0)
    expect(keepActiveIndex(null, after)).toBe(-1)
  })

  it('wraps around when stepping forward and backward', () => {
    expect(stepIndex(0, 1, 3)).toBe(1)
    expect(stepIndex(2, 1, 3)).toBe(0)
    expect(stepIndex(0, -1, 3)).toBe(2)
    expect(stepIndex(-1, 1, 3)).toBe(0)
    expect(stepIndex(-1, -1, 3)).toBe(2)
    expect(stepIndex(0, 1, 0)).toBe(-1)
  })
})

describe('scroll targets', () => {
  const box = { top: 0, bottom: 100, left: 0, right: 100 }

  it('centers a range inside an inner scrollable box', () => {
    const target = innerScrollTarget(
      box,
      { top: 280, bottom: 320, left: 10, right: 60 },
      {
        scrollTop: 0,
        scrollLeft: 0,
        scrollHeight: 1_000,
        clientHeight: 100,
        scrollWidth: 100,
        clientWidth: 100,
      },
    )
    expect(target).toEqual({ scrollTop: 250, scrollLeft: 0 })

    const horizontal = innerScrollTarget(
      box,
      { top: 10, bottom: 20, left: 280, right: 320 },
      {
        scrollTop: 0,
        scrollLeft: 0,
        scrollHeight: 100,
        clientHeight: 100,
        scrollWidth: 1_000,
        clientWidth: 100,
      },
    )
    expect(horizontal).toEqual({ scrollTop: 0, scrollLeft: 250 })

    const inside = innerScrollTarget(
      box,
      { top: 40, bottom: 60, left: 40, right: 60 },
      {
        scrollTop: 0,
        scrollLeft: 0,
        scrollHeight: 1_000,
        clientHeight: 100,
        scrollWidth: 100,
        clientWidth: 100,
      },
    )
    expect(inside).toBeNull()
  })

  it('scrolls the conversation only when the range is outside the safe band', () => {
    const view = { top: 0, bottom: 800, left: 0, right: 500 }
    const scroll = { scrollTop: 0, scrollHeight: 4_000, clientHeight: 800 }
    expect(
      outerScrollTarget(view, { top: 100, bottom: 120, left: 0, right: 10 }, scroll),
    ).toBeNull()
    expect(outerScrollTarget(view, { top: 10, bottom: 30, left: 0, right: 10 }, scroll)).toBe(0)
    expect(outerScrollTarget(view, { top: 900, bottom: 920, left: 0, right: 10 }, scroll)).toBe(620)
    expect(outerScrollTarget(view, { top: 700, bottom: 790, left: 0, right: 10 }, scroll)).toBe(420)
  })

  it('never scrolls overflow-hidden containers while still scrolling overflow-auto containers', () => {
    const scroller = mount(`
      <div data-find-item="a">
        <div id="hidden" style="overflow: hidden">
          <div id="auto" style="overflow: auto">
            <span id="text">needle</span>
          </div>
        </div>
      </div>
    `)
    const hidden = scroller.querySelector<HTMLElement>('#hidden')!
    const auto = scroller.querySelector<HTMLElement>('#auto')!
    const textNode = scroller.querySelector('#text')!.firstChild as Text
    for (const container of [hidden, auto]) {
      Object.defineProperties(container, {
        scrollHeight: { value: 1_000, configurable: true },
        clientHeight: { value: 100, configurable: true },
        scrollWidth: { value: 1_000, configurable: true },
        clientWidth: { value: 100, configurable: true },
      })
      container.getBoundingClientRect = () =>
        ({ top: 0, bottom: 100, left: 0, right: 100, width: 100, height: 100 }) as DOMRect
    }
    scroller.getBoundingClientRect = () =>
      ({ top: 0, bottom: 800, left: 0, right: 500, width: 500, height: 800 }) as DOMRect
    const range = document.createRange()
    range.setStart(textNode, 0)
    range.setEnd(textNode, 6)
    range.getBoundingClientRect = () =>
      ({ top: 280, bottom: 320, left: 280, right: 320, width: 40, height: 40 }) as DOMRect

    revealRange(scroller, range, () => {}, false)
    expect(hidden.scrollTop).toBe(0)
    expect(hidden.scrollLeft).toBe(0)
    expect(auto.scrollTop).toBe(250)
    expect(auto.scrollLeft).toBe(250)
  })

  it('scopes revealMounted diff checks to the target step and accepts disabled steps', () => {
    const root = mount(`
      <div data-find-item="s1" data-open>
        <div data-find-step="other" data-open></div>
        <div data-find-step="target" data-disabled>header needle</div>
      </div>
    `)
    const emptyDiff = document.createElement('diffs-container')
    emptyDiff.attachShadow({ mode: 'open' })
    root.querySelector('[data-find-step="other"]')!.append(emptyDiff)
    expect(revealMounted(root, 's1', 'target')).toBe(true)
    expect(revealMounted(root, 's1', 'other')).toBe(false)
  })
})

const mermaidCard = (source: string, extra = ''): string =>
  `<div data-find-mermaid="" ${extra}><pre data-find-mermaid-source="" hidden aria-hidden="true">${source}</pre></div>`

describe('find in Mermaid diagrams', () => {
  it('counts matches in the hidden source of diagram cards in strict document order', () => {
    const root = mount(`
      <div data-find-item="p1">
        <p>needle before</p>
        ${mermaidCard('flowchart LR\n  A[needle] --> B[needle]')}
        <p>needle after</p>
        ${mermaidCard('flowchart LR\n  C[other] --> D')}
      </div>
      <div data-find-item="s1" data-open>
        <div data-find-step="use1" data-open>
          ${mermaidCard('flowchart LR\n  A[needle] --> B')}
        </div>
        <div hidden>${mermaidCard('flowchart LR\n  A[needle] --> B')}</div>
      </div>
    `)
    const { matches } = scanChatFind({ root, query: 'needle' })
    expect(
      matches.map(({ kind, itemId, stepId, occurrence }) => [kind, itemId, stepId, occurrence]),
    ).toEqual([
      ['dom', 'p1', null, 0],
      ['folded', 'p1', null, 1],
      ['folded', 'p1', null, 2],
      ['dom', 'p1', null, 3],
      ['folded', 's1', 'use1', 0],
    ])
  })

  it('asks only matching diagram cards to show their source, and waits for them to flip', () => {
    const root = mount(`
      <div data-find-item="p1">
        ${mermaidCard('flowchart LR\n  A[needle] --> B', 'id="one"')}
        ${mermaidCard('flowchart LR\n  C[other] --> D', 'id="two"')}
      </div>
    `)
    const [one, two] = [
      root.querySelector<HTMLElement>('#one')!,
      root.querySelector<HTMLElement>('#two')!,
    ]
    const asked = vi.fn<() => void>()
    one.addEventListener(MERMAID_REVEAL_EVENT, () => {
      asked()
      one.removeAttribute('data-find-mermaid')
    })
    two.addEventListener(MERMAID_REVEAL_EVENT, () => asked())
    expect(revealMermaidMatches(root, 'missing')).toBe(false)
    expect(asked).not.toHaveBeenCalled()
    // A plain prose item is open already, as it has no closed panel.
    expect(revealMounted(root, 'p1', null, 'needle')).toBe(true)
    expect(asked).toHaveBeenCalledTimes(1)
    expect(one.hasAttribute('data-find-mermaid')).toBe(false)
    expect(two.hasAttribute('data-find-mermaid')).toBe(true)
  })

  it('waits for a matching diagram card that has not switched yet', () => {
    const root = mount(
      `<div data-find-item="p1">${mermaidCard('flowchart LR\n  A[needle] --> B')}</div>`,
    )
    const one = root.querySelector<HTMLElement>('[data-find-mermaid]')!
    const heard = vi.fn<() => void>()
    one.addEventListener(MERMAID_REVEAL_EVENT, heard)
    expect(revealMounted(root, 'p1', null, 'needle')).toBe(false)
    expect(heard).toHaveBeenCalledTimes(1)
    one.removeAttribute('data-find-mermaid')
    expect(revealMounted(root, 'p1', null, 'needle')).toBe(true)
  })

  it('keeps waiting on a closed item', () => {
    const root = mount(`
      <div data-find-item="plan" data-closed>
        ${mermaidCard('flowchart LR\n  A[needle] --> B')}
      </div>
    `)
    expect(revealMounted(root, 'plan', null, 'needle')).toBe(false)
  })

  it('asks a pending-load Mermaid card whose source matches to stay in source view', () => {
    const root = mount(`
      <div data-find-item="plan" data-open>
        <div data-find-mermaid-pending="" id="pending">
          <pre><code>flowchart LR\n  A[needle] --> B</code></pre>
        </div>
        <div data-find-mermaid-pending="" id="other">
          <pre><code>flowchart LR\n  C[unrelated] --> D</code></pre>
        </div>
      </div>
    `)
    const pending = root.querySelector<HTMLElement>('#pending')!
    const other = root.querySelector<HTMLElement>('#other')!
    const asked = vi.fn<() => void>()
    pending.addEventListener(MERMAID_REVEAL_EVENT, () => {
      asked()
      pending.removeAttribute('data-find-mermaid-pending')
    })
    other.addEventListener(MERMAID_REVEAL_EVENT, asked)
    expect(revealMounted(root, 'plan', null, 'needle')).toBe(true)
    expect(asked).toHaveBeenCalledTimes(1)
    expect(pending.hasAttribute('data-find-mermaid-pending')).toBe(false)
    expect(other.hasAttribute('data-find-mermaid-pending')).toBe(true)
  })
})
