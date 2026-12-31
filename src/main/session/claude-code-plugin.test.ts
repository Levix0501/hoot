import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { Env } from '../env/env'
import { removeTestFolder } from '../test-support'
import {
  ClaudeCodePlugin,
  claudeCodeChatPluginFolder,
  claudeCodePluginCopies,
  claudeCodePluginFolder,
  forbidsPluginFolders,
  infoBarFilePath,
  readInfoBarReport,
  type ManagedSettingsSources,
} from './claude-code-plugin'

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-claude-plugin-')))
afterAll(() => removeTestFolder(root))

let folders = 0
/** A new, empty folder of the test's own. */
function folder(): string {
  const made = path.join(root, `f${++folders}`)
  fs.mkdirSync(made, { recursive: true })
  return made
}

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

/** Places to look for managed settings with nothing in them, in a folder of the test's. */
function sources(overrides: Partial<ManagedSettingsSources> = {}): ManagedSettingsSources {
  const base = folder()
  return {
    platform: 'linux',
    managedSettingsFile: path.join(base, 'managed', 'managed-settings.json'),
    configDirectory: path.join(base, 'claude'),
    managedPreferences: path.join(base, 'Managed Preferences'),
    username: 'me',
    systemRoot: 'C:\\Windows',
    run: async () => null,
    ...overrides,
  }
}

describe('claudeCodePluginFolder', () => {
  it("has the chat view's plugin beside it", () => {
    const options = {
      packaged: true,
      resourcesPath: 'C:\\Hoot\\resources',
      appPath: 'C:\\Hoot\\resources\\app.asar',
      platform: 'win32',
    } as const
    expect(claudeCodeChatPluginFolder(options)).toBe('C:\\Hoot\\resources\\claude-code-chat-plugin')
  })

  it('is in the packaged app’s resources, or in the repository', () => {
    expect(
      claudeCodePluginFolder({
        packaged: true,
        resourcesPath: '/Applications/Hoot.app/Contents/Resources',
        appPath: '/Applications/Hoot.app/Contents/Resources/app.asar',
        platform: 'darwin',
      }),
    ).toBe('/Applications/Hoot.app/Contents/Resources/claude-code-plugin')
    expect(
      claudeCodePluginFolder({
        packaged: false,
        resourcesPath: '/electron/resources',
        appPath: '/repo',
        platform: 'linux',
      }),
    ).toBe('/repo/resources/claude-code-plugin')
    expect(
      claudeCodePluginFolder({
        packaged: true,
        resourcesPath: 'C:\\Hoot\\resources',
        appPath: 'C:\\Hoot\\resources\\app.asar',
        platform: 'win32',
      }),
    ).toBe('C:\\Hoot\\resources\\claude-code-plugin')
  })
})

