import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getCodingTool } from '../../shared/tools'
import { removeTestFolder } from '../test-support'
import { detectInstallMethod, npmPrefixOf, type InstallMethodContext } from './install-method'
import { linkCommand, npmCommandsFolder, npmPackagesFolder } from './test-support'

let root: string
let home: string

function file(target: string, mode = 0o755): string {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, '#!/bin/sh\n', { mode })
  return target
}

function link(from: string, to: string): string {
  fs.mkdirSync(path.dirname(from), { recursive: true })
  fs.symlinkSync(to, from)
  return from
}

/**
 * Leaves the mark Pi's official installer leaves beside its launcher, in
 * Pi's folder in the home folder, naming the command it put on PATH.
 */
function piMark(entrypoint: string, kind = 'pi-managed-install'): void {
  const marker = path.join(home, '.pi', 'agent', 'install', 'managed-install.json')
  fs.mkdirSync(path.dirname(marker), { recursive: true })
  fs.writeFileSync(
    marker,
    JSON.stringify({
      kind,
      schemaVersion: 1,
      layout: 'releases-v1',
      entrypoint: { type: 'symlink', path: entrypoint },
    }),
  )
}

/** A program's file name as it is on this platform: with `.exe` on Windows. */
const program = (name: string) => (process.platform === 'win32' ? `${name}.exe` : name)

/** The command npm makes in a global folder for a file of a package in it. */
function npmCommand(prefix: string, name: string, target: string): Promise<string> {
  return linkCommand(target, npmCommandsFolder(prefix), name)
}

/** The command of the npm of a global folder: on Windows, a batch file. */
function npmIn(prefix: string): string {
  return path.join(npmCommandsFolder(prefix), process.platform === 'win32' ? 'npm.cmd' : 'npm')
}

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-method-')))
  home = path.join(root, 'home')
  fs.mkdirSync(home)
})

afterAll(() => removeTestFolder(root))

function context(overrides: Partial<InstallMethodContext> = {}): InstallMethodContext {
  return {
    home,
    env: {},
    computerNpm: null,
    npmGlobalFolder: async () => null,
    ...overrides,
  }
}

