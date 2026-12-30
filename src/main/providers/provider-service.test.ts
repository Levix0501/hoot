import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'
import { OWN_PROVIDER_IDS, type Provider, type ProvidersState } from '../../shared/providers'
import { openDatabase } from '../database/database'
import { ProviderService } from './provider-service'
import { ProviderStore } from './provider-store'

const DEEPSEEK_URL = 'https://api.deepseek.com/anthropic'

/** DeepSeek's address for Codex. */
const DEEPSEEK_RESPONSES_URL = 'https://api.deepseek.com'

let db: DatabaseSync
let ids: number

beforeEach(() => {
  db = openDatabase(':memory:')
  ids = 0
})

afterEach(() => db.close())

function service(): ProviderService {
  return new ProviderService({
    store: new ProviderStore(db),
    now: () => 1_000 + ids,
    newId: () => `id-${++ids}`,
  })
}

/** The harnesses of the agents, in their order. */
const order = (providers: ProviderService) =>
  providers.getState().agents.map(({ harness }) => harness)

const deepseek = {
  name: 'DeepSeek',
  presetId: 'deepseek',
  planId: null,
  apiKey: 'sk-deepseek',
  keyHeader: 'bearer' as const,
  urls: { anthropic: DEEPSEEK_URL },
  models: ['deepseek-flash[1m]', 'deepseek-pro'],
  cloud: null,
}

