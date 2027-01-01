import { describe, expect, it } from 'vitest'
import { hootModelOf, lowestEffortOf } from './agent-models'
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

describe('hootModelOf', () => {
  it('maps reported runtime model refs to Hoot providerId and model', () => {
    expect(hootModelOf('claude', { provider: null, id: 'claude-sonnet-4-6' }, 'p1')).toEqual({
      providerId: 'p1',
      model: 'claude-sonnet-4-6',
    })
    expect(hootModelOf('claude', { provider: null, id: 'opus' }, null)).toEqual({
      providerId: 'claude-subscription',
      model: 'opus',
    })
    expect(hootModelOf('codex', { provider: null, id: 'gpt-5.4' }, null)).toEqual({
      providerId: 'chatgpt-subscription',
      model: 'gpt-5.4',
    })
    expect(hootModelOf('codex', { provider: null, id: 'deepseek-pro' }, 'p1')).toEqual({
      providerId: 'p1',
      model: 'deepseek-pro',
    })
    expect(hootModelOf('opencode', { provider: 'hoot-p1', id: 'deepseek-pro' }, null)).toEqual({
      providerId: 'p1',
      model: 'deepseek-pro',
    })
    expect(hootModelOf('opencode', { provider: 'opencode', id: 'big-pickle' }, null)).toEqual({
      providerId: 'opencode-free',
      model: 'big-pickle',
    })
    expect(hootModelOf('opencode', { provider: 'anthropic', id: 'claude-opus-4-6' }, null)).toEqual(
      {
        providerId: null,
        model: 'claude-opus-4-6',
      },
    )
    expect(hootModelOf('pi', { provider: 'hoot-p1', id: 'deepseek-pro' }, null)).toEqual({
      providerId: 'p1',
      model: 'deepseek-pro',
    })
    expect(hootModelOf('pi', { provider: 'openai', id: 'gpt-5' }, null)).toEqual({
      providerId: 'pi-providers',
      model: 'openai/gpt-5',
    })
    expect(
      hootModelOf('deepseek', { provider: 'deepseek-official', id: 'deepseek-chat' }, null),
    ).toEqual({
      providerId: 'deepseek-account',
      model: 'deepseek-chat',
    })
    expect(hootModelOf('deepseek', { provider: 'other-route', id: 'deepseek-chat' }, null)).toEqual(
      {
        providerId: 'deepseek-account',
        model: 'other-route/deepseek-chat',
      },
    )
    expect(
      hootModelOf('deepseek', { provider: 'deepseek-account', id: 'deepseek-pro' }, 'p1'),
    ).toEqual({
      providerId: 'deepseek-account',
      model: 'deepseek-pro',
    })
    expect(hootModelOf('deepseek', { provider: 'hoot-p1', id: 'deepseek-pro' }, 'p1')).toEqual({
      providerId: 'p1',
      model: 'deepseek-pro',
    })
    expect(hootModelOf('grok', { provider: null, id: 'grok-4.5' }, null)).toEqual({
      providerId: 'grok-account',
      model: 'grok-4.5',
    })
    // On a provider of the user's, Grok Build knows the model by the key Hoot gives it.
    expect(hootModelOf('grok', { provider: 'hoot-p1', id: 'hoot-claude-x' }, 'p1')).toEqual({
      providerId: 'p1',
      model: 'claude-x',
    })
    expect(hootModelOf('grok', { provider: 'hoot-p1', id: 'claude-x' }, 'p1')).toEqual({
      providerId: 'p1',
      model: 'claude-x',
    })
  })
})
