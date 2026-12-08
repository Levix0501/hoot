import { describe, expect, it } from 'vitest'
import type { InfoBarReport } from '../../shared/info-bar'
import {
  claudeModelName,
  contextFill,
  modelName,
  shownActivity,
  TOOL_SHOWN_AFTER_MS,
} from './info-bar'

function report(overrides: Partial<InfoBarReport> = {}): InfoBarReport {
  return {
    model: 'claude-opus-5-5',
    modelLabel: null,
    effort: null,
    context: null,
    tools: [],
    todos: null,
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

describe('shownActivity', () => {
  const now = 10_000
  const bash = { name: 'Bash', target: 'pnpm check', startedAt: now - 3_000 }
  const read = { name: 'Read', target: 'a.ts', startedAt: now - 100 }
  const todos = { text: 'Write the bar', done: 1, total: 3 }

  it('shows the tool that runs longest, or the todo list’s progress while no tool runs', () => {
    expect(shownActivity(report({ tools: [bash, read] }), now)).toEqual({
      kind: 'tool',
      tool: bash,
    })
    expect(shownActivity(report({ todos }), now)).toEqual({ kind: 'todos', todos })
    expect(shownActivity(report(), now)).toBeNull()
  })

  it('keeps the todo list’s progress over a tool that just started', () => {
    expect(shownActivity(report({ tools: [read], todos }), now)).toEqual({ kind: 'todos', todos })
    expect(
      shownActivity(report({ tools: [read], todos }), read.startedAt + TOOL_SHOWN_AFTER_MS),
    ).toEqual({ kind: 'tool', tool: read })
    expect(shownActivity(report({ tools: [read] }), now)).toEqual({ kind: 'tool', tool: read })
  })
})

describe('contextFill', () => {
  it('turns amber from 70 percent and red from 90', () => {
    expect(contextFill(69.9)).toBe('bg-foreground/45')
    expect(contextFill(70)).toBe('bg-amber-500')
    expect(contextFill(90)).toBe('bg-red-500')
  })
})