describe('ProviderService', () => {
  it('makes agents on the user’s providers they can run, and on a harness’s own models, after all others', () => {
    const providers = service()
    expect(providers.getState()).toEqual({ providers: [], agents: [] })
    const added = providers.addProvider({
      ...deepseek,
      urls: { anthropic: DEEPSEEK_URL, responses: DEEPSEEK_RESPONSES_URL },
    })
    if (!added.ok) throw new Error(added.message)
    expect(providers.getState().agents).toEqual([])
    for (const harness of ['opencode', 'claude', 'codex'] as const) {
      expect(
        providers.addAgent({ harness, providerId: added.provider.id, model: 'deepseek-pro' }),
      ).toMatchObject({ ok: true, agent: { harness, model: 'deepseek-pro', enabled: true } })
    }
    expect(
      providers.addAgent({
        harness: 'antigravity',
        providerId: OWN_PROVIDER_IDS.antigravity,
        model: null,
      }),
    ).toMatchObject({ ok: true, agent: { harness: 'antigravity', enabled: true } })
    expect(order(service())).toEqual(['opencode', 'claude', 'codex', 'antigravity'])
  })

  it('makes an agent of each harness as it is found installed, which can be deleted', () => {
    const providers = service()
    const changes: number[] = []
    providers.on('changed', (state) => changes.push(state.agents.length))
    providers.ensureAgents(['claude', 'opencode'], ['codex'])
    expect(providers.getState().agents).toMatchObject([
      { harness: 'claude', providerId: OWN_PROVIDER_IDS.claude, name: null, enabled: true },
      { harness: 'opencode', providerId: OWN_PROVIDER_IDS.opencode, name: null, enabled: true },
    ])
    providers.ensureAgents(['claude', 'opencode'], ['codex'])
    expect(changes).toEqual([2])
    // Deleted, it is not made again, nor as Hoot opens again.
    providers.removeAgent(providers.getState().agents[0]!.id)
    const reopened = service()
    reopened.ensureAgents(['claude', 'codex', 'opencode'], [])
    expect(order(reopened)).toEqual(['opencode', 'codex'])
    // Not found and not known to be gone, as without the login shell's PATH.
    reopened.ensureAgents(['codex'], [])
    reopened.ensureAgents(['claude', 'codex', 'opencode'], [])
    expect(order(reopened)).toEqual(['opencode', 'codex'])
    // Installed anew after it was gone, a harness gets one, unless it still has one.
    reopened.ensureAgents([], ['claude', 'codex', 'opencode'])
    service().ensureAgents(['claude', 'codex', 'opencode'], [])
    expect(order(service())).toEqual(['opencode', 'codex', 'claude'])
  })

  it('makes no agent of a harness that has one, turned on or not', () => {
    const insert = db.prepare(
      `INSERT INTO agents (id, harness, provider_id, name, enabled, model, effort, extra_args,
       model_map, created_at) VALUES (?, 'claude', ?, NULL, ?, NULL, NULL, '[]', '{}', 1)`,
    )
    insert.run('off', OWN_PROVIDER_IDS.claude, 0)
    const providers = service()
    providers.ensureAgents(['claude'], [])
    expect(providers.getState().agents).toMatchObject([{ id: 'off', enabled: false }])
    // Nor once it is deleted.
    providers.removeAgent('off')
    service().ensureAgents(['claude'], [])
    expect(service().getState().agents).toEqual([])
  })

  it('moves an agent to another harness and provider that go together', () => {
    const providers = service()
    providers.ensureAgents(['claude'], [])
    const { id } = providers.getState().agents[0]!
    const added = providers.addProvider(deepseek)
    if (!added.ok) throw new Error(added.message)
    const providerId = added.provider.id
    providers.updateAgent(id, { providerId, model: 'deepseek-pro' })
    expect(service().agent(id)).toMatchObject({ harness: 'claude', providerId })
    providers.updateAgent(id, { harness: 'opencode', model: 'deepseek-flash[1m]' })
    expect(service().agent(id)).toMatchObject({
      harness: 'opencode',
      providerId,
      model: 'deepseek-flash[1m]',
    })
    // DeepSeek here has no address Codex can use, and Claude Code no use for OpenCode's models.
    providers.updateAgent(id, { harness: 'codex', name: 'Mine' })
    providers.updateAgent(id, { harness: 'claude', providerId: OWN_PROVIDER_IDS.opencode })
    expect(service().agent(id)).toMatchObject({ harness: 'opencode', name: null })
    providers.updateAgent(id, { harness: 'codex', providerId: OWN_PROVIDER_IDS.codex, model: null })
    expect(service().agent(id)).toMatchObject({
      harness: 'codex',
      providerId: OWN_PROVIDER_IDS.codex,
      model: null,
    })
  })

  it('names and turns off an agent whose provider is gone', () => {
    db.exec(
      `INSERT INTO agents (id, harness, provider_id, created_at) VALUES ('lost', 'claude', 'gone', 1)`,
    )
    const providers = service()
    providers.updateAgent('lost', { name: 'Mine', enabled: false })
    expect(service().agent('lost')).toMatchObject({ name: 'Mine', enabled: false })
  })

  it('keeps the agents in the user’s order', () => {
    const providers = service()
    providers.ensureAgents(['claude', 'codex', 'opencode'], [])
    const [claude, codex, opencode] = providers.getState().agents.map(({ id }) => id)
    const changes: string[][] = []
    providers.on('changed', () => changes.push(order(providers)))
    providers.orderAgents([opencode!, claude!, codex!])
    expect(order(service())).toEqual(['opencode', 'claude', 'codex'])
    // As it is already.
    providers.orderAgents([opencode!, claude!, codex!])
    expect(changes).toHaveLength(1)
    // One made while the user was dragging, and one deleted then.
    providers.orderAgents([codex!, 'gone', codex!, opencode!])
    expect(order(service())).toEqual(['codex', 'opencode', 'claude'])
    // The next one made comes last, also after one was deleted.
    providers.removeAgent(opencode!)
    providers.ensureAgents(['pi'], [])
    expect(order(service())).toEqual(['codex', 'claude', 'pi'])
  })

  it('takes over what an earlier Hoot had in place of an order', () => {
    const insert = db.prepare(
      `INSERT INTO agents (id, harness, provider_id, enabled, created_at) VALUES (?, ?, 'p', ?, ?)`,
    )
    insert.run('codex', 'codex', 1, 1)
    insert.run('claude-off', 'claude', 0, 2)
    insert.run('claude-late', 'claude', 1, 4)
    insert.run('claude', 'claude', 1, 3)
    insert.run('pi', 'pi', 1, 5)
    const harnessOrder = ['pi', 'codex', 'claude', 'opencode', 'antigravity', 'deepseek'] as const
    const taken = (defaultAgent: string | null) => {
      service().takeEarlierOrder({ defaultAgent, harnessOrder })
      return service()
        .getState()
        .agents.map(({ id }) => id)
    }
    expect(taken('claude-late')).toEqual(['claude-late', 'pi', 'codex', 'claude-off', 'claude'])
    // New sessions did not start with one turned off or gone, but with the first by harness.
    const byHarness = ['claude', 'pi', 'codex', 'claude-off', 'claude-late']
    expect(taken('claude-off')).toEqual(byHarness)
    expect(taken('gone')).toEqual(byHarness)
    expect(taken(null)).toEqual(byHarness)
    db.exec('DELETE FROM agents')
    expect(taken('claude')).toEqual([])
  })

  it('deletes a provider agents run on, which stay to be given another', () => {
    const providers = service()
    const added = providers.addProvider(deepseek)
    if (!added.ok) throw new Error(added.message)
    const made = providers.addAgent({
      harness: 'claude',
      providerId: added.provider.id,
      model: 'deepseek-pro',
    })
    if (!made.ok) throw new Error(made.message)
    const { agent } = made
    const changed = vi.fn<(state: ProvidersState) => void>()
    providers.on('changed', changed)
    providers.removeProvider(added.provider.id)
    expect(changed.mock.calls).toEqual([[{ providers: [], agents: [agent] }]])
    expect(service().getState()).toEqual({ providers: [], agents: [agent] })
    // Gone already.
    providers.removeProvider(added.provider.id)
    expect(changed).toHaveBeenCalledTimes(1)
    providers.updateAgent(agent.id, { providerId: OWN_PROVIDER_IDS.claude, model: 'opus' })
    expect(service().agent(agent.id)).toEqual({
      ...agent,
      providerId: OWN_PROVIDER_IDS.claude,
      model: 'opus',
    })
  })

  it('changes a provider as it is asked, keeping what it is not', () => {
    const providers = service()
    const added = providers.addProvider(deepseek)
    if (!added.ok) throw new Error(added.message)
    expect(providers.updateProvider(added.provider.id, { apiKey: ' sk-new ' })).toMatchObject({
      ok: true,
      provider: { apiKey: 'sk-new', models: deepseek.models },
    })
    expect(providers.updateProvider(added.provider.id, { urls: {} })).toMatchObject({ ok: false })
    expect(providers.updateProvider('gone', { name: 'x' })).toMatchObject({ ok: false })
    expect(service().provider(added.provider.id)).toMatchObject({ apiKey: 'sk-new' })
  })

  it('refuses agents on providers that are gone or cannot run them', () => {
    const providers = service()
    expect(
      providers.addAgent({ harness: 'claude', providerId: 'gone', model: null }),
    ).toMatchObject({ ok: false })
    expect(
      providers.addAgent({ harness: 'codex', providerId: OWN_PROVIDER_IDS.claude, model: null }),
    ).toMatchObject({ ok: false })
    const added = providers.addProvider(deepseek)
    if (!added.ok) throw new Error(added.message)
    // DeepSeek here serves Claude Code alone.
    expect(
      providers.addAgent({ harness: 'codex', providerId: added.provider.id, model: null }),
    ).toMatchObject({ ok: false })
    const made = providers.addAgent({
      harness: 'claude',
      providerId: added.provider.id,
      model: null,
    })
    expect(made).toMatchObject({
      ok: true,
      agent: { harness: 'claude', name: null, enabled: true },
    })
    if (!made.ok) return
    // Its provider changes only to one it can run.
    providers.updateAgent(made.agent.id, { providerId: 'gone' })
    expect(providers.agent(made.agent.id)?.providerId).toBe(added.provider.id)
    providers.updateAgent(made.agent.id, { name: '  Plain  ', model: '  ' })
    expect(providers.agent(made.agent.id)).toMatchObject({ name: 'Plain', model: null })
  })

  it('keeps the models a Claude Code agent maps Claude Code’s roles to, as Hoot opens again', () => {
    const providers = service()
    const added = providers.addProvider(deepseek)
    if (!added.ok) throw new Error(added.message)
    const made = providers.addAgent({
      harness: 'claude',
      providerId: added.provider.id,
      model: 'deepseek-pro',
      modelMap: { haiku: ' deepseek-pro ', fable: '' },
    })
    if (!made.ok) throw new Error(made.message)
    expect(made.agent.modelMap).toEqual({ haiku: 'deepseek-pro' })
    providers.updateAgent(made.agent.id, { modelMap: { opus: 'deepseek-flash[1m]' } })
    expect(service().agent(made.agent.id)?.modelMap).toEqual({ opus: 'deepseek-flash[1m]' })
    // One made without a map has every role on its model.
    const plain = providers.addAgent({
      harness: 'claude',
      providerId: added.provider.id,
      model: null,
    })
    expect(plain.ok && plain.agent.modelMap).toEqual({})
    // One made with an effort level and arguments keeps them.
    const tuned = providers.addAgent({
      harness: 'claude',
      providerId: added.provider.id,
      model: 'deepseek-pro',
      effort: 'max',
      extraArgs: ['--verbose'],
    })
    if (!tuned.ok) throw new Error(tuned.message)
    expect(service().agent(tuned.agent.id)).toMatchObject({
      effort: 'max',
      extraArgs: ['--verbose'],
    })
    // A map this Hoot cannot read counts as none, a role it does not know as left out.
    db.prepare('UPDATE agents SET model_map = ? WHERE id = ?').run('[1]', made.agent.id)
    expect(service().agent(made.agent.id)?.modelMap).toEqual({})
    db.prepare('UPDATE agents SET model_map = ? WHERE id = ?').run(
      '{"gpt": "x", "sonnet": "deepseek-pro", "haiku": 3}',
      made.agent.id,
    )
    expect(service().agent(made.agent.id)?.modelMap).toEqual({ sonnet: 'deepseek-pro' })
  })

  it('keeps the user’s provider fields as typed, trimmed, with each model once', () => {
    const providers = service()
    const added = providers.addProvider({
      ...deepseek,
      name: '  Mine ',
      apiKey: ' sk-x ',
      urls: { anthropic: ' https://x.example/anthropic ', responses: '  ' },
      models: [' a ', 'a', '', 'b'],
    })
    expect(added).toMatchObject({
      ok: true,
      provider: {
        name: 'Mine',
        apiKey: 'sk-x',
        urls: { anthropic: 'https://x.example/anthropic' },
        models: ['a', 'b'],
      },
    })
    expect(providers.addProvider({ ...deepseek, name: ' ' })).toMatchObject({ ok: false })
    expect(providers.addProvider({ ...deepseek, urls: {} })).toMatchObject({ ok: false })
    const stored = new ProviderStore(db).providers()
    expect(stored.map((provider: Provider) => provider.name)).toEqual(['Mine'])
  })

  it('keeps the cloud Claude Code reaches a provider through, which needs no address', () => {
    const providers = service()
    const added = providers.addProvider({
      ...deepseek,
      name: 'Vertex AI',
      presetId: 'vertex',
      planId: 'global',
      apiKey: '',
      urls: {},
      cloud: { kind: 'vertex', region: ' global ', project: ' my-project ' },
    })
    expect(added).toMatchObject({
      ok: true,
      provider: {
        planId: 'global',
        cloud: { kind: 'vertex', region: 'global', project: 'my-project' },
      },
    })
    const id = added.ok ? added.provider.id : ''
    providers.updateProvider(id, {
      presetId: 'bedrock',
      planId: 'eu-west-1',
      cloud: { kind: 'bedrock', region: 'eu-west-1' },
    })
    const stored = new ProviderStore(db).providers()
    expect(stored.find((provider) => provider.id === id)).toMatchObject({
      presetId: 'bedrock',
      planId: 'eu-west-1',
      cloud: { kind: 'bedrock', region: 'eu-west-1' },
    })
    expect(stored.every((provider) => provider.id === id || provider.cloud === null)).toBe(true)
  })
})
