import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ANTIGRAVITY,
  CLAUDE,
  CODEX,
  DEEPSEEK,
  OPENCODE_ON_DARK,
  OPENCODE_ON_LIGHT,
  PI,
  type Mark,
} from '../src/ui/brand-marks'

const assets = path.join(import.meta.dirname, '..', '..', 'src', 'renderer', 'assets')

/** The paths of an SVG file of the desktop's, each with its fill, in their order. */
function pathsOf(file: string): { d: string; fill: string | null }[] {
  const svg = readFileSync(path.join(assets, file), 'utf8')
  return [...svg.matchAll(/<path\b([^>]*)>/g)].map(([, attributes]) => {
    const fill = /\bfill="([^"]*)"/.exec(attributes!)?.[1] ?? null
    return {
      d: /\bd="([^"]*)"/.exec(attributes!)![1]!,
      fill: fill === 'currentColor' ? null : fill,
    }
  })
}

describe("the phone's marks of the agents", () => {
  it.each<[string, Mark]>([
    ['brand-icons/claude-code.svg', CLAUDE],
    ['brand-icons/codex.svg', CODEX],
    ['brand-icons/opencode-on-light.svg', OPENCODE_ON_LIGHT],
    ['brand-icons/opencode-on-dark.svg', OPENCODE_ON_DARK],
    ['brand-icons/pi.svg', PI],
    ['provider-icons/deepseek-color.svg', DEEPSEEK],
  ])('draw the paths of %s', (file, mark) => {
    // Without opencode's mask, which lets its whole view box through.
    expect(pathsOf(file).filter(({ fill }) => fill !== 'white')).toEqual(mark.paths)
  })

  it("fill the shape that Antigravity's colors are blurred within", () => {
    expect(pathsOf('provider-icons/antigravity-color.svg')[0]!.d).toBe(ANTIGRAVITY.paths[0]!.d)
  })
})
