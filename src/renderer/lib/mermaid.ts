import { useSyncExternalStore } from 'react'
import type { DiagramType } from 'pele/lazy'
import type { Config, DOMPurify } from 'dompurify'

/** The diagram markup a render gave: its SVG, and how big it is in CSS pixels. */
export interface MermaidRender {
  svg: string
  width: number
  height: number
}

/** What draws and sanitizes diagrams, once loaded. */
export interface MermaidEngine {
  pele: typeof import('pele/lazy')
  purify: DOMPurify
}

/** The options every diagram is drawn with. */
const RENDER_OPTIONS = {
  // System faces so enlarged/downloaded SVGs never wait on or miss app webfonts.
  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif",
  fontFamilyMono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
  maxEdges: 500,
  limit: 100_000,
  links: false,
  images: false,
}

/** What is kept of the SVG pele drew: no links, remote images, scripts, styles or foreign markup. */
export const SANITIZE_CONFIG: Config = {
  USE_PROFILES: { svg: true, svgFilters: true },
  FORBID_TAGS: ['a', 'image', 'foreignObject', 'style', 'script'],
  FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset'],
}

/** How many renders happen between clearings of pele's text width cache. */
const FORGET_WIDTHS_EVERY = 500

/** The CSS variables of pele's theme, as `mermaid.css` sets them. */
const THEME_VARIABLES = [
  '--pele-bg',
  '--pele-fg',
  '--pele-fg-on-light',
  '--pele-fg-on-dark',
  '--pele-muted',
  '--pele-line',
  '--pele-surface',
  '--pele-surface-alt',
  '--pele-border',
  '--pele-accent',
  '--pele-critical',
  '--pele-series-1',
  '--pele-series-2',
  '--pele-series-3',
  '--pele-series-4',
  '--pele-series-5',
  '--pele-series-6',
  '--pele-series-7',
  '--pele-series-8',
] as const

const SVG_NS = 'http://www.w3.org/2000/svg'
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/'

/** Loads the renderer and the sanitizer, once the window first needs a diagram. */
async function loadModules(): Promise<MermaidEngine> {
  const [pele, dompurify] = await Promise.all([import('pele/lazy'), import('dompurify')])
  return { pele, purify: dompurify.default }
}

let loadEngine: () => Promise<MermaidEngine> = loadModules
let enginePromise: Promise<MermaidEngine> | null = null
let engine: MermaidEngine | null = null
const typeLoads = new Map<DiagramType, Promise<void>>()
const listeners = new Set<() => void>()
let version = 0
let renderCount = 0

function bump(): void {
  version += 1
  for (const listener of listeners) listener()
}

/** Loads the engine, clearing the cached promise where it fails so a later diagram can try again. */
function engineReady(): Promise<MermaidEngine> {
  if (enginePromise === null) {
    enginePromise = loadEngine().then(
      (loaded) => {
        engine = loaded
        bump()
        return loaded
      },
      (error: unknown) => {
        enginePromise = null
        throw error
      },
    )
  }
  return enginePromise
}

/** The type of a Mermaid source, if it names one pele knows. */
function typeOf(pele: MermaidEngine['pele'], source: string): DiagramType | null {
  try {
    return pele.detectType(source)
  } catch {
    return null
  }
}

/** Loads the chunk of a diagram type once, telling subscribers when it registered. */
function typeReady(pele: MermaidEngine['pele'], type: DiagramType): Promise<void> {
  if (pele.registered(type)) return Promise.resolve()
  let pending = typeLoads.get(type)
  if (pending === undefined) {
    pending = pele.load(type).then(
      (loaded) => {
        if (!loaded || !pele.registered(type)) {
          typeLoads.delete(type)
          throw new Error(`Mermaid diagram type "${type}" could not be loaded.`)
        }
        bump()
      },
      (error: unknown) => {
        typeLoads.delete(type)
        throw error
      },
    )
    typeLoads.set(type, pending)
  }
  return pending
}

/**
 * The Mermaid renderer of the window, as an external store: the engine and the
 * chunk of each diagram type load the first time one needs them, and every
 * diagram of a type loaded once draws at once.
 */
