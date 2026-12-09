import fs from 'node:fs/promises'
import path from 'node:path'
import type { AgentLaunchOptions, AgentModelOption } from '../../shared/agents'
import { PI_THINKING_LEVELS } from '../../shared/providers'
import { envVariable, type Env } from '../env/env'
import { commandProgram } from '../tools/command-program'
import { canonicalPath, samePath } from './agent-paths'
import { runCommand, type CommandResult } from './processes'

/** How long Pi may take to list its models, which it may first refresh from its providers' catalogs. */
const MODELS_TIMEOUT_MS = 30_000

/**
 * The thinking levels a model of Pi's own providers that thinks is offered
 * at: those Pi gives every such model unless it names otherwise. `--list-models`
 * tells only whether a model thinks, so `xhigh` and `max`, which Pi gives a
 * model only where it names them for it, are left out; Pi takes a level a
 * model lacks as the nearest one it has.
 */
const OWN_THINKING_LEVELS = ['minimal', 'low', 'medium', 'high'] as const

/** The file with which Pi's official installer marks the folder of its releases. */
const MANAGED_INSTALL_MARKER = 'managed-install.json'

/** The rules by which paths are written on `platform`. */
function pathRules(platform: NodeJS.Platform): path.PlatformPath {
  return platform === 'win32' ? path.win32 : path.posix
}

type JsonObject = Record<string, unknown>

function objectOf(value: unknown): JsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null
}

function stringOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

/** A JSON file's object, read as Pi reads it, with a byte order mark before it; `null` when it is none. */
async function readJsonObject(file: string): Promise<JsonObject | null> {
  try {
    return objectOf(JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '')))
  } catch {
    return null
  }
}

/** A path from Pi's environment, with a leading `~` read as the home folder, as Pi reads it. */
function expandedPath(value: string, home: string, platform: NodeJS.Platform): string {
  const paths = pathRules(platform)
  if (value === '~') return home
  if (value.startsWith('~/') || (platform === 'win32' && value.startsWith('~\\'))) {
    return paths.join(home, value.slice(2))
  }
  return value
}

/**
 * Where Pi keeps its settings, sign-ins and sessions, and, once its official
 * installer installed it, its releases and launcher: the folder
 * `PI_CODING_AGENT_DIR` names, else `~/.pi/agent`. A relative folder, which
 * Pi would take from wherever it starts, is passed over.
 */
export function piAgentFolder(
  home: string,
  env: Env,
  platform: NodeJS.Platform = process.platform,
): string {
  const paths = pathRules(platform)
  const configured = envVariable(env, 'PI_CODING_AGENT_DIR', platform)
  if (configured) {
    const folder = expandedPath(configured, home, platform)
    if (paths.isAbsolute(folder)) return folder
  }
  return paths.join(home, '.pi', 'agent')
}

/** Pi's own settings, in its agent folder (see `piAgentFolder`). */
export function piSettingsPath(
  home: string,
  env: Env,
  platform: NodeJS.Platform = process.platform,
): string {
  return pathRules(platform).join(piAgentFolder(home, env, platform), 'settings.json')
}

/**
 * The folders Pi keeps the sessions of a working folder in, with whether
 * the sessions of other folders are kept there too: the one
 * `PI_CODING_AGENT_SESSION_DIR` or the `sessionDir` of its settings names,
 * which holds every folder's; else the working folder's own in the
 * `sessions` folder of its agent folder, named after the folder's path, as
 * written and, where it differs, as it is on disk, which is how Pi sees it
 * once it runs in it.
 */
export async function piSessionFolders(
  home: string,
  env: Env,
  folder: string,
  platform: NodeJS.Platform = process.platform,
): Promise<{ folders: string[]; shared: boolean }> {
  const paths = pathRules(platform)
  const settings = await readJsonObject(piSettingsPath(home, env, platform))
  const configured =
    envVariable(env, 'PI_CODING_AGENT_SESSION_DIR', platform) || stringOf(settings?.sessionDir)
  if (configured) {
    const shared = expandedPath(configured, home, platform)
    if (paths.isAbsolute(shared)) return { folders: [shared], shared: true }
  }
  const root = paths.join(piAgentFolder(home, env, platform), 'sessions')
  // As Pi names it: the path without the slash it starts with, and `/`, `\`
  // and `:` each a `-`.
  const named = (working: string) => {
    const name = paths
      .resolve(working)
      .replace(/^[/\\]/, '')
      .replace(/[/\\:]/g, '-')
    return paths.join(root, `--${name}--`)
  }
  const folders = [named(folder)]
  const onDisk = named(await canonicalPath(folder))
  if (!folders.includes(onDisk)) folders.push(onDisk)
  return { folders, shared: false }
}

/**
 * Whether a folder is one Pi's official installer keeps its releases in: it
 * holds the installer's mark, of the kind and layout its installer and
 * `pi update` take. Outside Windows, a mark naming a program of Windows is
 * that system's, as one WSL reaches, as Pi's installer tells.
 */
async function isPiInstallRoot(root: string, platform: NodeJS.Platform): Promise<boolean> {
  const marker = await readJsonObject(pathRules(platform).join(root, MANAGED_INSTALL_MARKER))
  if (
    marker === null ||
    marker.kind !== 'pi-managed-install' ||
    marker.schemaVersion !== 1 ||
    marker.layout !== 'releases-v1'
  ) {
    return false
  }
  const entrypoint = stringOf(objectOf(marker.entrypoint)?.path) ?? ''
  return platform === 'win32' || !/^(?:[A-Za-z]:\\|\\\\)/.test(entrypoint)
}