describe('detectInstallMethod', () => {
  it("tells an agent installed by the computer's npm into its global folder", async () => {
    const prefix = path.join(root, 'nvm', 'v24')
    const target = file(
      path.join(npmPackagesFolder(prefix), '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
    )
    const command = await npmCommand(prefix, 'claude', target)
    const npm = npmIn(prefix)
    expect(
      await detectInstallMethod(
        getCodingTool('claude'),
        command,
        context({ computerNpm: { path: npm, prefix, usable: true } }),
      ),
    ).toEqual({ kind: 'npm', prefix, npm, computer: true })
  })

  it('tells an agent installed by the npm of another global folder', async () => {
    const prefix = path.join(root, 'other-node')
    const target = file(path.join(npmPackagesFolder(prefix), '@opencode', 'cli', 'bin', 'opencode'))
    const command = await npmCommand(prefix, 'opencode', target)
    const npm = file(npmIn(prefix))
    const asked: string[] = []
    const npmGlobalFolder = async (other: string) => {
      asked.push(other)
      return other === npm ? prefix : null
    }
    expect(
      await detectInstallMethod(getCodingTool('opencode'), command, context({ npmGlobalFolder })),
    ).toEqual({ kind: 'npm', prefix, npm, computer: false })
    expect(asked).toEqual([npm])
    // Without an npm whose global folder it is, Hoot cannot tell.
    expect(
      await detectInstallMethod(
        getCodingTool('opencode'),
        command,
        context({ npmGlobalFolder: async () => path.join(root, 'elsewhere') }),
      ),
    ).toEqual({ kind: 'unknown' })
  })

  // Homebrew does not run on Windows.
  it.skipIf(process.platform === 'win32')(
    'tells a formula or a cask of Homebrew, beside its brew',
    async () => {
      const brewPrefix = path.join(root, 'homebrew')
      const brew = file(path.join(brewPrefix, 'bin', 'brew'))
      const cask = link(
        path.join(brewPrefix, 'bin', 'claude'),
        file(path.join(brewPrefix, 'Caskroom', 'claude-code', '2.1.0', 'claude')),
      )
      expect(await detectInstallMethod(getCodingTool('claude'), cask, context())).toEqual({
        kind: 'homebrew',
        brew,
        name: 'claude-code',
        cask: true,
      })
      const formula = link(
        path.join(brewPrefix, 'bin', 'opencode'),
        file(path.join(brewPrefix, 'Cellar', 'opencode', '1.0.0', 'bin', 'opencode')),
      )
      expect(await detectInstallMethod(getCodingTool('opencode'), formula, context())).toEqual({
        kind: 'homebrew',
        brew,
        name: 'opencode',
        cask: false,
      })
      // A Cellar folder without a brew beside it is not Homebrew's.
      const loose = file(path.join(root, 'loose', 'Cellar', 'codex', '1.0.0', 'codex'))
      expect(await detectInstallMethod(getCodingTool('codex'), loose, context())).toEqual({
        kind: 'unknown',
      })
    },
  )

  it("tells each agent's official installer", async () => {
    const claude = link(
      path.join(home, '.local', 'bin', 'claude'),
      file(path.join(home, '.local', 'share', 'claude', 'versions', '2.1.0')),
    )
    expect(await detectInstallMethod(getCodingTool('claude'), claude, context())).toEqual({
      kind: 'official',
    })

    const codex = link(
      path.join(home, '.local', 'bin', 'codex'),
      file(path.join(home, '.codex', 'packages', 'standalone', 'releases', '0.1.0', 'codex')),
    )
    expect(await detectInstallMethod(getCodingTool('codex'), codex, context())).toEqual({
      kind: 'official',
    })
    // Where CODEX_HOME says Codex keeps its files.
    const codexHome = path.join(root, 'codex-home')
    const elsewhere = link(
      path.join(root, 'bin', 'codex'),
      file(path.join(codexHome, 'packages', 'standalone', 'codex')),
    )
    expect(
      await detectInstallMethod(
        getCodingTool('codex'),
        elsewhere,
        context({ env: { CODEX_HOME: codexHome } }),
      ),
    ).toEqual({ kind: 'official' })
    expect(await detectInstallMethod(getCodingTool('codex'), elsewhere, context())).toEqual({
      kind: 'unknown',
    })

    const opencode = file(path.join(home, '.opencode', 'bin', program('opencode')))
    expect(await detectInstallMethod(getCodingTool('opencode'), opencode, context())).toEqual({
      kind: 'official',
    })

    // Antigravity CLI's installer copies its program there; on Windows, into %LOCALAPPDATA%.
    const local = path.join(root, 'LocalAppData')
    const agy = file(
      process.platform === 'win32'
        ? path.join(local, 'agy', 'bin', 'agy.exe')
        : path.join(home, '.local', 'bin', 'agy'),
    )
    const withLocal = context({ env: { LOCALAPPDATA: local } })
    expect(await detectInstallMethod(getCodingTool('antigravity'), agy, withLocal)).toEqual({
      kind: 'official',
    })
    const manual = file(path.join(root, 'manual', program('agy')))
    expect(await detectInstallMethod(getCodingTool('antigravity'), manual, withLocal)).toEqual({
      kind: 'unknown',
    })

    // Grok Build's installer puts its command in the bin folder of where it keeps its files.
    const grok = file(path.join(home, '.grok', 'bin', program('grok')))
    expect(await detectInstallMethod(getCodingTool('grok'), grok, context())).toEqual({
      kind: 'official',
    })
    // Where GROK_HOME says Grok Build keeps its files.
    const grokHome = path.join(root, 'grok-home')
    const installed = file(path.join(grokHome, 'bin', program('grok')))
    expect(
      await detectInstallMethod(
        getCodingTool('grok'),
        installed,
        context({ env: { GROK_HOME: grokHome } }),
      ),
    ).toEqual({ kind: 'official' })
    expect(await detectInstallMethod(getCodingTool('grok'), installed, context())).toEqual({
      kind: 'unknown',
    })
  })

  it.runIf(process.platform === 'win32')(
    "tells Pi's official installer on Windows, whose batch file runs the script beside it",
    async () => {
      const bin = path.join(home, '.pi', 'agent', 'bin')
      file(path.join(bin, 'pi-launcher.js'))
      const command = file(path.join(bin, 'pi.cmd'))
      piMark(command)
      expect(await detectInstallMethod(getCodingTool('pi'), command, context())).toEqual({
        kind: 'official',
      })
    },
  )

  it.skipIf(process.platform === 'win32')(
    "tells Pi's official installer by the mark it leaves beside its launcher",
    async () => {
      const agent = path.join(home, '.pi', 'agent')
      const pi = getCodingTool('pi')
      // Its launcher, which the command on PATH, in Homebrew's folder here, is a link to.
      const launcher = file(path.join(agent, 'bin', 'pi'))
      const command = link(path.join(root, 'homebrew', 'bin', 'pi'), launcher)
      piMark(command)
      expect(await detectInstallMethod(pi, command, context())).toEqual({ kind: 'official' })
      expect(await detectInstallMethod(pi, launcher, context())).toEqual({ kind: 'official' })
      // A mark of another kind, or one naming a program of Windows, as WSL reaches, is not its.
      piMark(command, 'other')
      expect(await detectInstallMethod(pi, command, context())).toEqual({ kind: 'unknown' })
      piMark('C:\\Users\\me\\.pi\\agent\\bin\\pi.cmd')
      expect(await detectInstallMethod(pi, command, context())).toEqual({ kind: 'unknown' })
      fs.rmSync(path.join(agent, 'install'), { recursive: true })
      expect(await detectInstallMethod(pi, command, context())).toEqual({ kind: 'unknown' })
    },
  )

  it.runIf(process.platform === 'win32')(
    "tells Claude Code's official installer on Windows, which puts the program itself on PATH",
    async () => {
      for (const folder of [path.join(home, '.local', 'bin'), path.join(home, '.claude', 'bin')]) {
        const claude = file(path.join(folder, 'claude.exe'))
        expect(await detectInstallMethod(getCodingTool('claude'), claude, context())).toEqual({
          kind: 'official',
        })
      }
    },
  )

  it('cannot tell a command that is none of these', async () => {
    const command = file(path.join(root, 'manual', 'claude'))
    expect(await detectInstallMethod(getCodingTool('claude'), command, context())).toEqual({
      kind: 'unknown',
    })
    // DeepSeek Harness has no installer but npm.
    const dsh = file(path.join(home, '.local', 'bin', program('dsh')))
    expect(await detectInstallMethod(getCodingTool('deepseek'), dsh, context())).toEqual({
      kind: 'unknown',
    })
  })
})

describe('npmPrefixOf', () => {
  it('tells the global folder a package was installed into, on each platform', () => {
    expect(
      npmPrefixOf(
        '/usr/local/lib/node_modules/@openai/codex/bin/codex.js',
        '@openai/codex',
        'darwin',
      ),
    ).toBe('/usr/local')
    // At the root of the file system, the global folder is the root itself.
    expect(
      npmPrefixOf('/lib/node_modules/@openai/codex/bin/codex.js', '@openai/codex', 'linux'),
    ).toBe('/')
    expect(
      npmPrefixOf(
        '/Users/me/.npm-global/lib/node_modules/@openai/codex/bin/codex.js',
        '@openai/codex',
        'darwin',
      ),
    ).toBe('/Users/me/.npm-global')

    // On Windows the global folder holds packages in `node_modules` itself.
    expect(
      npmPrefixOf(
        'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\bin\\codex.js',
        '@openai/codex',
        'win32',
      ),
    ).toBe('C:\\Users\\me\\AppData\\Roaming\\npm')
    // Node.js's npm installs its packages into the folder of Node.js itself.
    expect(
      npmPrefixOf('D:\\software\\node\\node_modules\\npm\\bin\\npm-cli.js', 'npm', 'win32'),
    ).toBe('D:\\software\\node')
    expect(
      npmPrefixOf(
        'D:\\software\\node\\node_modules\\@openai\\codex\\bin\\codex.js',
        '@openai/codex',
        'win32',
      ),
    ).toBe('D:\\software\\node')

    // A file that is in no global folder.
    expect(npmPrefixOf('/usr/local/bin/claude', '@anthropic-ai/claude-code', 'darwin')).toBeNull()
    expect(npmPrefixOf('C:\\tools\\claude.exe', '@anthropic-ai/claude-code', 'win32')).toBeNull()
    // Another package's file, in the same folder, is no match.
    expect(
      npmPrefixOf(
        '/usr/local/lib/node_modules/other/bin/claude',
        '@anthropic-ai/claude-code',
        'darwin',
      ),
    ).toBeNull()
  })
})
