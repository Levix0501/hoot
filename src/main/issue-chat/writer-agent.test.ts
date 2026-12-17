import { describe, expect, it } from 'vitest'
import {
  OWN_PROVIDER_IDS,
  ownProvider,
  type Agent,
  type ModelCatalogs,
  type Provider,
} from '../../shared/providers'
import { writerModel, type WriterAgents } from './writer-agent'

const deepseek: Provider = {
  id: 'p1',
  name: 'DeepSeek',
  presetId: 'deepseek',
  planId: null,
  apiKey: 'sk-deepseek',
  keyHeader: 'bearer',
  urls: { anthropic: 'https://api.deepseek.com/anthropic/' },
  models: ['deepseek-flash[1m]', 'deepseek-pro'],
  cloud: null,
  own: null,
}

/** A provider Claude Code reaches through a cloud, which OpenCode cannot run. */
const cloud: Provider = {
  ...deepseek,
  id: 'p2',
  name: 'Bedrock',
  presetId: null,
  urls: {},
  models: ['claude-x'],
  cloud: { kind: 'bedrock', region: 'us-east-1' },
}

const catalogs: ModelCatalogs = {
  deepseek: [{ id: 'deepseek-pro', context: 1_000_000, output: 384_000, efforts: ['high', 'max'] }],
}

const agent = (change: Partial<Agent>): Agent => ({
  id: 'a1',
  harness: 'opencode',
  providerId: OWN_PROVIDER_IDS.opencode,
  name: null,
  enabled: true,
  model: null,
  effort: null,
  extraArgs: [],
  modelMap: {},
  createdAt: 1,
  ...change,
})

const agentsOf = (...list: Agent[]): WriterAgents => ({
  agent: (id) => list.find((candidate) => candidate.id === id),
  provider: (id) =>
    id === OWN_PROVIDER_IDS.opencode
      ? ownProvider('opencode')
      : [deepseek, cloud].find((provider) => provider.id === id),
})

describe('the model an agent writes issues on', () => {
  it("runs OpenCode's free models on the one they start with, or the agent's, at its effort", () => {
    expect(writerModel('a1', agentsOf(agent({})), catalogs)).toEqual({
      providerID: 'opencode',
      id: 'big-pickle',
      variant: null,
    })
    expect(
      writerModel('a1', agentsOf(agent({ model: 'nemotron-free', effort: 'high' })), catalogs),
    ).toEqual({ providerID: 'opencode', id: 'nemotron-free', variant: 'high' })
  })

  it("runs a provider of the user's as Hoot's configuration of OpenCode names it", () => {
    const onDeepseek = agent({ providerId: 'p1' })
    expect(writerModel('a1', agentsOf(onDeepseek), catalogs)).toEqual({
      providerID: 'hoot-p1',
      id: 'deepseek-flash',
      variant: null,
    })
    // An effort level the model takes is kept, one it does not take is left out.
    expect(
      writerModel(
        'a1',
        agentsOf({ ...onDeepseek, model: 'deepseek-pro', effort: 'max' }),
        catalogs,
      ),
    ).toEqual({ providerID: 'hoot-p1', id: 'deepseek-pro', variant: 'max' })
    expect(
      writerModel(
        'a1',
        agentsOf({ ...onDeepseek, model: 'deepseek-pro', effort: 'turbo' }),
        catalogs,
      ).variant,
    ).not.toBe('turbo')
  })

  it('refuses agents that cannot write issues, in words the chat shows', () => {
    expect(() => writerModel('gone', agentsOf(agent({})), catalogs)).toThrow(
      'The agent that writes issues is gone. Pick another.',
    )
    expect(() => writerModel('a1', agentsOf(agent({ harness: 'claude' })), catalogs)).toThrow(
      'Only OpenCode agents write issues for now.',
    )
    expect(() => writerModel('a1', agentsOf(agent({ providerId: 'p9' })), catalogs)).toThrow(
      "The agent's provider is gone.",
    )
    expect(() => writerModel('a1', agentsOf(agent({ providerId: 'p2' })), catalogs)).toThrow(
      "The agent's provider is gone.",
    )
  })
})
