import fs from 'node:fs/promises'
import path from 'node:path'
import {
  bareModel,
  catalogModelOf,
  grokEffortsOf,
  grokModelKey,
  providerFormat,
  trimUrl,
  type ModelCatalogs,
  type Provider,
} from '../../shared/providers'
import { removeEnvVariable, setEnvVariable, type Env } from '../env/env'

/** The variable that holds the key of the user's provider for Grok Build. */
export const GROK_KEY_ENV = 'HOOT_PROVIDER_KEY'

/** The xAI API key variables stripped when running a session on a provider of the user's. */
const XAI_KEY_ENVS = ['XAI_API_KEY', 'GROK_CODE_XAI_API_KEY'] as const

/** The folder variable Grok Build reads where it keeps its files from. */
const GROK_HOME_ENV = 'GROK_HOME'

/** The variable Grok Build reads settings from its environment, as JSON. */
const GROK_CONFIG_ENV = 'GROK_CONFIG'

/** What Grok Build's provider of the user's is called in its configuration. */
export const GROK_PROVIDER_ID = 'hoot'

/**
 * The entries of the user's Grok Build folder that a session of a provider
 * of the user's sees through links: sessions, settings of tools, and the
 * like. Sign-ins, tokens and lock files are left out, so that a session of a
 * provider of the user's asks for no account and takes no lock of the user's.
 */
export const GROK_MIRROR_LINKED = [
  'sessions',
  'memory-v2',
  'skills',
  'plugins',
  'agents',
  'hooks',
  'rules',
  'personas',
  'workflows',
  'pager.toml',
  'trusted_folders.toml',
  'keybindings.toml',
  'sandbox.toml',
  'requirements.toml',
  'mcp_credentials.json',
] as const

/** The rules by which paths are written on `platform`. */
function pathRules(platform: NodeJS.Platform): path.PlatformPath {
  return platform === 'win32' ? path.win32 : path.posix
}

/** Where Grok Build keeps its files for the user: `$GROK_HOME` where absolute, else `~/.grok`. */
export function grokHomeOf(
  home: string,
  env: Env,
  platform: NodeJS.Platform = process.platform,
): string {
  const paths = pathRules(platform)
  const configured = Object.entries(env).find(([name]) =>
    platform === 'win32' ? name.toUpperCase() === GROK_HOME_ENV : name === GROK_HOME_ENV,
  )?.[1]
  return configured && paths.isAbsolute(configured) ? configured : paths.join(home, '.grok')
}

/** A string as TOML writes it, in double quotes. */
function tomlString(text: string): string {
  return JSON.stringify(text)
}

/** A TOML key: as it is where it is a bare key, else in quotes. */
export function tomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : tomlString(key)
}

/** An inline table of TOML, strings as their values. */
function tomlStrings(values: Readonly<Record<string, string>>): string {
  return `{ ${Object.entries(values)
    .map(([key, value]) => `${tomlString(key)} = ${tomlString(value)}`)
    .join(', ')} }`
}

/** How a provider of the user's is reached, as Grok Build's configuration names it. */
export interface GrokProviderSettings {
  baseUrl: string
  apiBackend: 'messages' | 'responses'
  headers: Record<string, string>
  envHeaders: Record<string, string>
}

/**
 * Where and how Grok Build reaches a provider of the user's: at its
 * Anthropic-compatible address, with `/v1` at its end, as its `messages`
 * backend, and with Anthropic's version header; else at its Responses address
 * as its `responses` backend. A provider that takes its key in `x-api-key`
 * is told the variable of the session's key for it. `null` where the
 * provider serves neither.
 */
export function grokProviderSettings(provider: Provider): GrokProviderSettings | null {
  const format = providerFormat(provider, 'grok')
  if (format === null) return null
  const raw = trimUrl(provider.urls[format] ?? '')
  if (raw === '') return null
  const envHeaders: Record<string, string> =
    provider.keyHeader === 'x-api-key' ? { 'x-api-key': GROK_KEY_ENV } : {}
  if (format === 'anthropic') {
    return {
      baseUrl: raw.endsWith('/v1') ? raw : `${raw}/v1`,
      apiBackend: 'messages',
      headers: { 'anthropic-version': '2023-06-01' },
      envHeaders,
    }
  }
  return { baseUrl: raw, apiBackend: 'responses', headers: {}, envHeaders }
}

/**
 * The `config.toml` of a Grok Build session of a provider of the user's: the
 * user's own configuration as it is, and after it the provider, as
 * `[model_providers.hoot]`, and a `[model.<key>]` table for each model of the
 * provider that Hoot offers, by the key `grokModelKey` gives it, with the
 * effort levels models.dev lists for it. `null` where the provider serves
 * neither format Grok Build speaks.
 */