describe('forbidsPluginFolders', () => {
  it('finds nothing to forbid where nothing is managed', async () => {
    expect(await forbidsPluginFolders(sources())).toBe(false)
  })

  it('reads the managed settings file and its folder of more', async () => {
    const file = sources()
    write(file.managedSettingsFile, JSON.stringify({ disableSideloadFlags: true }))
    expect(await forbidsPluginFolders(file)).toBe(true)

    const dropIn = sources()
    const dropIns = path.join(path.dirname(dropIn.managedSettingsFile), 'managed-settings.d')
    write(path.join(dropIns, '10-other.json'), JSON.stringify({ disableSideloadFlags: false }))
    write(path.join(dropIns, 'notes.txt'), JSON.stringify({ disableSideloadFlags: true }))
    expect(await forbidsPluginFolders(dropIn)).toBe(false)
    write(path.join(dropIns, '20-org.json'), JSON.stringify({ disableSideloadFlags: true }))
    expect(await forbidsPluginFolders(dropIn)).toBe(true)
  })

  it('reads the settings an organization serves, as Claude Code keeps them', async () => {
    const served = sources()
    write(
      path.join(served.configDirectory, 'remote-settings.json'),
      '{"disableSideloadFlags":true}',
    )
    expect(await forbidsPluginFolders(served)).toBe(true)
  })

  it('takes nothing but true, and nothing from a file it cannot read', async () => {
    for (const text of [
      '{"disableSideloadFlags":"true"}',
      '{"disableSideloadFlags":1}',
      '{',
      '[]',
    ]) {
      const file = sources()
      write(file.managedSettingsFile, text)
      expect(await forbidsPluginFolders(file)).toBe(false)
    }
  })

  it('reads the managed preferences on macOS, the user’s own and the device’s', async () => {
    const run = vi.fn<ManagedSettingsSources['run']>(async () => '{"disableSideloadFlags":true}')
    const mac = sources({ platform: 'darwin', run })
    expect(await forbidsPluginFolders(mac)).toBe(false)
    expect(run).not.toHaveBeenCalled()

    const own = path.join(mac.managedPreferences, 'me', 'com.anthropic.claudecode.plist')
    write(own, 'plist')
    expect(await forbidsPluginFolders(mac)).toBe(true)
    expect(run).toHaveBeenCalledWith('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', own])

    run.mockClear()
    const device = sources({ platform: 'darwin', username: '../other', run })
    write(path.join(device.managedPreferences, 'com.anthropic.claudecode.plist'), 'plist')
    write(path.join(device.managedPreferences, 'other', 'com.anthropic.claudecode.plist'), 'plist')
    expect(await forbidsPluginFolders(device)).toBe(true)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('reads the policies in the registry on Windows', async () => {
    const run = vi.fn<ManagedSettingsSources['run']>(async (_file, args) =>
      args[1] === 'HKCU\\SOFTWARE\\Policies\\ClaudeCode'
        ? '\r\nHKEY_CURRENT_USER\\SOFTWARE\\Policies\\ClaudeCode\r\n' +
          '    Settings    REG_SZ    {"disableSideloadFlags": true}\r\n\r\n'
        : null,
    )
    expect(await forbidsPluginFolders(sources({ platform: 'win32', run }))).toBe(true)
    expect(run).toHaveBeenCalledWith('C:\\Windows\\System32\\reg.exe', [
      'query',
      'HKLM\\SOFTWARE\\Policies\\ClaudeCode',
      '/v',
      'Settings',
    ])
    const other = vi.fn<ManagedSettingsSources['run']>(
      async () => '    Settings    REG_SZ    {"model": "opus"}\r\n',
    )
    expect(await forbidsPluginFolders(sources({ platform: 'win32', run: other }))).toBe(false)
  })
})

/** A plugin folder as the repository has it. */
function source(): string {
  const made = folder()
  write(path.join(made, '.claude-plugin', 'plugin.json'), '{"name":"hoot"}')
  write(path.join(made, 'hooks', 'hooks.json'), '{"modules":["./info-bar.ts"]}')
  write(path.join(made, 'hooks', 'info-bar.ts'), 'export function register() {}')
  return made
}

/** The chat view's plugin, as it is packed with Hoot. */
function chatSource(): string {
  const made = folder()
  write(path.join(made, '.claude-plugin', 'plugin.json'), '{"name":"hoot-chat"}')
  write(path.join(made, 'hooks', 'chat-view.ts'), 'export function register() {}')
  return made
}

/** The file of the skill in a copy of the plugin. */
const skillIn = (copy: string | null) =>
  fs.readFileSync(path.join(copy!, 'skills', 'hoot-browser', 'SKILL.md'), 'utf8')

describe('ClaudeCodePlugin', () => {
  it("gives the copy the skills Hoot gives agents, in the plugin's skills folder", async () => {
    const skills = folder()
    write(path.join(skills, 'hoot-browser', 'SKILL.md'), '---\nname: hoot-browser\n---\n')
    write(path.join(skills, 'uninstalled', 'SKILL.md'), '---\nname: uninstalled\n---\n')
    const plugin = new ClaudeCodePlugin({
      source: source(),
      chatSource: chatSource(),
      folder: path.join(folder(), 'session-settings'),
      managedSettings: () => sources(),
    })
    const copy = await plugin.folderFor({}, [path.join(skills, 'hoot-browser')])
    expect(skillIn(copy)).toBe('---\nname: hoot-browser\n---\n')
    expect(fs.readdirSync(path.join(copy!, 'skills'))).toEqual(['hoot-browser'])
    expect(fs.existsSync(path.join(copy!, '.claude-plugin', 'plugin.json'))).toBe(true)
  })

  it('makes a copy for each set of skills, so that the sessions that run keep theirs', async () => {
    const skill = (text: string) => {
      const made = path.join(folder(), 'hoot-browser')
      write(path.join(made, 'SKILL.md'), text)
      return made
    }
    const plugin = new ClaudeCodePlugin({
      source: source(),
      chatSource: chatSource(),
      folder: path.join(folder(), 'session-settings'),
      managedSettings: () => sources(),
    })
    const [builtIn, edited] = [skill('Built in'), skill('Edited')]
    const first = await plugin.folderFor({}, [builtIn])
    const second = await plugin.folderFor({}, [edited])
    const none = await plugin.folderFor({}, [])
    expect(new Set([first, second, none]).size).toBe(3)
    expect([skillIn(first), skillIn(second)]).toEqual(['Built in', 'Edited'])
    expect(fs.existsSync(path.join(none!, 'skills'))).toBe(false)
    expect(await plugin.folderFor({}, [builtIn])).toBe(first)
  })

  it('copies the plugin once for the sessions, and again where the copy is gone', async () => {
    const sessions = path.join(folder(), 'session-settings')
    const plugin = new ClaudeCodePlugin({
      source: source(),
      chatSource: chatSource(),
      folder: sessions,
      managedSettings: () => sources(),
    })
    const [made, second] = await Promise.all([plugin.folderFor({}, []), plugin.folderFor({}, [])])
    const copy = made!
    expect(path.dirname(copy)).toBe(claudeCodePluginCopies(sessions))
    expect(second).toBe(copy)
    expect(fs.readFileSync(path.join(copy, 'hooks', 'info-bar.ts'), 'utf8')).toContain('register')
    // Claude Code's own files in it stay while it is there.
    write(path.join(copy, 'tsconfig.json'), '{}')
    expect(await plugin.folderFor({}, [])).toBe(copy)
    expect(fs.existsSync(path.join(copy, 'tsconfig.json'))).toBe(true)
    fs.rmSync(sessions, { recursive: true, force: true })
    expect(await plugin.folderFor({}, [])).toBe(copy)
    expect(fs.existsSync(path.join(copy, '.claude-plugin', 'plugin.json'))).toBe(true)
  })

  it('gives no folder where managed settings forbid it, or where it cannot be copied', async () => {
    const forbidden = sources()
    write(forbidden.managedSettingsFile, '{"disableSideloadFlags":true}')
    const sessions = path.join(folder(), 'session-settings')
    const plugin = new ClaudeCodePlugin({
      source: source(),
      chatSource: chatSource(),
      folder: sessions,
      managedSettings: () => forbidden,
    })
    expect(await plugin.folderFor({}, [])).toBeNull()
    expect(fs.existsSync(sessions)).toBe(false)

    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const missing = path.join(folder(), 'missing')
    const broken = new ClaudeCodePlugin({
      source: missing,
      chatSource: chatSource(),
      folder: path.join(folder(), 'session-settings'),
      managedSettings: () => sources(),
    })
    expect(await broken.folderFor({}, [])).toBeNull()
    expect(errors).toHaveBeenCalled()
    errors.mockRestore()
    // Tried again by the next session.
    fs.cpSync(source(), missing, { recursive: true })
    expect(await broken.folderFor({}, [])).not.toBeNull()
  })

  it("gives the chat view's plugin a copy of its own, once for the sessions", async () => {
    const forbidden = sources()
    write(forbidden.managedSettingsFile, '{"disableSideloadFlags":true}')
    const options = {
      source: source(),
      chatSource: chatSource(),
      folder: path.join(folder(), 'session-settings'),
    }
    const plugin = new ClaudeCodePlugin({ ...options, managedSettings: () => sources() })
    const copy = await plugin.chatFolderFor({})
    expect(path.dirname(copy!)).toBe(claudeCodePluginCopies(options.folder))
    expect(copy).not.toBe(await plugin.folderFor({}, []))
    expect(fs.existsSync(path.join(copy!, 'hooks', 'chat-view.ts'))).toBe(true)
    expect(await plugin.chatFolderFor({})).toBe(copy)
    const none = new ClaudeCodePlugin({ ...options, managedSettings: () => forbidden })
    expect(await none.chatFolderFor({})).toBeNull()
  })

  it('passes the session’s environment on, for where Claude Code keeps its settings', async () => {
    const managedSettings = vi.fn<(env: Env) => ManagedSettingsSources>(() => sources())
    const plugin = new ClaudeCodePlugin({
      source: source(),
      chatSource: chatSource(),
      folder: folder(),
      managedSettings,
    })
    await plugin.folderFor({ CLAUDE_CONFIG_DIR: '/elsewhere' }, [])
    expect(managedSettings).toHaveBeenCalledWith({ CLAUDE_CONFIG_DIR: '/elsewhere' })
  })
})

describe('readInfoBarReport', () => {
  it('reads what the plugin wrote, and nothing from a file missing or broken', async () => {
    const sessions = folder()
    const file = infoBarFilePath(sessions, 'session-1')
    expect(file).toBe(path.join(sessions, 'session-1.info-bar.json'))
    expect(await readInfoBarReport(file)).toBeNull()
    write(
      file,
      JSON.stringify({ model: 'claude-opus-5-5', context: { percent: 3, tokens: 30_000 } }),
    )
    expect(await readInfoBarReport(file)).toEqual({
      model: 'claude-opus-5-5',
      modelLabel: null,
      effort: null,
      context: { percent: 3, tokens: 30_000, window: null },
    })
    write(file, '{"model":')
    expect(await readInfoBarReport(file)).toBeNull()
  })
})
