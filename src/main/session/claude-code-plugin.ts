import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { parseInfoBarReport, type InfoBarReport } from '../../shared/info-bar'
import type { Env } from '../env/env'

export interface ClaudeCodePluginFolderOptions {
  /** Whether this Hoot runs packaged, rather than from its repository. */
  packaged: boolean
  /** The packaged app's folder of resources. */
  resourcesPath: string
  /** The folder of the app: the repository, for a Hoot run from it. */
  appPath: string
  platform?: NodeJS.Platform
}

/**
 * The folder of the plugin Hoot gives Claude Code, which reports what the
 * info bar under a session shows (see `InfoBarReport`): in the packaged
 * app's resources, out of its archive, or in the repository, for a Hoot run
 * from it. Sessions load a copy of it (see `claudeCodePluginCopies`).
 */
export function claudeCodePluginFolder(options: ClaudeCodePluginFolderOptions): string {
  const paths = (options.platform ?? process.platform) === 'win32' ? path.win32 : path.posix
  return options.packaged
    ? paths.join(options.resourcesPath, 'claude-code-plugin')
    : paths.join(options.appPath, 'resources', 'claude-code-plugin')
}

/**
 * The folder of the plugin of the sessions' chat view (see `ChatViews`),
 * beside that of the plugin above: one of its own, as only a new enough
 * Claude Code can load it (see `claudeHasChatView`).
 */
export function claudeCodeChatPluginFolder(options: ClaudeCodePluginFolderOptions): string {
  return claudeCodePluginFolder(options).replace(/claude-code-plugin$/, 'claude-code-chat-plugin')
}

/**
 * The folder of the copies of the plugin Claude Code sessions load it from,
 * in `folder`, the folder of the sessions' files. Claude Code writes files of
 * its own into the folder of a plugin it loads, which inside the signed app
 * must not change.
 */
export function claudeCodePluginCopies(folder: string): string {
  return path.join(folder, 'claude-code-plugin')
}

/**
 * The file the plugin of a Claude Code session writes what its info bar
 * shows to, named after the session in `folder`; its launch's cleanup
 * removes it.
 */
export function infoBarFilePath(folder: string, sessionId: string): string {
  return path.join(folder, `${sessionId}.info-bar.json`)
}

/**
 * What the plugin of a session last wrote to `file`; `null` before it wrote
 * anything, and where it cannot be read.
 */
export async function readInfoBarReport(file: string): Promise<InfoBarReport | null> {
  try {
    return parseInfoBarReport(JSON.parse(await fs.readFile(file, 'utf8')))
  } catch {
    return null
  }
}

type JsonObject = Readonly<Record<string, unknown>>

function objectOf(value: unknown): JsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null
}

function parsedObject(text: string | null): JsonObject | null {
  if (text === null) return null
  try {
    return objectOf(JSON.parse(text))
  } catch {
    return null
  }
}

async function readText(file: string): Promise<string | null> {
  return fs.readFile(file, 'utf8').catch(() => null)
}

/** Where Hoot looks for the settings an organization manages Claude Code with. */
export interface ManagedSettingsSources {
  platform: NodeJS.Platform
  /**
   * Claude Code's managed settings file (see `claudeManagedSettingsPath`),
   * whose folder also holds `managed-settings.d`, a folder of more of them.
   */
  managedSettingsFile: string
  /** Claude Code's folder, where it keeps the settings an organization serves it. */
  configDirectory: string
  /** On macOS, the folder of the preferences device management sets. */
  managedPreferences: string
  /** The user's name, whose own managed preferences macOS keeps in a folder of that name. */
  username: string
  /** On Windows, its own folder, which holds `reg.exe`. */
  systemRoot: string
  /** Runs a program and gives what it printed; `null` where it failed. */
  run(file: string, args: string[]): Promise<string | null>
}

/** The domain of Claude Code's managed preferences on macOS, and its key in Windows' policies. */
const MAC_PREFERENCES_DOMAIN = 'com.anthropic.claudecode'
const WINDOWS_POLICY_KEYS = [
  'HKLM\\SOFTWARE\\Policies\\ClaudeCode',
  'HKCU\\SOFTWARE\\Policies\\ClaudeCode',
]

/** The settings in a folder of managed settings, a JSON file each. */
async function dropInSettings(folder: string): Promise<Array<JsonObject | null>> {
  const names = await fs.readdir(folder).catch(() => [] as string[])
  return Promise.all(
    names
      .filter((name) => name.endsWith('.json') && !name.startsWith('.'))
      .map(async (name) => parsedObject(await readText(path.join(folder, name)))),
  )
}

/** A property list of managed preferences, as JSON, where there is one. */
async function preferenceSettings(
  sources: ManagedSettingsSources,
  file: string,
): Promise<JsonObject | null> {
  if (!(await isFile(file))) return null
  return parsedObject(
    await sources.run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', file]),
  )
}

/**
 * The settings in Windows' policies at `key`, which hold them as JSON, in a
 * value named `Settings`, as `reg query` prints it.
 */
async function policySettings(
  sources: ManagedSettingsSources,
  key: string,
): Promise<JsonObject | null> {
  const reg = path.win32.join(sources.systemRoot, 'System32', 'reg.exe')
  const printed = await sources.run(reg, ['query', key, '/v', 'Settings'])
  const value = printed?.match(/^\s*Settings\s+REG_(?:EXPAND_)?SZ\s+(.*)$/m)?.[1]
  return value === undefined ? null : parsedObject(value.trim())
}