export function grokConfigToml(options: {
  provider: Provider
  models: readonly string[]
  catalogs: ModelCatalogs
  existing?: string | null
}): string | null {
  const { provider, catalogs } = options
  const settings = grokProviderSettings(provider)
  if (settings === null) return null
  const existing = (options.existing ?? '').replaceAll('\r\n', '\n')
  const lines: string[] = existing.trim() === '' ? [] : [existing.trimEnd(), '']
  lines.push(`[model_providers.${GROK_PROVIDER_ID}]`)
  lines.push(`base_url = ${tomlString(settings.baseUrl)}`)
  lines.push(`api_backend = ${tomlString(settings.apiBackend)}`)
  lines.push(`env_key = ${tomlString(GROK_KEY_ENV)}`)
  if (Object.keys(settings.headers).length > 0) {
    lines.push(`extra_headers = ${tomlStrings(settings.headers)}`)
  }
  if (Object.keys(settings.envHeaders).length > 0) {
    lines.push(`env_http_headers = ${tomlStrings(settings.envHeaders)}`)
  }
  const seen = new Set<string>()
  for (const raw of options.models) {
    const id = bareModel(raw)
    const key = grokModelKey(id)
    if (seen.has(key)) continue
    seen.add(key)
    const listed = catalogModelOf(catalogs, 'grok', provider, id)
    lines.push('')
    lines.push(`[model.${tomlKey(key)}]`)
    lines.push(`model = ${tomlString(id)}`)
    lines.push(`name = ${tomlString(id)}`)
    lines.push(`model_provider = ${tomlString(GROK_PROVIDER_ID)}`)
    if (typeof listed?.context === 'number' && listed.context > 0) {
      lines.push(`context_window = ${listed.context}`)
    }
    const efforts = grokEffortsOf(listed)
    if (efforts.length > 0) {
      lines.push(`reasoning_efforts = [${efforts.map(tomlString).join(', ')}]`)
    }
  }
  return `${lines.join('\n')}\n`
}

