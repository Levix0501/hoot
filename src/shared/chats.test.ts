import { describe, expect, it } from 'vitest'
import type { ToolsState } from './ipc'
import {
  agentsChecking,
  chatAgent,
  chatName,
  firstDetectionRunning,
  namingAgent,
  usableChatAgents,
} from './chats'
import { OWN_PROVIDER_IDS, type Agent, type ProvidersState } from './providers'

const HARNESSES = ['claude', 'codex', 'opencode', 'deepseek'] as const

type Harness = (typeof HARNESSES)[number]

/** The tools state once a detection has found these harnesses, each new enough unless `versions` says otherwise. */
function tools(
  available: readonly Harness[],
  versions: Partial<Record<Harness, string>> = {},
): ToolsState {
  return {
    detecting: false,
    tools: HARNESSES.map((id) => ({
      id,
      available: available.includes(id),
      path: available.includes(id) ? `/bin/${id}` : null,
      version: available.includes(id) ? (versions[id] ?? null) : null,
    })),
    error: null,
  }
}

function agent(id: string, harness: Agent['harness'], change: Partial<Agent> = {}): Agent {
  return {
    id,
    harness,
    providerId: OWN_PROVIDER_IDS[harness],
    name: null,
    enabled: true,
    model: null,
    effort: null,
    extraArgs: [],
    modelMap: {},
    createdAt: 1,
    ...change,
  }
}

/** An agent of each harness on its own models, which the user put in the order Claude Code, Codex, OpenCode. */
const providers: ProvidersState = {
  providers: [],
  agents: [
    agent('claude', 'claude', { createdAt: 2 }),
    agent('codex', 'codex', { createdAt: 1 }),
    agent('opencode', 'opencode', { createdAt: 3 }),
  ],
}

/** The same, in another order. */
const inOrder = (...ids: string[]): ProvidersState => ({
  ...providers,
  agents: ids.map((id) => providers.agents.find((entry) => entry.id === id)!),
})

/** The id of the agent a new chat uses. */
function chatAgentId(...args: Parameters<typeof chatAgent>): string | null {
  return chatAgent(...args)?.id ?? null
}

describe('chats', () => {
  it('names a chat as a session: the name the user gave, else the title, else the agent', () => {
    expect(chatName({ toolId: 'claude', title: '✳ Fix the login', customName: null })).toBe(
      'Fix the login',
    )
    expect(chatName({ toolId: 'codex', title: 'Fix the login', customName: 'Login' })).toBe('Login')
    expect(chatName({ toolId: 'opencode', title: '', customName: null })).toBe('OpenCode')
  })

  it('knows which agents a chat can use: of installed harnesses, turned on, in the user’s order', () => {
    const ids = (state: ToolsState, of = providers) =>
      usableChatAgents(state, of).map((entry) => entry.id)
    expect(ids(tools(['claude', 'codex', 'opencode']))).toEqual(['claude', 'codex', 'opencode'])
    expect(ids(tools(['codex', 'opencode']))).toEqual(['codex', 'opencode'])
    const off = {
      ...providers,
      agents: providers.agents.map((entry) =>
        entry.id === 'codex' ? { ...entry, enabled: false } : entry,
      ),
    }
    expect(ids(tools(['claude', 'codex', 'opencode']), off)).toEqual(['claude', 'opencode'])
    // Those of a harness older than the oldest version Hoot works with wait for it to be updated.
    expect(ids(tools(['claude', 'codex', 'opencode'], { opencode: '2.0.32' }))).toEqual([
      'claude',
      'codex',
    ])
    expect(ids({ detecting: true, tools: [], error: null })).toEqual([])
    expect(usableChatAgents(tools(['claude']), null)).toEqual([])
    expect(
      ids(tools(['claude', 'codex', 'opencode']), inOrder('opencode', 'codex', 'claude')),
    ).toEqual(['opencode', 'codex', 'claude'])
  })

  it('uses the first agent that can be used, unless one that can is asked for', () => {
    expect(chatAgentId(tools(['claude', 'codex']), providers)).toBe('claude')
    expect(chatAgentId(tools(['claude', 'codex']), inOrder('opencode', 'codex', 'claude'))).toBe(
      'codex',
    )
    expect(chatAgentId(tools([]), providers)).toBeNull()
    expect(chatAgentId(tools(['codex', 'opencode']), providers, 'opencode')).toBe('opencode')
    // One asked for that cannot be used falls back to what can.
    expect(chatAgentId(tools(['codex']), providers, 'opencode')).toBe('codex')
  })

  it('names a task by an agent that can, whatever a chat would use', () => {
    const withDeepSeek = {
      ...providers,
      agents: [agent('deepseek', 'deepseek'), ...providers.agents],
    }
    const both = tools(['codex', 'deepseek'])
    expect(chatAgentId(both, withDeepSeek)).toBe('deepseek')
    expect(namingAgent(both, withDeepSeek)?.id).toBe('codex')
    expect(namingAgent(both, withDeepSeek, 'deepseek')?.id).toBe('codex')
    expect(namingAgent(tools(['deepseek']), withDeepSeek)).toBeNull()
  })

  it('checks for the agents until the window has them', () => {
    expect(agentsChecking(tools(['claude']), providers)).toBe(false)
    expect(agentsChecking(tools(['claude']), null)).toBe(true)
    expect(agentsChecking({ detecting: true, tools: [], error: null }, providers)).toBe(true)
  })

  it('waits for the first detection alone, while a later one leaves the last results', () => {
    expect(firstDetectionRunning({ detecting: true, tools: [], error: null })).toBe(true)
    const found = tools(['codex'])
    expect(firstDetectionRunning({ ...found, detecting: true })).toBe(false)
    expect(firstDetectionRunning(found)).toBe(false)
    expect(firstDetectionRunning({ detecting: false, tools: [], error: null })).toBe(false)
  })
})
