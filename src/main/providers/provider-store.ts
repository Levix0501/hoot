import type { DatabaseSync } from 'node:sqlite'
import {
  cleanModelMap,
  type Agent,
  type KeyHeader,
  type ModelMap,
  type Provider,
  type ProviderCloud,
  type WireFormat,
} from '../../shared/providers'
import { CODING_TOOL_IDS, type CodingToolId } from '../../shared/tools'
import { transaction } from '../database/database'

interface ProviderRow {
  id: string
  name: string
  preset_id: string | null
  plan_id: string | null
  api_key: string
  key_header: KeyHeader
  urls: string
  models: string
  cloud: string | null
}

interface AgentRow {
  id: string
  harness: CodingToolId
  provider_id: string
  name: string | null
  enabled: number
  model: string | null
  effort: string | null
  extra_args: string
  model_map: string
  created_at: number
}

const WIRE_FORMATS: readonly WireFormat[] = ['anthropic', 'responses']

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function stringsOf(text: string): string[] {
  const value = parsed(text)
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : []
}

function urlsOf(text: string): Partial<Record<WireFormat, string>> {
  const value = parsed(text)
  if (typeof value !== 'object' || value === null) return {}
  const record = value as Record<string, unknown>
  const urls: Partial<Record<WireFormat, string>> = {}
  for (const format of WIRE_FORMATS) {
    const url = record[format]
    if (typeof url === 'string' && url !== '') urls[format] = url
  }
  return urls
}

function filled(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

/** The model map a row holds: its roles mapped to a model, those this Hoot does not know left out. */
function modelMapOf(text: string): ModelMap {
  const value = parsed(text)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return cleanModelMap(
    Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    ),
  )
}

/** The cloud a row names; `null` for none, or one this Hoot cannot read. */
function cloudOf(json: string | null): ProviderCloud | null {
  if (json === null) return null
  const value = parsed(json)
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  const region = filled(record.region)
  if (region === null) return null
  if (record.kind === 'bedrock') return { kind: 'bedrock', region }
  const project = filled(record.project)
  if (record.kind === 'vertex' && project !== null) return { kind: 'vertex', region, project }
  return null
}

function providerFromRow(row: ProviderRow): Provider {
  return {
    id: row.id,
    name: row.name,
    presetId: row.preset_id,
    planId: row.plan_id,
    apiKey: row.api_key,
    keyHeader: row.key_header,
    urls: urlsOf(row.urls),
    models: stringsOf(row.models),
    cloud: cloudOf(row.cloud),
    own: null,
  }
}

function agentFromRow(row: AgentRow): Agent | null {
  if (!CODING_TOOL_IDS.includes(row.harness)) return null
  return {
    id: row.id,
    harness: row.harness,
    providerId: row.provider_id,
    name: row.name,
    enabled: row.enabled === 1,
    model: row.model,
    effort: row.effort,
    extraArgs: stringsOf(row.extra_args),
    modelMap: modelMapOf(row.model_map),
    createdAt: row.created_at,
  }
}

/**
 * The user's providers, in the order they were made, and the agents, in the
 * user's, kept in the database; and the harnesses Hoot has found installed.
 */
export class ProviderStore {
  private readonly statements

