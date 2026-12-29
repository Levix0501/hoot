import { describe, expect, it, vi } from 'vitest'
import {
  OWN_PROVIDER_IDS,
  ownProvider,
  type Agent,
  type ModelCatalogs,
  type Provider,
} from '../../shared/providers'
import { CODING_TOOL_IDS } from '../../shared/tools'
import { writerAgent, type WriterAgents } from './writer-agent'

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

/** A provider of the user's made of no preset, which relays Anthropic's models. */
const relay: Provider = {
  ...deepseek,
  id: 'p3',
  name: 'Relay',
  presetId: null,
  urls: { anthropic: 'https://relay.example/anthropic' },
  models: ['claude-opus-9'],
}

const catalogs: ModelCatalogs = {
  deepseek: [{ id: 'deepseek-pro', context: 1_000_000, output: 384_000, efforts: ['high', 'max'] }],
  anthropic: [{ id: 'claude-opus-9', context: 1_000_000, output: 128_000, efforts: ['max'] }],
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

/** A provider of the user's that serves the Responses API, which Codex runs. */
const gateway: Provider = {
  ...deepseek,
  id: 'p4',
  name: 'Gateway',
  presetId: null,
  urls: { responses: 'https://gateway.example/v1' },
  models: ['gpt-9'],
}

const agentsOf = (...list: Agent[]): WriterAgents => ({
  agent: (id) => list.find((candidate) => candidate.id === id),
  provider: (id) =>
    [...CODING_TOOL_IDS.map(ownProvider), deepseek, cloud, relay, gateway].find(
      (provider) => provider.id === id,
    ),
})

/** Finding the agent of `id`, made of `change`, that writes issues, to call. */
const writerOf =
  (change: Partial<Agent>, id = 'a1') =>
  () =>
    writerAgent(id, agentsOf(agent(change)), catalogs)

/** The model an OpenCode agent writes issues on. */
const modelOf = (agents: WriterAgents) => {
  const found = writerAgent('a1', agents, catalogs)
  if (found.harness !== 'opencode') throw new Error(`Not OpenCode: ${found.harness}`)
  return found.model
}

describe('the agent that writes issues', () => {
  it("runs OpenCode's free models on the one they start with, or the agent's, at its effort", () => {
    expect(modelOf(agentsOf(agent({})))).toEqual({
      providerID: 'opencode',
      id: 'big-pickle',
      variant: null,
    })
    expect(modelOf(agentsOf(agent({ model: 'nemotron-free', effort: 'high' })))).toEqual({
      providerID: 'opencode',
      id: 'nemotron-free',
      variant: 'high',
    })
  })

  it("runs a provider of the user's as Hoot's configuration of OpenCode names it", () => {
    const onDeepseek = agent({ providerId: 'p1' })
    expect(modelOf(agentsOf(onDeepseek))).toEqual({
      providerID: 'hoot-p1',
      id: 'deepseek-flash',
      variant: null,
    })
    // An effort level the model takes is kept, one it does not take is left out.
    expect(modelOf(agentsOf({ ...onDeepseek, model: 'deepseek-pro', effort: 'max' }))).toEqual({
      providerID: 'hoot-p1',
      id: 'deepseek-pro',
      variant: 'max',
    })
    expect(
      modelOf(agentsOf({ ...onDeepseek, model: 'deepseek-pro', effort: 'turbo' })).variant,
    ).not.toBe('turbo')
  })

  it('runs a Claude Code agent as its sessions start, on its provider, model, effort level and model map', () => {
    expect(
      writerAgent(
        'a1',
        agentsOf(agent({ harness: 'claude', providerId: OWN_PROVIDER_IDS.claude })),
        catalogs,
      ),
    ).toEqual({
      harness: 'claude',
      agent: {
        provider: ownProvider('claude'),
        model: null,
        effort: null,
        modelMap: {},
        leavesRoles: false,
      },
    })
    const onDeepseek = agent({
      harness: 'claude',
      providerId: 'p1',
      model: 'deepseek-pro',
      effort: 'max',
      modelMap: { haiku: 'deepseek-flash[1m]' },
    })
    expect(writerAgent('a1', agentsOf(onDeepseek), catalogs)).toEqual({
      harness: 'claude',
      agent: {
        provider: deepseek,
        model: 'deepseek-pro',
        effort: 'max',
        modelMap: { haiku: 'deepseek-flash[1m]' },
        leavesRoles: false,
      },
    })
    // Claude Code reaches a cloud, which OpenCode cannot.
    expect(
      writerAgent('a1', agentsOf(agent({ harness: 'claude', providerId: 'p2' })), catalogs),
    ).toMatchObject({ harness: 'claude', agent: { provider: cloud } })
    // On a Custom provider relaying Anthropic's models, Claude Code keeps its own roles.
    expect(
      writerAgent('a1', agentsOf(agent({ harness: 'claude', providerId: 'p3' })), catalogs),
    ).toMatchObject({ harness: 'claude', agent: { provider: relay, leavesRoles: true } })
  })

  it('runs an agent of another harness as its sessions start, on its provider, model and effort level', () => {
    expect(
      writerAgent(
        'a1',
        agentsOf(
          agent({
            harness: 'codex',
            providerId: OWN_PROVIDER_IDS.codex,
            model: 'gpt-6.2-sol',
            effort: 'high',
          }),
        ),
        catalogs,
      ),
    ).toEqual({
      harness: 'codex',
      agent: { provider: ownProvider('codex'), model: 'gpt-6.2-sol', effort: 'high' },
    })
    expect(
      writerAgent('a1', agentsOf(agent({ harness: 'codex', providerId: 'p4' })), catalogs),
    ).toEqual({ harness: 'codex', agent: { provider: gateway, model: null, effort: null } })
    expect(
      writerAgent(
        'a1',
        agentsOf(agent({ harness: 'pi', providerId: 'p1', model: 'deepseek-pro', effort: 'max' })),
        catalogs,
      ),
    ).toEqual({
      harness: 'pi',
      agent: { provider: deepseek, model: 'deepseek-pro', effort: 'max' },
    })
    expect(
      writerAgent(
        'a1',
        agentsOf(agent({ harness: 'antigravity', providerId: OWN_PROVIDER_IDS.antigravity })),
        catalogs,
      ),
    ).toEqual({
      harness: 'antigravity',
      agent: { provider: ownProvider('antigravity'), model: null, effort: null },
    })
  })

  it('runs an agent at the effort level it is given in place of its own', () => {
    const onDeepseek = { providerId: 'p1', model: 'deepseek-pro', effort: 'max' }
    const effortOf = vi.fn<(own: Agent, provider: Provider) => string>(() => 'high')
    expect(
      writerAgent('a1', agentsOf(agent({ ...onDeepseek, harness: 'claude' })), catalogs, effortOf),
    ).toMatchObject({ agent: { effort: 'high' } })
    expect(effortOf).toHaveBeenCalledWith(expect.objectContaining(onDeepseek), deepseek)
    expect(writerAgent('a1', agentsOf(agent(onDeepseek)), catalogs, effortOf)).toMatchObject({
      model: { variant: 'high' },
    })
  })

  it('refuses agents that cannot write issues, in words the chat shows', () => {
    expect(writerOf({}, 'gone')).toThrow('The agent that writes issues is gone. Pick another.')
    const onOwnModels = { harness: 'deepseek', providerId: OWN_PROVIDER_IDS.deepseek } as const
    expect(writerOf(onOwnModels)).toThrow('The agent that writes issues is gone. Pick another.')
    // Codex runs a Responses address alone.
    expect(writerOf({ harness: 'codex', providerId: 'p1' })).toThrow(
      "The agent's provider is gone.",
    )
    expect(writerOf({ providerId: 'p9' })).toThrow("The agent's provider is gone.")
    // OpenCode cannot reach a cloud, nor Claude Code OpenCode's free models.
    expect(writerOf({ providerId: 'p2' })).toThrow("The agent's provider is gone.")
    expect(writerOf({ harness: 'claude' })).toThrow("The agent's provider is gone.")
  })
})