/**
 * The folder Pi's official installer keeps the releases of a copy in, the
 * copy's command leading to `target` (see `commandTarget`), its symbolic
 * links followed: the `install` folder beside the `bin` folder of its
 * launcher, where that folder has the installer's mark, as the installer
 * finds its own copies. The launcher is `pi`, which the command on PATH, if
 * another, is a symbolic link to; on Windows `pi.cmd`, `pi.ps1` or `pi`, and
 * the `pi-launcher.js` they run. `null` for a copy it did not install.
 */
export async function piInstallRoot(
  target: string,
  platform: NodeJS.Platform = process.platform,
): Promise<string | null> {
  const paths = pathRules(platform)
  const name = paths.basename(target)
  const launchers = platform === 'win32' ? ['pi', 'pi.cmd', 'pi.ps1', 'pi-launcher.js'] : ['pi']
  if (!launchers.some((launcher) => samePath(launcher, name, platform))) return null
  const bin = paths.dirname(target)
  if (!samePath(paths.basename(bin), 'bin', platform)) return null
  const root = paths.join(paths.dirname(bin), 'install')
  return (await isPiInstallRoot(root, platform)) ? root : null
}

/**
 * The files Pi's official installer made for the copy at `command`, whose
 * releases are in `root` (see `piInstallRoot`), as its installer removes
 * them: the command on PATH and the entry its mark names, where either is a
 * symbolic link to the launcher, the launcher, and the folder of releases.
 * The settings, sign-ins and sessions beside them stay. `null` on Windows,
 * where its launchers are untried.
 */
export async function piInstallFiles(
  command: string,
  root: string,
  platform: NodeJS.Platform = process.platform,
): Promise<string[] | null> {
  if (platform === 'win32') return null
  const paths = pathRules(platform)
  const launcher = paths.join(paths.dirname(root), 'bin', 'pi')
  const leadsTo = await canonicalPath(launcher)
  const marker = await readJsonObject(paths.join(root, MANAGED_INSTALL_MARKER))
  const entry = stringOf(objectOf(marker?.entrypoint)?.path)
  const links: string[] = []
  for (const link of [entry, command]) {
    if (link === null || link === launcher || links.includes(link)) continue
    const stats = await fs.lstat(link).catch(() => null)
    if (stats?.isSymbolicLink() && (await canonicalPath(link)) === leadsTo) links.push(link)
  }
  return [...links, launcher, root]
}

/**
 * The models `pi --list-models` lists, under its header `provider model
 * context max-out thinking images`, a column each, each model as Pi's
 * `--model` takes it, its provider before it, as `anthropic/claude-opus-4-5`,
 * with the thinking levels it is offered at (see `OWN_THINKING_LEVELS`). The
 * columns are read where the header puts them, so a name with a space in it
 * stays whole.
 */
export function piModelsOf(output: string): AgentModelOption[] {
  const lines = output.split(/\r?\n/)
  const start = lines.findIndex((line) =>
    /^provider\s+model\s+context\s+max-out\s+thinking\b/.test(line),
  )
  if (start === -1) return []
  const header = lines[start]!
  const modelAt = header.indexOf('model')
  const contextAt = header.indexOf('context')
  const thinkingAt = header.indexOf('thinking')
  const imagesAt = header.indexOf('images')
  const models: AgentModelOption[] = []
  for (const line of lines.slice(start + 1)) {
    const provider = line.slice(0, modelAt).trim()
    const model = line.slice(modelAt, contextAt).trim()
    const thinking = line.slice(thinkingAt, imagesAt === -1 ? undefined : imagesAt).trim()
    if (provider === '' || model === '' || /\s/.test(provider)) continue
    const value = `${provider}/${model}`
    if (models.some((option) => option.value === value)) continue
    models.push({
      value,
      label: value,
      efforts: thinking === 'yes' ? [...OWN_THINKING_LEVELS] : [],
    })
  }
  return models
}

/**
 * The models Pi offers on its own providers, those it is signed in to or has
 * keys for, as `pi --list-models` lists them (see `piModelsOf`), and the
 * model and thinking level its settings start sessions with. Pi lists none,
 * saying so, while it has no provider to reach, which Hoot shows as signed
 * out.
 */
export async function readPiLaunchOptions(options: {
  command: string
  env: Env
  home: string
  platform?: NodeJS.Platform
  run?: (
    spec: { file: string; args: string[]; env: Env; cwd: string },
    timeoutMs: number,
  ) => Promise<CommandResult>
}): Promise<AgentLaunchOptions> {
  const none: AgentLaunchOptions = {
    models: [],
    defaultEfforts: [],
    defaultModel: null,
    defaultEffort: null,
    signedOut: false,
  }
  const platform = options.platform ?? process.platform
  const program = await commandProgram(options.command, options.env, platform).catch(() => null)
  if (program === null) return none
  const run = options.run ?? runCommand
  const result = await run(
    {
      file: program.file,
      args: [...program.args, '--list-models'],
      env: options.env,
      cwd: options.home,
    },
    MODELS_TIMEOUT_MS,
  ).catch(() => null)
  if (result === null || result.code !== 0) return none
  const models = piModelsOf(result.stdout)
  if (models.length === 0) return { ...none, signedOut: true }
  const settings = await readJsonObject(piSettingsPath(options.home, options.env, platform))
  const provider = stringOf(settings?.defaultProvider)
  const model = stringOf(settings?.defaultModel)
  const configured = provider !== null && model !== null ? `${provider}/${model}` : null
  const level = stringOf(settings?.defaultThinkingLevel)
  return {
    ...none,
    models,
    defaultEfforts: models.find((option) => option.value === configured)?.efforts ?? [],
    defaultModel: configured === null ? null : { value: configured, source: 'settings.json' },
    defaultEffort:
      level !== null && (PI_THINKING_LEVELS as readonly string[]).includes(level)
        ? { value: level, source: 'settings.json' }
        : null,
  }
}