  constructor(private readonly db: DatabaseSync) {
    this.statements = {
      providers: db.prepare(
        `SELECT id, name, preset_id, plan_id, api_key, key_header, urls, models, cloud
         FROM providers ORDER BY created_at, rowid`,
      ),
      insertProvider: db.prepare(
        `INSERT INTO providers (id, name, preset_id, plan_id, api_key, key_header, urls, models,
         cloud, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ),
      updateProvider: db.prepare(
        `UPDATE providers SET name = ?, preset_id = ?, plan_id = ?, api_key = ?, key_header = ?,
         urls = ?, models = ?, cloud = ? WHERE id = ?`,
      ),
      deleteProvider: db.prepare('DELETE FROM providers WHERE id = ?'),
      agents: db.prepare(
        `SELECT id, harness, provider_id, name, enabled, model, effort, extra_args, model_map,
         created_at FROM agents ORDER BY list_position, created_at, rowid`,
      ),
      // After all the others.
      insertAgent: db.prepare(
        `INSERT INTO agents (id, harness, provider_id, name, enabled, model, effort, extra_args,
         model_map, created_at, list_position)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, coalesce(max(list_position), -1) + 1 FROM agents`,
      ),
      updateAgent: db.prepare(
        `UPDATE agents SET harness = ?, provider_id = ?, name = ?, enabled = ?, model = ?,
         effort = ?, extra_args = ?, model_map = ? WHERE id = ?`,
      ),
      placeAgent: db.prepare('UPDATE agents SET list_position = ? WHERE id = ?'),
      deleteAgent: db.prepare('DELETE FROM agents WHERE id = ?'),
      seenHarnesses: db.prepare('SELECT id FROM seen_harnesses'),
      seeHarness: db.prepare('INSERT OR IGNORE INTO seen_harnesses (id) VALUES (?)'),
      forgetHarness: db.prepare('DELETE FROM seen_harnesses WHERE id = ?'),
    }
  }

  providers(): Provider[] {
    return (this.statements.providers.all() as unknown as ProviderRow[]).map(providerFromRow)
  }

  insertProvider(provider: Provider, createdAt: number): void {
    this.statements.insertProvider.run(
      provider.id,
      provider.name,
      provider.presetId,
      provider.planId,
      provider.apiKey,
      provider.keyHeader,
      JSON.stringify(provider.urls),
      JSON.stringify(provider.models),
      provider.cloud === null ? null : JSON.stringify(provider.cloud),
      createdAt,
    )
  }

  updateProvider(provider: Provider): void {
    this.statements.updateProvider.run(
      provider.name,
      provider.presetId,
      provider.planId,
      provider.apiKey,
      provider.keyHeader,
      JSON.stringify(provider.urls),
      JSON.stringify(provider.models),
      provider.cloud === null ? null : JSON.stringify(provider.cloud),
      provider.id,
    )
  }

  deleteProvider(id: string): void {
    this.statements.deleteProvider.run(id)
  }

  agents(): Agent[] {
    return (this.statements.agents.all() as unknown as AgentRow[]).flatMap((row) => {
      const agent = agentFromRow(row)
      return agent === null ? [] : [agent]
    })
  }

  insertAgent(agent: Agent): void {
    this.statements.insertAgent.run(
      agent.id,
      agent.harness,
      agent.providerId,
      agent.name,
      agent.enabled ? 1 : 0,
      agent.model,
      agent.effort,
      JSON.stringify(agent.extraArgs),
      JSON.stringify(agent.modelMap),
      agent.createdAt,
    )
  }

  updateAgent(agent: Agent): void {
    this.statements.updateAgent.run(
      agent.harness,
      agent.providerId,
      agent.name,
      agent.enabled ? 1 : 0,
      agent.model,
      agent.effort,
      JSON.stringify(agent.extraArgs),
      JSON.stringify(agent.modelMap),
      agent.id,
    )
  }

  /** Puts the agents in the order of `ids`, which names each of them. */
  orderAgents(ids: readonly string[]): void {
    transaction(this.db, () => {
      ids.forEach((id, position) => this.statements.placeAgent.run(position, id))
    })
  }

  deleteAgent(id: string): void {
    this.statements.deleteAgent.run(id)
  }

  /** The harnesses noted as found installed (see `seeHarness`). */
  seenHarnesses(): Set<string> {
    return new Set(this.statements.seenHarnesses.all().map((row) => String(row.id)))
  }

  seeHarness(harness: CodingToolId): void {
    this.statements.seeHarness.run(harness)
  }

  forgetHarness(harness: CodingToolId): void {
    this.statements.forgetHarness.run(harness)
  }
}
