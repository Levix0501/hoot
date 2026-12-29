import { describe, expect, it } from 'vitest'
import { lowestEffortOf } from './agent-models'
import type { AgentState } from './agents'
import { ownProvider, presetById, type ModelCatalogs, type Provider } from './providers'
import type { CodingToolId } from './tools'

const deepseek: Provider = {
  id: 'p1',
  name: 'DeepSeek',
  presetId: 'deepseek',
  planId: null,
  apiKey: 'sk-deepseek',
  keyHeader: 'bearer',
  urls: { ...presetById('deepseek')!.urls },
  models: ['deepseek-pro', 'deepseek-chat'],
  cloud: null,
  own: null,
}

const catalogs: ModelCatalogs = {
  deepseek: [
    {
      id: 'deepseek-pro',
      context: 1_000_000,
      output: 384_000,
      efforts: ['none', 'low', 'high', 'max'],
    },
    { id: 'deepseek-chat', context: 1_000_000, output: 384_000, efforts: [] },
  ],
}

/** What Codex's detection read of the user's own Codex. */
const codex = {
  launchOptions: {
    models: [
      { value: 'gpt-6.2-sol', label: 'gpt-6.2-sol', efforts: ['low', 'medium', 'high'] },
      { value: 'gpt-6.2-mini', label: 'gpt-6.2-mini', efforts: [] },
    ],
    defaultEfforts: ['minimal', 'high'],
  },
} as unknown as AgentState

/** The lowest of an agent at `max` on DeepSeek. */
const lowest = (harness: CodingToolId, model: string | null) =>
  lowestEffortOf({ harness, model, effort: 'max' }, deepseek, undefined, catalogs)

/** The lowest of an agent at `high` on the user's own Codex. */
const lowestOfOwn = (model: string | null, state?: AgentState) =>
  lowestEffortOf({ harness: 'codex', model, effort: 'high' }, ownProvider('codex'), state, catalogs)

describe('lowestEffortOf', () => {
  it("is the lowest the model of a provider of the user's takes, as its harness has it", () => {
    expect(lowest('claude', 'deepseek-pro')).toBe('low')
    expect(lowest('opencode', 'deepseek-pro')).toBe('none')
    expect(lowest('deepseek', 'deepseek-pro')).toBe('low')
    // The provider's first, for an agent that names none.
    expect(lowest('claude', null)).toBe('low')
  })

  it("is the agent's own for a model that takes none, or of which that is not known", () => {
    for (const model of ['deepseek-chat', 'deepseek-next']) {
      expect(lowest('claude', model)).toBe('max')
      expect(lowest('opencode', model)).toBe('max')
    }
  })

  it("is the lowest its harness lists for one of the harness's own models", () => {
    expect(lowestOfOwn('gpt-6.2-sol', codex)).toBe('low')
    expect(lowestOfOwn(null, codex)).toBe('minimal')
    expect(lowestOfOwn('gpt-6.2-mini', codex)).toBe('high')
    // Before Hoot has read what the harness offers.
    expect(lowestOfOwn('gpt-6.2-sol')).toBe('high')
  })
})
