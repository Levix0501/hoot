import { describe, expect, it } from 'vitest'
import { parseInfoBarReport } from './info-bar'

describe('parseInfoBarReport', () => {
  it('takes a report as the plugin writes it', () => {
    const report = {
      model: 'claude-opus-5-5',
      modelLabel: 'Opus 5.5',
      effort: 'high',
      context: 26.5,
      tools: [{ name: 'Bash', target: 'pnpm check', startedAt: 1_000 }],
      todos: { text: 'Write the bar', done: 1, total: 3 },
    }
    expect(parseInfoBarReport(report)).toEqual(report)
  })

  it('takes a field of the wrong kind for unknown, and leaves out tools and todos that make no sense', () => {
    expect(
      parseInfoBarReport({
        model: 7,
        modelLabel: '',
        effort: null,
        context: '26',
        tools: [
          { name: 'Read', startedAt: 5 },
          { name: '', target: 'a', startedAt: 1 },
          { name: 'Edit', target: 'a.ts', startedAt: Number.NaN },
          'Bash',
        ],
        todos: { text: 4, done: 3, total: 2 },
      }),
    ).toEqual({
      model: null,
      modelLabel: null,
      effort: null,
      context: null,
      tools: [{ name: 'Read', target: '', startedAt: 5 }],
      todos: null,
    })
    expect(parseInfoBarReport({ todos: { text: 4, done: 0, total: 2 } })?.todos).toEqual({
      text: null,
      done: 0,
      total: 2,
    })
    expect(parseInfoBarReport({ tools: 'Bash' })?.tools).toEqual([])
  })

  it('keeps the context within 0 and 100 percent', () => {
    expect(parseInfoBarReport({ context: 130 })?.context).toBe(100)
    expect(parseInfoBarReport({ context: -2 })?.context).toBe(0)
  })

  it('takes nothing but an object', () => {
    for (const value of [null, 'report', 3, []]) expect(parseInfoBarReport(value)).toBeNull()
  })
})