/** Whether a name can be that of a folder, as macOS names a user's folder of managed preferences after them. */
function isFolderName(name: string): boolean {
  if (name === '' || name === '.' || name === '..') return false
  return [...name].every((character) => {
    const code = character.codePointAt(0) ?? 0
    return character !== '/' && code >= 0x20 && code !== 0x7f
  })
}

/**
 * Whether the organization's managed settings forbid the arguments that load
 * a plugin from a folder for one session (`disableSideloadFlags`): Claude
 * Code then refuses to start with `--plugin-dir`, so its sessions start
 * without Hoot's plugin. Read from each place Claude Code takes managed
 * settings from: the managed settings file and its folder of more, the
 * settings an organization serves, which Claude Code keeps a copy of, and
 * device management's, in managed preferences on macOS and in policies in
 * the registry on Windows.
 */
export async function forbidsPluginFolders(sources: ManagedSettingsSources): Promise<boolean> {
  const folder = path.dirname(sources.managedSettingsFile)
  const preferences =
    sources.platform === 'darwin'
      ? [
          ...(isFolderName(sources.username)
            ? [path.join(sources.managedPreferences, sources.username)]
            : []),
          sources.managedPreferences,
        ].map((place) =>
          preferenceSettings(sources, path.join(place, `${MAC_PREFERENCES_DOMAIN}.plist`)),
        )
      : []
  const policies =
    sources.platform === 'win32'
      ? WINDOWS_POLICY_KEYS.map((key) => policySettings(sources, key))
      : []
  const settings = await Promise.all([
    readText(sources.managedSettingsFile).then(parsedObject),
    dropInSettings(path.join(folder, 'managed-settings.d')),
    readText(path.join(sources.configDirectory, 'remote-settings.json')).then(parsedObject),
    ...preferences,
    ...policies,
  ])
  return settings.flat().some((entry) => entry?.disableSideloadFlags === true)
}

/** How long a program Hoot runs to read managed settings may take. */
const RUN_TIMEOUT_MS = 5_000

/** Runs a program, without a shell, and gives what it printed; `null` where it failed. */
export function runForOutput(file: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { timeout: RUN_TIMEOUT_MS, windowsHide: true, maxBuffer: 4 * 1_024 * 1_024 },
      (error, stdout) => resolve(error ? null : stdout),
    )
  })
}

/**
 * The plugin Hoot gives Claude Code, for its sessions: they load a copy of it
 * (see `claudeCodePluginCopies`), with the skills Hoot gives agents, which
 * Claude Code loads only from inside the plugin: a copy for each set of
 * skills, made as the first session needs it, and again where it is gone, so
 * that sessions that run keep theirs as the user changes the skills. None
 * loads it where the organization's managed settings forbid it (see
 * `forbidsPluginFolders`).
 */
export class ClaudeCodePlugin {
  /** The copies being made, or made, by their folders; `null` for one that could not be made. */
  private readonly copies = new Map<string, Promise<string | null>>()

  constructor(
    private readonly options: {
      /** The plugin's folder (see `claudeCodePluginFolder`). */
      source: string
      /** That of the chat view's (see `claudeCodeChatPluginFolder`). */
      chatSource: string
      /** The folder of the sessions' files, which the copies go in. */
      folder: string
      /** Where to look for managed settings, for a session with the environment `env`. */
      managedSettings(env: Env): ManagedSettingsSources
    },
  ) {}

  /**
   * The folder a session with the environment `env` loads the plugin from,
   * which has the skills whose folders are `skills` (see `SessionSkills`);
   * `null` for one that starts without it.
   */
  async folderFor(env: Env, skills: readonly string[]): Promise<string | null> {
    if (await forbidsPluginFolders(this.options.managedSettings(env))) return null
    const key = createHash('sha256').update(skills.join('\0')).digest('hex').slice(0, 16)
    return this.copied(this.options.source, key, skills)
  }

  /**
   * The folder a session with the environment `env` loads the chat view's
   * plugin from; `null` for one that starts without it.
   */
  async chatFolderFor(env: Env): Promise<string | null> {
    if (await forbidsPluginFolders(this.options.managedSettings(env))) return null
    return this.copied(this.options.chatSource, 'chat', [])
  }

  /** The copy named `name` of the plugin in `source`, with `skills`, made where it is not there. */
  private async copied(
    source: string,
    name: string,
    skills: readonly string[],
  ): Promise<string | null> {
    const target = path.join(claudeCodePluginCopies(this.options.folder), name)
    const pending = this.copies.get(target)
    if (pending !== undefined) {
      const made = await pending
      if (made !== null && (await isFile(path.join(made, '.claude-plugin', 'plugin.json')))) {
        return made
      }
      if (this.copies.get(target) === pending) this.copies.delete(target)
    }
    const making = this.copies.get(target) ?? this.make(source, target, skills)
    this.copies.set(target, making)
    return making
  }

  private async make(
    source: string,
    target: string,
    skills: readonly string[],
  ): Promise<string | null> {
    try {
      await fs.mkdir(this.options.folder, { recursive: true, mode: 0o700 })
      await fs.rm(target, { recursive: true, force: true })
      await fs.cp(source, target, { recursive: true })
      for (const skill of skills) {
        await fs.cp(skill, path.join(target, 'skills', path.basename(skill)), { recursive: true })
      }
      return target
    } catch (error) {
      console.error("Could not copy Hoot's plugin for Claude Code:", error)
      return null
    }
  }
}

async function isFile(file: string): Promise<boolean> {
  return fs.stat(file).then(
    (stats) => stats.isFile(),
    () => false,
  )
}