/** The current settings of Grok Build from its environment, or none where it has none that is JSON. */
function grokConfigOf(env: Env, platform: NodeJS.Platform): Record<string, unknown> {
  const key = Object.keys(env).find((name) =>
    platform === 'win32' ? name.toUpperCase() === GROK_CONFIG_ENV : name === GROK_CONFIG_ENV,
  )
  const text = key === undefined ? '' : (env[key] ?? '')
  if (text.trim() === '') return {}
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

/** A section of a JSON object, or a new one. */
function sectionOf(parent: Record<string, unknown>, name: string): Record<string, unknown> {
  const value = parent[name]
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {}
}

/**
 * The settings Hoot gives Grok Build in `GROK_CONFIG`, merged with those the
 * environment has in it already: the default model of sessions and of
 * conversation summaries, its own updater off, and the folders of skills
 * Hoot gives the session, after any the user has.
 */
export function buildGrokConfigEnv(options: {
  defaultModelKey: string | null
  disableAutoUpdate: boolean
  skillDirs?: readonly string[]
  existing?: Env | null
  platform?: NodeJS.Platform
}): { GROK_CONFIG: string } {
  const existing = options.existing ?? null
  const config =
    existing === null ? {} : grokConfigOf(existing, options.platform ?? process.platform)
  if (options.defaultModelKey !== null) {
    config.models = {
      ...sectionOf(config, 'models'),
      default: options.defaultModelKey,
      session_summary: options.defaultModelKey,
    }
  }
  if (options.disableAutoUpdate) {
    config.cli = {
      ...sectionOf(config, 'cli'),
      auto_update: false,
    }
  }
  if (options.skillDirs !== undefined && options.skillDirs.length > 0) {
    const skills = sectionOf(config, 'skills')
    const before = Array.isArray(skills.paths)
      ? skills.paths.filter((value): value is string => typeof value === 'string')
      : []
    skills.paths = [...new Set([...before, ...options.skillDirs])]
    config.skills = skills
  }
  return { GROK_CONFIG: JSON.stringify(config) }
}

/** What Hoot makes for a Grok Build session of a provider of the user's. */
export interface GrokHome {
  /** The folder of the session's own, where Grok Build keeps its files. */
  grokHome: string
  /** The session's environment, with the folder, the settings and the key. */
  env: Env
  /** The key of the model the session starts at; `null` where the provider offers none. */
  defaultModelKey: string | null
  /** Each model's id by the key Grok Build knows it by. */
  modelIdByKey: Record<string, string>
  /** Each model's key by its id as Hoot names it. */
  keyByModelId: Record<string, string>
  /** The folder of the session's own, which its cleanup removes. */
  cleanupDir: string
}

/** Makes `link` a link to `target`; a file that cannot be linked is copied there instead. */
async function linkEntry(
  target: string,
  link: string,
  isDirectory: boolean,
  platform: NodeJS.Platform,
): Promise<void> {
  try {
    await fs.symlink(target, link, platform === 'win32' && isDirectory ? 'junction' : undefined)
  } catch {
    if (!isDirectory) await fs.copyFile(target, link)
  }
}

/**
 * Makes the folder of a Grok Build session of a provider of the user's: a
 * mirror of the user's Grok Build folder with links to their sessions,
 * skills and settings, but none of their sign-ins or locks, and a
 * configuration of Hoot's provider (see `grokConfigToml`), and the
 * environment that has Grok Build read it, with the key in `HOOT_PROVIDER_KEY`
 * and `GROK_CONFIG` naming the default model, its updater off and Hoot's
 * skills folders. `null` where the provider serves neither format Grok Build
 * speaks.
 */
export async function prepareGrokHome(options: {
  /** The user's home folder. */
  home: string
  /** The environment the session runs with, whose `GROK_HOME` and `GROK_CONFIG` it keeps. */
  env: Env
  /** The folder Hoot keeps the settings of its sessions in. */
  folder: string
  /** The session, whose folder this is. */
  sessionId: string
  provider: Provider
  /** The models Hoot offers on the provider, by its ids. */
  models: readonly string[]
  /** The model the session starts at, by its id; `null` for the first offered. */
  model: string | null
  catalogs: ModelCatalogs
  /** The folders of the skills Hoot gives the session (see `GivenSkills`). */
  skills?: readonly string[]
  /** Whether Grok Build's own updater is off; `true` by default. */
  disableAutoUpdate?: boolean
  platform?: NodeJS.Platform
}): Promise<GrokHome | null> {
  const platform = options.platform ?? process.platform
  const paths = pathRules(platform)
  const userIds = [...new Set(options.models.map(bareModel))]
  const providerToml = grokConfigToml({
    provider: options.provider,
    models: userIds,
    catalogs: options.catalogs,
  })
  if (providerToml === null) return null
  const userHome = grokHomeOf(options.home, options.env, platform)
  const userConfig = await fs
    .readFile(paths.join(userHome, 'config.toml'), 'utf8')
    .catch(() => null)
  const configToml = grokConfigToml({
    provider: options.provider,
    models: userIds,
    catalogs: options.catalogs,
    existing: userConfig,
  })!
  const grokHome = paths.join(options.folder, `${options.sessionId}.grok-home`)
  await fs.mkdir(grokHome, { recursive: true, mode: 0o700 })
  for (const name of GROK_MIRROR_LINKED) {
    const target = paths.join(userHome, name)
    const stats = await fs.stat(target).catch(() => null)
    if (stats === null) continue
    await linkEntry(target, paths.join(grokHome, name), stats.isDirectory(), platform)
  }
  await fs.writeFile(paths.join(grokHome, 'config.toml'), configToml, { mode: 0o600 })

  const keyByModelId: Record<string, string> = {}
  const modelIdByKey: Record<string, string> = {}
  for (const id of userIds) {
    const key = grokModelKey(id)
    keyByModelId[id] = key
    modelIdByKey[key] = id
  }
  const wanted = options.model === null ? null : bareModel(options.model)
  const picked =
    wanted !== null && keyByModelId[wanted] !== undefined ? wanted : (userIds[0] ?? null)
  const defaultModelKey = picked === null ? null : keyByModelId[picked]!

  const skillDirs =
    options.skills === undefined || options.skills.length === 0
      ? []
      : [...new Set(options.skills.map((skill) => path.dirname(skill)))]
  const env: Env = { ...options.env }
  for (const name of XAI_KEY_ENVS) removeEnvVariable(env, name, platform)
  setEnvVariable(env, GROK_HOME_ENV, grokHome, platform)
  setEnvVariable(env, GROK_KEY_ENV, options.provider.apiKey, platform)
  const config = buildGrokConfigEnv({
    defaultModelKey,
    disableAutoUpdate: options.disableAutoUpdate ?? true,
    skillDirs,
    existing: env,
    platform,
  })
  setEnvVariable(env, GROK_CONFIG_ENV, config.GROK_CONFIG, platform)
  return {
    grokHome,
    env,
    defaultModelKey,
    modelIdByKey,
    keyByModelId,
    cleanupDir: grokHome,
  }
}
