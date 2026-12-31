import { describe, expect, it } from 'vitest'
import type { InfoBarReport } from '../../shared/info-bar'
import {
  claudeModelName,
  CONTEXT_LEVELS,
  formatFewTokens,
  formatTokens,
  infoBarContents,
  MEMORY_LEVELS,
  meterLevel,
  modelName,
} from './info-bar'

function report(overrides: Partial<InfoBarReport> = {}): InfoBarReport {
  return {
    model: 'claude-opus-5-5',
    modelLabel: null,
    effort: null,
    context: null,
    ...overrides,
  }
}

describe('claudeModelName', () => {
  it('names a Claude model as Claude Code does, and leaves any other id as it is', () => {
    expect(claudeModelName('claude-opus-5-5')).toBe('Opus 5.5')
    expect(claudeModelName('claude-sonnet-4-5-20250929')).toBe('Sonnet 4.5')
    expect(claudeModelName('claude-opus-4-20250514')).toBe('Opus 4')
    expect(claudeModelName('claude-fable-5-1[1m]')).toBe('Fable 5.1')
    expect(claudeModelName('deepseek-v4.1-flash')).toBe('deepseek-v4.1-flash')
    expect(claudeModelName('claude-3-5-sonnet-20241022')).toBe('claude-3-5-sonnet-20241022')
  })
})

describe('modelName', () => {
  it('takes the name Claude Code gives, else one from the id', () => {
    expect(modelName(report({ modelLabel: 'Opus 5.5 (1M context)' }))).toBe('Opus 5.5 (1M context)')
    expect(modelName(report())).toBe('Opus 5.5')
    expect(modelName(report({ model: null }))).toBeNull()
  })
})

describe('infoBarContents', () => {
  const GB = 1_024 ** 3
  const memory = { total: 24 * GB, used: 18 * GB }

  it('shows everything once the model and the memory are known, an empty context till the first answer', () => {
    expect(infoBarContents(report({ effort: 'high' }), memory)).toEqual({
      model: 'Opus 5.5',
      effort: 'high',
      context: { percent: 0, tokens: 0, window: null },
      memory: { percent: 75, used: 18 * GB },
    })
    const context = { percent: 16, tokens: 156_000, window: 1_000_000 }
    expect(infoBarContents(report({ context }), memory)?.context).toEqual(context)
  })

  it('shows nothing while any of it is unknown', () => {
    expect(infoBarContents(null, memory)).toBeNull()
    expect(infoBarContents(report({ model: null }), memory)).toBeNull()
    expect(infoBarContents(report(), null)).toBeNull()
    expect(infoBarContents(report(), { total: 0, used: 0 })).toBeNull()
  })
})

describe('formatTokens', () => {
  it('counts in thousands, and in millions from what would round to a thousand thousands', () => {
    expect(formatTokens(0)).toBe('0k')
    expect(formatTokens(135_700)).toBe('136k')
    expect(formatTokens(999_499)).toBe('999k')
    expect(formatTokens(999_500)).toBe('1.0M')
    expect(formatTokens(1_240_000)).toBe('1.2M')
  })
})

describe('formatFewTokens', () => {
  it('counts each, and in thousands with a tenth from one of them on', () => {
    expect([0, 650, 999].map(formatFewTokens)).toEqual(['0', '650', '999'])
    expect([1_000, 3_127, 12_340].map(formatFewTokens)).toEqual(['1.0k', '3.1k', '12.3k'])
  })
})

describe('meterLevel', () => {
  it('tells a context window high from 70 percent and full from 90', () => {
    expect(meterLevel(69.9, CONTEXT_LEVELS)).toBe('normal')
    expect(meterLevel(70, CONTEXT_LEVELS)).toBe('high')
    expect(meterLevel(90, CONTEXT_LEVELS)).toBe('full')
  })

  it('tells memory high only from 90 percent and full from 95', () => {
    expect(meterLevel(87, MEMORY_LEVELS)).toBe('normal')
    expect(meterLevel(90, MEMORY_LEVELS)).toBe('high')
    expect(meterLevel(95, MEMORY_LEVELS)).toBe('full')
  })
})
