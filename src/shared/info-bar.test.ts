import { describe, expect, it } from 'vitest'
import { parseInfoBarReport } from './info-bar'

describe('parseInfoBarReport', () => {
  it('takes a report as the plugin writes it', () => {
    const report = {
      model: 'claude-opus-5-5',
      modelLabel: 'Opus 5.5',
      effort: 'high',
      context: { percent: 26.5, tokens: 106_000, window: 400_000 },
    }
    expect(parseInfoBarReport(report)).toEqual(report)
  })

  it('takes a field of the wrong kind for unknown', () => {
    expect(
      parseInfoBarReport({ model: 7, modelLabel: '', effort: null, context: { percent: '26' } }),
    ).toEqual({ model: null, modelLabel: null, effort: null, context: null })
    for (const context of [26, { percent: 26 }, { percent: 26, tokens: -1 }, { tokens: 5 }]) {
      expect(parseInfoBarReport({ context })?.context).toBeNull()
    }
    expect(parseInfoBarReport({ context: { percent: Number.NaN, tokens: 5 } })?.context).toBeNull()
    // How much of a window that is can be left out, as by a plugin of an earlier Hoot.
    for (const window of [undefined, '400k', 0.5]) {
      const context = { percent: 26, tokens: 5, window }
      expect(parseInfoBarReport({ context })?.context).toEqual({ ...context, window: null })
    }
  })

  it('keeps the context within 0 and 100 percent', () => {
    expect(parseInfoBarReport({ context: { percent: 130, tokens: 520_000 } })?.context).toEqual({
      percent: 100,
      tokens: 520_000,
      window: null,
    })
    expect(parseInfoBarReport({ context: { percent: -2, tokens: 0 } })?.context?.percent).toBe(0)
  })

  it('takes nothing but an object', () => {
    for (const value of [null, 'report', 3, []]) expect(parseInfoBarReport(value)).toBeNull()
  })
})