export const mermaidRenderer = {
  /** Tells when the engine or a diagram type became ready. */
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },

  /** A new value whenever the engine or a diagram type became ready. */
  getSnapshot(): number {
    return version
  },

  /** Whether `source` can be drawn now: its type's chunk is loaded, or it names no type to wait for. */
  ready(source: string): boolean {
    if (engine === null) return false
    const type = typeOf(engine.pele, source)
    return type === null || engine.pele.registered(type)
  },

  /** Loads the engine and the chunk of the diagram type `source` is, where they are not loaded yet. */
  async load(source: string): Promise<void> {
    const loaded = await engineReady()
    const type = typeOf(loaded.pele, source)
    if (type === null) return
    await typeReady(loaded.pele, type)
  },

  /** Draws `source` into sanitized SVG markup, its IDs prefixed by `idPrefix`. */
  render(source: string, idPrefix: string): MermaidRender {
    if (engine === null) throw new Error('The Mermaid renderer is not loaded.')
    const { pele, purify } = engine
    const drawn = pele.render(source, { ...RENDER_OPTIONS, idPrefix })
    renderCount += 1
    if (renderCount % FORGET_WIDTHS_EVERY === 0) pele.forgetTextWidths()
    const clean = purify.sanitize(drawn.svg, SANITIZE_CONFIG)
    return {
      svg: typeof clean === 'string' ? clean : String(clean),
      width: drawn.width,
      height: drawn.height,
    }
  },
}

/** Whether the renderer can draw `source` now, for a component, which draws again when that changes. */
export function useMermaidReady(source: string, enabled = true): boolean {
  return useSyncExternalStore(
    mermaidRenderer.subscribe,
    () => enabled && mermaidRenderer.ready(source),
  )
}

/**
 * Clears what the renderer loaded and swaps the module loader, for tests.
 * Pass `null` to load the real modules again.
 */
export function setMermaidLoaderForTests(loader: (() => Promise<MermaidEngine>) | null): void {
  loadEngine = loader ?? loadModules
  enginePromise = null
  engine = null
  typeLoads.clear()
  renderCount = 0
  bump()
}

/** A positive finite number, or `null`. */
function positiveNumber(value: number | undefined): number | null {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : null
}

/** A positive number in a length attribute, or `null`. */
function positive(value: string | null): number | null {
  return value === null || value.trim() === '' ? null : positiveNumber(Number(value))
}

/**
 * A diagram's SVG as a file of its own, for an `<img>`, a canvas or a saved
 * `.svg`: the theme's colors are pinned onto it, it has explicit dimensions
 * and its own background, and it is serialized as XML. `svg` is the live
 * element of a diagram shown in the window.
 */
export function standaloneMermaidSvg(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement
  const style = getComputedStyle(svg)
  for (const name of THEME_VARIABLES) {
    const value = style.getPropertyValue(name).trim()
    if (value !== '') clone.style.setProperty(name, value)
  }
  if (clone.getAttribute('xmlns') !== SVG_NS) {
    // In the namespace, so the serializer writes one declaration, not two.
    clone.setAttributeNS(XMLNS_NS, 'xmlns', SVG_NS)
  }
  const box = (clone.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map((part) => Number.parseFloat(part))
  const width = positive(clone.getAttribute('width')) ?? positiveNumber(box[2])
  const height = positive(clone.getAttribute('height')) ?? positiveNumber(box[3])
  if (width !== null) clone.setAttribute('width', String(width))
  if (height !== null) clone.setAttribute('height', String(height))
  clone.style.removeProperty('max-width')
  clone.style.removeProperty('max-height')
  clone.style.removeProperty('width')
  clone.style.removeProperty('height')

  const bodyBg = getComputedStyle(document.body).backgroundColor.trim()
  const background =
    style.getPropertyValue('--pele-bg').trim() ||
    (bodyBg !== '' && bodyBg !== 'transparent' && bodyBg !== 'rgba(0, 0, 0, 0)'
      ? bodyBg
      : '#ffffff')
  const rect = document.createElementNS(SVG_NS, 'rect')
  rect.setAttribute('width', '100%')
  rect.setAttribute('height', '100%')
  rect.setAttribute('fill', background)
  if (Number.isFinite(box[0]) && box[0] !== 0) rect.setAttribute('x', String(box[0]))
  if (Number.isFinite(box[1]) && box[1] !== 0) rect.setAttribute('y', String(box[1]))
  clone.insertBefore(rect, clone.firstChild)
  return new XMLSerializer().serializeToString(clone)
}
