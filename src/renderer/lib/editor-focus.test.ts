import { describe, expect, it } from 'vitest'
import { editorFocusOptions } from './editor-focus'

describe('editorFocusOptions', () => {
  it('puts the caret at the start of a file that has none yet', () => {
    expect(editorFocusOptions({})).toEqual({ preventScroll: true, lineNumber: 1 })
    expect(editorFocusOptions({ selections: [] })).toEqual({ preventScroll: true, lineNumber: 1 })
  })

  it('keeps the caret a file has', () => {
    const caret = { line: 4, character: 2 }
    expect(
      editorFocusOptions({ selections: [{ start: caret, end: caret, direction: 0 }] }),
    ).toEqual({ preventScroll: true })
  })
})
