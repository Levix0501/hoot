// @vitest-environment jsdom
import DOMPurify from 'dompurify'
import * as pele from 'pele/lazy'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  mermaidRenderer,
  SANITIZE_CONFIG,
  setMermaidLoaderForTests,
  standaloneMermaidSvg,
  type MermaidEngine,
} from './mermaid'

const FLOW = 'flowchart LR\n  A[Start] --> B[End]'
const SEQUENCE = 'sequenceDiagram\n  Alice->>Bob: Hello'

beforeEach(() => {
  setMermaidLoaderForTests(null)
})

afterEach(() => {
  setMermaidLoaderForTests(null)
  document.body.innerHTML = ''
})

describe('mermaidRenderer', () => {
  it('renders valid Mermaid source into sanitized SVG with dimensions', async () => {
    const listener = vi.fn<() => void>()
    const stop = mermaidRenderer.subscribe(listener)
    expect(mermaidRenderer.ready(FLOW)).toBe(false)
    await mermaidRenderer.load(FLOW)
    expect(mermaidRenderer.ready(FLOW)).toBe(true)
    expect(listener).toHaveBeenCalled()
    const drawn = mermaidRenderer.render(FLOW, 'first')
    expect(drawn.width).toBeGreaterThan(0)
    expect(drawn.height).toBeGreaterThan(0)
    expect(drawn.svg).toContain('<svg')
    expect(drawn.svg).toContain('viewBox')
    expect(drawn.svg).toContain('Start')
    expect(drawn.svg).toContain('End')
    expect(drawn.svg).not.toContain('<script')
    stop()
  })

  it('loads only the chunk of the diagram type used', async () => {
    expect(pele.registered('sequence')).toBe(false)
    await mermaidRenderer.load(SEQUENCE)
    expect(pele.registered('sequence')).toBe(true)
    expect(mermaidRenderer.ready(SEQUENCE)).toBe(true)
    const drawn = mermaidRenderer.render(SEQUENCE, 'seq')
    expect(drawn.svg).toContain('Alice')
    expect(drawn.svg).toContain('Bob')
  })

  it('treats an unknown diagram header as ready at once and lets render throw', async () => {
    const unknown = 'not a diagram at all'
    await mermaidRenderer.load(unknown)
    expect(mermaidRenderer.ready(unknown)).toBe(true)
    expect(() => mermaidRenderer.render(unknown, 'bad')).toThrow(/No diagram type detected/)
  })

  it('throws on invalid syntax without poisoning later renders', async () => {
    await mermaidRenderer.load(FLOW)
    const broken = 'flowchart LR\n  A --> '
    expect(() => mermaidRenderer.render(broken, 'broken')).toThrow(/Parse error/)
    expect(mermaidRenderer.render(FLOW, 'good').svg).toContain('Start')
  })

  it('produces distinct IDs for different idPrefix values on identical source', async () => {
    const titled =
      'flowchart LR\n  accTitle: Shared title\n  accDescr: Shared description\n  A --> B'
    await mermaidRenderer.load(titled)
    const one = mermaidRenderer.render(titled, 'one')
    const two = mermaidRenderer.render(titled, 'two')
    expect(one.svg).toContain('id="one-title"')
    expect(one.svg).toContain('id="one-desc"')
    expect(two.svg).toContain('id="two-title"')
    expect(two.svg).toContain('id="two-desc"')
    expect(two.svg).not.toContain('one-title')
  })

  it('strips forbidden tags and attributes while keeping safe SVG', async () => {
    const dirty = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)">
      <script>alert(1)</script>
      <a href="https://evil.example"><text>link</text></a>
      <image href="https://evil.example/a.png" width="10" height="10"/>
      <foreignObject><div>bad</div></foreignObject>
      <style>text { fill: red }</style>
      <use href="#shape" xlink:href="#shape"/>
      <rect width="10" height="10"/>
    </svg>`
    const forgetTextWidths = vi.fn<() => void>()
    const fake = {
      pele: {
        detectType: () => 'flowchart',
        registered: () => true,
        load: async () => true,
        render: () => ({ svg: dirty, width: 10, height: 10 }),
        forgetTextWidths,
      },
      purify: DOMPurify,
    } as unknown as MermaidEngine
    setMermaidLoaderForTests(async () => fake)
    await mermaidRenderer.load(FLOW)
    const { svg } = mermaidRenderer.render(FLOW, 'dirty')
    const lower = svg.toLowerCase()
    expect(svg).toContain('<rect')
    expect(lower).not.toContain('<script')
    expect(lower).not.toContain('<a ')
    expect(lower).not.toContain('<a>')
    expect(lower).not.toContain('<image')
    expect(lower).not.toContain('<foreignobject')
    expect(lower).not.toContain('<style')
    expect(lower).not.toContain('href')
    expect(lower).not.toContain('onload')
    expect(SANITIZE_CONFIG.FORBID_TAGS).toContain('foreignObject')
  })

  it('disables diagram links in pele options so click directives emit no anchors', async () => {
    const linked = 'flowchart LR\n  A[Start] --> B[End]\n  click A "https://evil.example"'
    const render = vi.fn<typeof pele.render>((source, options) => {
      expect(options?.links).toBe(false)
      expect(options?.images).toBe(false)
      return pele.render(source, options)
    })
    await pele.load('flowchart')
    setMermaidLoaderForTests(async () => ({
      pele: { ...pele, render },
      purify: DOMPurify,
    }))
    await mermaidRenderer.load(linked)
    const { svg } = mermaidRenderer.render(linked, 'nolink')
    expect(render).toHaveBeenCalledTimes(1)
    expect(svg.toLowerCase()).not.toContain('<a')
    expect(svg.toLowerCase()).not.toContain('evil.example')
    expect(svg).toContain('Start')
  })

  it('clears the text width cache every 500 renders', async () => {
    const forgetTextWidths = vi.fn<() => void>()
    const fake = {
      pele: {
        detectType: () => 'flowchart',
        registered: () => true,
        load: async () => true,
        render: () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', width: 1, height: 1 }),
        forgetTextWidths,
      },
      purify: DOMPurify,
    } as unknown as MermaidEngine
    setMermaidLoaderForTests(async () => fake)
    await mermaidRenderer.load(FLOW)
    for (let count = 0; count < 499; count += 1) mermaidRenderer.render(FLOW, 'many')
    expect(forgetTextWidths).not.toHaveBeenCalled()
    mermaidRenderer.render(FLOW, 'many')
    expect(forgetTextWidths).toHaveBeenCalledTimes(1)
  })

  it('falls back to source when the engine loader fails, and can try again', async () => {
    const failing = vi.fn<() => Promise<MermaidEngine>>(async () => {
      throw new Error('offline')
    })
    setMermaidLoaderForTests(failing)
    await expect(mermaidRenderer.load(FLOW)).rejects.toThrow('offline')
    expect(mermaidRenderer.ready(FLOW)).toBe(false)
    setMermaidLoaderForTests(null)
    await mermaidRenderer.load(FLOW)
    expect(mermaidRenderer.ready(FLOW)).toBe(true)
    expect(failing).toHaveBeenCalledTimes(1)
  })
})

/** Parses a serialized SVG as XML, which fails on HTML-only markup or duplicate attributes. */
function parseXml(svg: string): Element {
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(parsed.querySelector('parsererror')).toBeNull()
  return parsed.documentElement
}

describe('standaloneMermaidSvg', () => {
  const SVG_NS = 'http://www.w3.org/2000/svg'

  function liveSvg(
    attributes: Record<string, string>,
    theme: Record<string, string>,
  ): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, 'svg')
    svg.setAttribute('class', 'pele pele-flowchart')
    for (const [name, value] of Object.entries(attributes)) svg.setAttribute(name, value)
    svg.style.maxWidth = '100%'
    svg.style.maxHeight = '20rem'
    svg.style.height = 'auto'
    for (const [name, value] of Object.entries(theme)) svg.style.setProperty(name, value)
    const node = document.createElementNS(SVG_NS, 'g')
    svg.append(node)
    document.body.append(svg)
    return svg
  }

  it('pins theme variables, adds xmlns, explicit size and a background rect, and parses as XML', () => {
    const svg = liveSvg(
      { viewBox: '10 20 100 50' },
      {
        '--pele-bg': '#fafafa',
        '--pele-fg': '#1f1f1f',
        '--pele-accent': 'rgb(0, 128, 128)',
        '--pele-series-8': 'rgb(8, 8, 8)',
      },
    )
    const xml = standaloneMermaidSvg(svg)
    expect(xml).toContain('xmlns="http://www.w3.org/2000/svg"')
    const root = parseXml(xml)
    expect(root.getAttribute('width')).toBe('100')
    expect(root.getAttribute('height')).toBe('50')
    expect(root.getAttribute('style')).toContain('--pele-bg: #fafafa')
    expect(root.getAttribute('style')).toContain('--pele-fg: #1f1f1f')
    expect(root.getAttribute('style')).toContain('--pele-accent: rgb(0, 128, 128)')
    expect(root.getAttribute('style')).toContain('--pele-series-8: rgb(8, 8, 8)')
    expect(root.getAttribute('style')).not.toContain('max-width')
    expect(root.getAttribute('style')).not.toContain('max-height')
    expect(root.getAttribute('style')).not.toContain('height: auto')
    const first = root.firstElementChild!
    expect(first.tagName).toBe('rect')
    expect(first.getAttribute('width')).toBe('100%')
    expect(first.getAttribute('height')).toBe('100%')
    expect(first.getAttribute('fill')).toBe('#fafafa')
    expect(first.getAttribute('x')).toBe('10')
    expect(first.getAttribute('y')).toBe('20')
    // The live element is left as it was.
    expect(svg.getAttribute('width')).toBeNull()
    expect(svg.firstElementChild?.tagName).toBe('g')
  })

  it('keeps explicit positive width and height attributes', () => {
    const svg = liveSvg(
      { viewBox: '0 0 395 88', width: '395', height: '88' },
      { '--pele-bg': '#111' },
    )
    const root = parseXml(standaloneMermaidSvg(svg))
    expect(root.getAttribute('width')).toBe('395')
    expect(root.getAttribute('height')).toBe('88')
    const first = root.firstElementChild!
    expect(first.tagName).toBe('rect')
    expect(first.hasAttribute('x')).toBe(false)
    expect(first.hasAttribute('y')).toBe(false)
  })

  it('falls back to the body background when no theme background is set, or white if unset', () => {
    document.body.style.backgroundColor = 'rgb(1, 2, 3)'
    const svg = liveSvg({ viewBox: '0 0 10 10' }, {})
    const root = parseXml(standaloneMermaidSvg(svg))
    expect(root.firstElementChild!.getAttribute('fill')).toBe('rgb(1, 2, 3)')

    document.body.style.backgroundColor = ''
    const plain = liveSvg({ viewBox: '0 0 10 10' }, {})
    expect(parseXml(standaloneMermaidSvg(plain)).firstElementChild!.getAttribute('fill')).toBe(
      '#ffffff',
    )
  })
})
