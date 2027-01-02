import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHAT_FIND_CURRENT_HIGHLIGHT,
  CHAT_FIND_HIGHLIGHT,
  clearChatFindHighlights,
  setChatFindHighlights,
} from './chat-find-highlights'

class FakeHighlight {
  readonly ranges: Range[]
  priority = 0
  constructor(...ranges: Range[]) {
    this.ranges = ranges
  }
}

let registry: Map<string, FakeHighlight>

function range(name: string): Range {
  return { name } as unknown as Range
}

function rangesOf(name: string): string[] {
  const highlight = registry.get(name)
  return highlight === undefined
    ? []
    : highlight.ranges.map((each) => (each as unknown as { name: string }).name).toSorted()
}

beforeEach(() => {
  registry = new Map()
  vi.stubGlobal('Highlight', FakeHighlight)
  vi.stubGlobal('CSS', { highlights: registry })
})

afterEach(() => {
  clearChatFindHighlights('a')
  clearChatFindHighlights('b')
  clearChatFindHighlights('c')
  vi.unstubAllGlobals()
})

describe('chat find highlights', () => {
  it('paints the union of every session, with the active match out of the other matches', () => {
    const a1 = range('a1')
    const a2 = range('a2')
    const b1 = range('b1')
    const b2 = range('b2')
    setChatFindHighlights('a', [a1, a2], a2)
    setChatFindHighlights('b', [b1, b2], b1)

    expect(rangesOf(CHAT_FIND_HIGHLIGHT)).toEqual(['a1', 'b2'])
    expect(rangesOf(CHAT_FIND_CURRENT_HIGHLIGHT)).toEqual(['a2', 'b1'])
    expect(registry.get(CHAT_FIND_CURRENT_HIGHLIGHT)?.priority).toBe(1)
  })

  it('removes only the closed session when cleared', () => {
    const a1 = range('a1')
    const b1 = range('b1')
    setChatFindHighlights('a', [a1], null)
    setChatFindHighlights('b', [b1], null)
    clearChatFindHighlights('a')
    expect(rangesOf(CHAT_FIND_HIGHLIGHT)).toEqual(['b1'])
    expect(rangesOf(CHAT_FIND_CURRENT_HIGHLIGHT)).toEqual([])
    expect(registry.has(CHAT_FIND_CURRENT_HIGHLIGHT)).toBe(false)
    clearChatFindHighlights('b')
    expect(registry.has(CHAT_FIND_HIGHLIGHT)).toBe(false)
  })

  it('does nothing where the browser has no CSS Custom Highlight API', () => {
    vi.unstubAllGlobals()
    const only = range('only')
    expect(() => setChatFindHighlights('c', [only], only)).not.toThrow()
    expect(() => clearChatFindHighlights('c')).not.toThrow()
  })
})
