import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import which from 'which'
import { shownCommand, type AgentLaunchOptions, type AgentsState } from '../../shared/agents'
import { CODING_TOOL_IDS, type CodingToolId } from '../../shared/tools'
import { removeTestFolder } from '../test-support'
import { nodeCommandProgram, writeNodeCommand, writeNodeScript } from '../tools/test-support'
import { ToolService } from '../tools/tool-service'
import { AgentService } from './agent-service'
import { linkCommand, npmCommandsFolder, npmPackagesFolder } from './test-support'

/**
 * Windows, where npm lays out a global folder in a way of its own (see
 * `npmCommandsFolder`).
 */
const windows = process.platform === 'win32'

/** cmd-shim, with which the stand-in npm makes the batch files of commands on Windows, as npm does. */
const CMD_SHIM = createRequire(import.meta.url).resolve('cmd-shim')

/** shell-quote, with which the stand-in npm writes commands elsewhere, as `writeNodeScript` does. */
const SHELL_QUOTE = createRequire(import.meta.url).resolve('shell-quote')

/**
 * A stand-in npm, a Node.js script. `prefix -g` says its global folder;
 * `install -g <package>@latest` installs a stand-in of the package there,
 * laid out as npm lays out a global folder, whose command reports the version
 * in `latest-<command>`, and `install -g <package>@<version>` one that
 * reports that version; `uninstall -g <package>` removes it. A test can
 * add to what it does with `npmScript`, which it runs first; it logs how it
 * was run in `npm.log`: its path, that of the command that runs it (the
 * script without `.cjs`), and its arguments.
 */
const FAKE_NPM = `const fs = require('node:fs')
const path = require('node:path')
const root = __ROOT__
const windows = process.platform === 'win32'
const write = (text) => fs.writeSync(1, text)
const say = (text) => write(text + '\\n')
const complain = (text) => fs.writeSync(2, text + '\\n')
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const self = process.argv[1].replace(/\\.cjs$/, '')
const args = process.argv.slice(2)
fs.appendFileSync(path.join(root, 'npm.log'), [self, ...args].join(' ') + '\\n')
const prefix = fs.realpathSync.native(windows ? path.dirname(self) : path.join(path.dirname(self), '..'))
let spec = null
let pinned = null
const uninstall = args.includes('uninstall')
for (const arg of args) {
  if (arg === 'prefix') {
    say(prefix)
    process.exit(0)
  }
  const named = /^(@[^@/]+[/][^@]+)@(.+)$/.exec(arg)
  if (named) {
    spec = named[1]
    if (named[2] !== 'latest') pinned = named[2]
  } else if (uninstall && arg.startsWith('@')) spec = arg
}

async function install(npmPackage, command, script) {
  const packages = windows ? path.join(prefix, 'node_modules') : path.join(prefix, 'lib', 'node_modules')
  const file = path.join(packages, npmPackage, 'bin', command)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (windows) {
    fs.writeFileSync(file, '#!/usr/bin/env node\\n' + script)
    await require(__CMD_SHIM__)(file, path.join(prefix, command))
    return
  }
  fs.writeFileSync(file + '.cjs', script)
  const run = 'exec ' + require(__SHELL_QUOTE__).quote([process.execPath, file + '.cjs']) + ' "$@"'
  fs.writeFileSync(file, '#!/bin/sh\\n' + run + '\\n')
  fs.chmodSync(file, 0o755)
  const link = path.join(prefix, 'bin', command)
  fs.mkdirSync(path.dirname(link), { recursive: true })
  fs.rmSync(link, { force: true })
  fs.symlinkSync(path.join('..', 'lib', 'node_modules', npmPackage, 'bin', command), link)
}

const commands = {
  '@anthropic-ai/claude-code': 'claude',
  '@openai/codex': 'codex',
  '@opencode/cli': 'opencode',
}

async function main() {
  const script = path.join(root, 'npm-script.cjs')
  if (fs.existsSync(script)) {
    const code = await require(script)({ root, prefix, spec, write, say, complain, sleep, install })
    if (code !== undefined) return code
  }
  const command = commands[spec]
  if (command === undefined) {
    complain('npm error code E404')
    return 1
  }
  if (uninstall) {
    const packages = windows ? path.join(prefix, 'node_modules') : path.join(prefix, 'lib', 'node_modules')
    fs.rmSync(path.join(packages, spec), { recursive: true, force: true })
    for (const name of windows ? [command + '.cmd', command + '.ps1', command] : [path.join('bin', command)]) {
      fs.rmSync(path.join(prefix, name), { force: true })
    }
    say('removed 1 package')
    return 0
  }
  const version = pinned ?? fs.readFileSync(path.join(root, 'latest-' + command), 'utf8')
  const report = JSON.stringify(version + ' (stand-in)\\n')
  await install(spec, command, "require('node:fs').writeSync(1, " + report + ')\\n')
  say('added 1 package')
  return 0
}

main().then((code) => {
  process.exitCode = code
})
`

/** What an install with npm works on, as its operation has it. */
const NPM_INSTALL = { kind: 'install', version: null, route: 'npm', path: null } as const

/** What an update to a version works on, as its operation has it. */
function updateTo(version: string) {
  return { kind: 'update', version, route: null, path: null } as const
}

/** The agents that come in npm packages, as Antigravity CLI does not. */
type NpmAgent = Exclude<CodingToolId, 'antigravity'>

const PACKAGES: Record<NpmAgent, string> = {
  claude: '@anthropic-ai/claude-code',
  codex: '@openai/codex',
  opencode: '@opencode/cli',
  pi: '@earendil-works/pi-coding-agent',
  deepseek: '@deepseek-ai/dsh',
  grok: '@xai-official/grok',
}

let root: string
let home: string
/** The global folder of the computer's npm. */
let prefix: string

function write(file: string, content: string, mode = 0o644): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content, { mode })
}

/** The stand-in npm's script, for the folder of the test. */
function fakeNpm(): string {
  return FAKE_NPM.replace('__ROOT__', JSON.stringify(root))
    .replace('__CMD_SHIM__', JSON.stringify(CMD_SHIM))
    .replace('__SHELL_QUOTE__', JSON.stringify(SHELL_QUOTE))
}

/**
 * Sets what the stand-in npm does first: the body of an async function of
 * `npm`, which has the folder of the test (`root`), the global folder npm
 * installs into (`prefix`), the package asked for (`spec`), `write`, `say`
 * and `complain` to write to its outputs, `sleep`, and `install`, which
 * installs a stand-in of a package's command that runs the script given. A
 * number it returns ends npm with that exit code; otherwise npm goes on.
 */
function npmScript(body: string): void {
  write(
    path.join(root, 'npm-script.cjs'),
    `const fs = require('node:fs')\nconst path = require('node:path')\nmodule.exports = async (npm) => {\n${body}\n}\n`,
  )
}

/** Installs a stand-in of an agent at a version into a global folder, as npm does. */
async function installInto(folder: string, id: NpmAgent, version: string): Promise<void> {
  const script = path.join(npmPackagesFolder(folder), PACKAGES[id], 'bin', id)
  const report = `require('node:fs').writeSync(1, ${JSON.stringify(`${version} (stand-in)\n`)})\n`
  // On Windows the batch file runs the script with node, as npm's packages ask.
  if (windows) write(script, `#!/usr/bin/env node\n${report}`)
  else writeNodeScript(script, report)
  await linkCommand(script, npmCommandsFolder(folder), id)
}

/**
 * The path at which a PATH lookup finds a command in a folder: on Windows,
 * that of its batch file, with the extension spelled as PATHEXT spells it.
 */
function commandIn(folder: string, command: string): string {
  return which.sync(path.join(folder, command))
}

/** The command an operation that runs the stand-in npm with `args` shows. */
function npmCommand(...args: string[]): string {
  const program = nodeCommandProgram(path.join(npmCommandsFolder(prefix), 'npm'))
  return shownCommand([program.file, ...program.args, ...args])
}

function setLatest(id: CodingToolId, version: string): void {
  fs.writeFileSync(path.join(root, `latest-${id}`), version)
}

/** Puts a stand-in node that reports a version first on the login shell PATH. */
function fakeNode(version: string): void {
  write(path.join(home, '.local', 'bin', 'node'), `#!/bin/sh\necho "v${version}"\n`, 0o755)
}

/**
 * Installs a stand-in Claude Code as its official installer does: its
 * versions in ~/.local/share/claude/versions, and its command in ~/.local/bin.
 */
function installOfficialClaude(version: string): void {
  const file = path.join(home, '.local', 'share', 'claude', 'versions', version)
  write(file, `#!/bin/sh\necho "${version} (Claude Code)"\n`, 0o755)
  fs.mkdirSync(path.join(home, '.local', 'bin'), { recursive: true })
  fs.symlinkSync(file, path.join(home, '.local', 'bin', 'claude'))
}

function npmRuns(): string[] {
  const log = path.join(root, 'npm.log')
  return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []
}

beforeEach(async () => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-agents-')))
  home = path.join(root, 'home')
  prefix = path.join(root, 'npm-global')
  fs.mkdirSync(home)
  write(path.join(root, 'fake-npm'), fakeNpm())
  await writeNodeCommand(path.join(npmCommandsFolder(prefix), 'npm'), fakeNpm())
  fs.mkdirSync(npmPackagesFolder(prefix), { recursive: true })
  for (const id of ['claude', 'codex', 'opencode'] as const) setLatest(id, '2.0.0')
})

/** The services the test made, which stop keeping the agents up to date once it ends. */
const services: AgentService[] = []

afterEach(async () => {
  for (const service of services.splice(0)) service.stopUpdateChecks()
  fs.chmodSync(npmPackagesFolder(prefix), 0o755)
  fs.chmodSync(npmCommandsFolder(prefix), 0o755)
  await removeTestFolder(root)
})

function setup(
  options: {
    /** Whether the computer's npm is on the login shell PATH. */
    withNpm?: boolean
    latest?: Partial<Record<CodingToolId, string | null>>
    /** The Node.js versions each latest version needs, where its command runs on Node.js. */
    latestNode?: Partial<Record<CodingToolId, string>>
    sessions?: () => string[]
    /** The platform Hoot runs on, as it is on the computer by default. */
    platform?: NodeJS.Platform
    /** Runs each time the service has the login shell environment read again, before it is. */
    beforeLoginEnvironment?: () => Promise<void>
    /** The versions each agent's version menu offers, and Stable's. */
    releases?: Partial<Record<CodingToolId, { versions: string[]; stable?: string }>>
    /** What the official installer of each agent runs instead: a script for node. */
    installers?: Partial<Record<CodingToolId, string>>
    /** Whether ~/.local/bin, where an official installer may put an agent, is left off PATH. */
    offPath?: boolean
    /** Folders on PATH after the computer's npm's. */
    morePath?: string[]
    /** What reading each agent's launch options gives; launch options offering no model by default. */
    launchOptions?: (id: CodingToolId) => Promise<AgentLaunchOptions | null>
    /** Whether the updates Hoot starts on its own leave an agent alone for now. */
    holdUpdates?: (id: CodingToolId) => boolean
  } = {},
) {
  // ~/.local/bin, where an official installer may put an agent, comes first.
  const loginPath = [
    ...(options.offPath ? [] : [path.join(home, '.local', 'bin')]),
    ...(options.withNpm === false ? [] : [npmCommandsFolder(prefix)]),
    ...(options.morePath ?? []),
    // The system's folders, which a login shell's PATH has on macOS.
    ...(windows ? [] : ['/usr/bin', '/bin']),
  ].join(path.delimiter)
  const loginEnv = { PATH: loginPath, HOME: home }
  const tools = new ToolService({
    shell: '/bin/zsh',
    // On Windows, where no login shell is read, the environment Hoot started with.
    baseEnv: loginEnv,
    cwd: home,
    resolveEnv: async () => ({ ...loginEnv }),
  })
  const latestCalls: string[] = []
  /** The agents whose sessions were closed, in order. */
  const closed: CodingToolId[] = []
  const service = new AgentService({
    detectTools: async () => {
      await options.beforeLoginEnvironment?.()
      return tools.detectWithEnvironment()
    },
    getLoginEnvironment: () => tools.getLoginEnvironment(),
    home,
    latestRelease: async (tool) => {
      latestCalls.push(tool.id)
      const latest = options.latest?.[tool.id]
      if (latest === null) return null
      return { version: latest ?? '2.0.0', node: options.latestNode?.[tool.id] ?? null }
    },
    runningSessions: () => options.sessions?.() ?? [],
    closeSessions: async (id) => {
      closed.push(id)
    },
    releases: async (id) => {
      const offered = options.releases?.[id]
      if (offered === undefined) return null
      return {
        versions: offered.versions.map((version) => ({ version, date: '2026-11-20' })),
        stable: offered.stable ?? null,
        node: new Map(),
      }
    },
    officialInstaller: (id) => {
      const script = options.installers?.[id]
      if (script === undefined) return null
      const file = path.join(root, `install-${id}.cjs`)
      write(file, script)
      return { program: process.execPath, args: [file], shown: `install ${id}` }
    },
    launchOptions: async (id) => (options.launchOptions ? options.launchOptions(id) : offering()),
    holdUpdates: options.holdUpdates,
    now: () => now,
    platform: options.platform,
  })
  services.push(service)
  const states: AgentsState[] = []
  let now = Date.now()
  service.on('changed', (state) => states.push(state))
  const agent = (id: CodingToolId) => {
    const found = service.getState().agents.find((entry) => entry.id === id)
    if (!found) throw new Error(`No ${id}`)
    return found
  }
  /** Settles once the agent's operation has ended. */
  const ended = (id: CodingToolId) =>
    vi.waitFor(
      () => {
        const status = agent(id).operation?.status
        expect(['succeeded', 'failed', 'cancelled']).toContain(status)
        expect(agent(id).checking).toBe(false)
      },
      { timeout: 10_000, interval: 20 },
    )
  return {
    service,
    tools,
    states,
    agent,
    ended,
    latestCalls,
    closed,
    setNow: (value: number) => {
      now = value
    },
  }
}

/** Launch options offering these models, in no effort level. */
function offering(...models: string[]): AgentLaunchOptions {
  return {
    models: models.map((value) => ({ value, label: value, efforts: [] })),
    defaultEfforts: [],
    defaultModel: null,
    defaultEffort: null,
    signedOut: false,
  }
}

/**
 * A service whose readings of the login shell environment wait, from
 * `hold()` on, until `release()`; `reads` counts them.
 */
function heldSetup() {
  let gate: PromiseWithResolvers<void> | null = null
  let reads = 0
  const context = setup({
    beforeLoginEnvironment: async () => {
      reads += 1
      await gate?.promise
    },
  })
  return {
    ...context,
    reads: () => reads,
    hold: () => {
      gate = Promise.withResolvers<void>()
    },
    release: () => gate?.resolve(),
  }
}

describe('AgentService detection', () => {
  it('finds each agent, how it was installed, its version and the latest one', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    await writeNodeCommand(
      path.join(home, '.local', 'bin', 'codex'),
      "require('node:fs').writeSync(1, 'codex-cli 2.0.0\\n')\n",
    )
    const { service, agent, latestCalls } = setup({ latest: { claude: '1.5.0' } })
    expect(agent('claude').checking).toBe(true)
    await service.detect()

    expect(agent('claude')).toMatchObject({
      checking: false,
      installation: {
        path: commandIn(npmCommandsFolder(prefix), 'claude'),
        method: 'npm',
        version: '1.0.0',
      },
      latest: '1.5.0',
      latestFailed: false,
      operation: null,
    })
    const codex = commandIn(path.join(home, '.local', 'bin'), 'codex')
    expect(agent('codex').installation).toMatchObject({
      path: codex,
      displayPath: path.join('~', path.relative(home, codex)),
      method: 'unknown',
      version: '2.0.0',
    })
    expect(agent('opencode').installation).toBeNull()
    expect(service.getState().installTarget).toEqual({
      kind: 'npm',
      prefix,
      displayPrefix: prefix,
    })
    expect(latestCalls.toSorted()).toEqual([...CODING_TOOL_IDS].toSorted())
  })

  // The route depends on the platform alone, which each half sets, whatever the tests run on.
  it('installs with each official installer, with npm where there is none for the platform', () => {
    const onMac = setup({ platform: 'darwin' })
    for (const id of ['claude', 'codex', 'opencode'] as const) {
      expect(onMac.agent(id).installRoute).toBe('official')
    }
    // DeepSeek Harness has an installer for no platform.
    expect(onMac.agent('deepseek').installRoute).toBe('npm')
    const onWindows = setup({ platform: 'win32' })
    expect(onWindows.agent('claude').installRoute).toBe('official')
    // OpenCode 2 has no installer for Windows.
    expect(onWindows.agent('opencode').installRoute).toBe('npm')
  })

  // On Windows the official installers install programs, which no script can stand in for.
  it.skipIf(windows)(
    "can install other versions in place of an official installer's, and uninstall it",
    async () => {
      installOfficialClaude('1.0.0')
      await installInto(prefix, 'codex', '1.0.0')
      const { service, agent } = setup()
      await service.detect()
      expect(agent('claude').installation).toMatchObject({
        method: 'official',
        switchable: true,
        removable: true,
      })
      expect(agent('codex').installation).toMatchObject({
        method: 'npm',
        switchable: true,
        removable: true,
      })
    },
  )

  // Windows has no permissions on folders that keep the user from creating files.
  it.skipIf(windows)(
    'tells an installation by npm whose global folder the user cannot write to',
    async () => {
      await installInto(prefix, 'codex', '1.0.0')
      installOfficialClaude('1.0.0')
      const { service, agent } = setup()
      await service.detect()
      expect(agent('codex').installation?.writable).toBe(true)
      fs.chmodSync(npmPackagesFolder(prefix), 0o555)
      await service.detect()
      expect(agent('codex').installation?.writable).toBe(false)
      // Hoot does not check the folders of the others.
      expect(agent('claude').installation?.writable).toBe(true)
    },
  )

  // On Windows node is a program, node.exe, which no script can stand in for.
  it.skipIf(windows)(
    'tells the Node.js a latest version needs where npm would install it, when the node on the login shell PATH is too old',
    async () => {
      fakeNode('20.19.6')
      await installInto(prefix, 'codex', '1.0.0')
      installOfficialClaude('1.0.0')
      const { service, agent } = setup({
        latestNode: { claude: '>=22.0.0', codex: '>=22.19.0', opencode: '>=22' },
      })
      await service.detect()
      expect(agent('codex').nodeRequirement).toEqual({ range: '>=22.19.0', found: '20.19.6' })
      // Not installed, so Install would install it with npm.
      expect(agent('opencode').nodeRequirement).toEqual({ range: '>=22', found: '20.19.6' })
      // Installed by its official installer, which npm's package does not apply to.
      expect(agent('claude').nodeRequirement).toBeNull()

      fakeNode('24.15.0')
      await service.detect()
      expect(agent('codex').nodeRequirement).toBeNull()
      expect(agent('opencode').nodeRequirement).toBeNull()
    },
  )

  it('no longer finds the agents an earlier Hoot installed in its own folder, ~/.hoot/agents', async () => {
    await installInto(path.join(home, '.hoot', 'agents'), 'codex', '1.0.0')
    const { service, agent } = setup()
    await service.detect()
    expect(agent('codex').installation).toBeNull()
  })

  // Windows has no permissions on folders that keep the user from creating files.
  it.skipIf(windows)(
    "shows that Install needs write access to npm's global folder when the user cannot create files in it",
    async () => {
      const { service } = setup()
      fs.chmodSync(npmPackagesFolder(prefix), 0o555)
      await service.detect()
      expect(service.getState().installTarget).toEqual({
        kind: 'npm-not-writable',
        prefix,
        displayPrefix: prefix,
      })
    },
  )

  it('shows that Install needs Node.js and npm when the login shell PATH has no npm', async () => {
    const { service } = setup({ withNpm: false })
    await service.detect()
    expect(service.getState().installTarget).toEqual({ kind: 'node-required' })
  })

  it('tells an installation that does not run, and keeps what it wrote', async () => {
    await writeNodeCommand(
      path.join(npmCommandsFolder(prefix), 'opencode'),
      "require('node:fs').writeSync(2, 'env: node: not found\\n')\nprocess.exitCode = 127\n",
    )
    const { service, agent } = setup()
    await service.detect()
    expect(agent('opencode').installation).toMatchObject({ method: 'unknown', version: null })
    expect(agent('opencode').installation?.versionOutput).toBe(
      'env: node: not found\nIt exited with code 127.',
    )
  })

  it('says when the latest version could not be read', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    const { service, agent } = setup({ latest: { claude: null } })
    await service.detect()
    expect(agent('claude')).toMatchObject({ latest: null, latestFailed: true })
  })

  it('reads everything again, after a detection under way, for a call made meanwhile', async () => {
    const { service, agent } = setup()
    const first = service.detect()
    await installInto(prefix, 'opencode', '2.0.0')
    const second = service.detect()
    expect(service.detect()).toBe(second)
    await Promise.all([first, second])
    expect(agent('opencode').installation?.version).toBe('2.0.0')
  })
})

describe('AgentService detection times', () => {
  it('detects when the page opens the first time, then only 20 hours after the last detection started', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    const { service, setNow } = setup()
    const start = Date.now()
    setNow(start)
    expect(service.getState().detectedAt).toBeNull()
    service.openPage()
    await vi.waitFor(() => expect(service.getState().detecting).toBe(false), { timeout: 10_000 })
    expect(service.getState().detectedAt).toBe(start)

    // A page opened sooner shows the last results without checking again.
    setNow(start + 20 * 60 * 60 * 1000 - 1)
    service.openPage()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(service.getState().detectedAt).toBe(start)

    setNow(start + 20 * 60 * 60 * 1000)
    service.openPage()
    await vi.waitFor(
      () => expect(service.getState().detectedAt).toBe(start + 20 * 60 * 60 * 1000),
      { timeout: 10_000 },
    )
    await vi.waitFor(() => expect(service.getState().detecting).toBe(false), { timeout: 10_000 })
  })

  it('checks again when Re-detect asks, and counts the 20 hours from that detection', async () => {
    const { service, setNow } = setup()
    const start = Date.now()
    setNow(start)
    await service.detect()
    expect(service.getState().detectedAt).toBe(start)
    setNow(start + 1_000)
    await service.detect()
    expect(service.getState().detectedAt).toBe(start + 1_000)
    service.openPage()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(service.getState().detectedAt).toBe(start + 1_000)
  })
})

/** The values of the models launch options offer. */
const modelsOf = (options: AgentLaunchOptions | null) =>
  options?.models.map((model) => model.value) ?? null

/** How the service reads an agent's launch options. */
type ReadLaunchOptions = (id: CodingToolId) => Promise<AgentLaunchOptions | null>

describe('AgentService launch options', () => {
  it("reads an installed agent's launch options again where they offer no model, as for one signed in since", async () => {
    await installInto(prefix, 'claude', '1.0.0')
    let signedIn = false
    const read = vi.fn<ReadLaunchOptions>(async (id) =>
      id === 'claude' && signedIn ? offering('opus') : { ...offering(), signedOut: true },
    )
    const { service, agent, states } = setup({ launchOptions: read })
    await service.detect()
    expect(agent('claude').launchOptions).toMatchObject({ models: [], signedOut: true })
    expect(agent('claude').readingLaunchOptions).toBe(false)
    // The detection read them, saying so meanwhile.
    expect(
      states.some(
        (state) => state.agents.find((entry) => entry.id === 'claude')?.readingLaunchOptions,
      ),
    ).toBe(true)
    const reads = read.mock.calls.length

    signedIn = true
    service.readModels('claude')
    expect(agent('claude').readingLaunchOptions).toBe(true)
    await vi.waitFor(() => expect(agent('claude').readingLaunchOptions).toBe(false))
    expect(agent('claude').launchOptions).toMatchObject({ signedOut: false })
    expect(modelsOf(agent('claude').launchOptions)).toEqual(['opus'])
    expect(read.mock.calls.slice(reads).map(([id]) => id)).toEqual(['claude'])

    // Nothing is read for one that offers models, nor for one not installed.
    service.readModels('claude')
    service.readModels('codex')
    expect(read).toHaveBeenCalledTimes(reads + 1)
  })

  it('reads nothing before the first detection, nor while they are being read', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    const gate = Promise.withResolvers<void>()
    let held = false
    const read = vi.fn<ReadLaunchOptions>(async () => {
      if (held) await gate.promise
      return offering()
    })
    const { service, agent } = setup({ launchOptions: read })
    service.readModels('claude')
    expect(read).not.toHaveBeenCalled()
    await service.detect()
    const reads = read.mock.calls.length

    held = true
    service.readModels('claude')
    service.readModels('claude')
    expect(read).toHaveBeenCalledTimes(reads + 1)
    gate.resolve()
    await vi.waitFor(() => expect(agent('claude').readingLaunchOptions).toBe(false))
  })

  it('keeps what a detection read over what a reading again started before it gives', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    const held = Promise.withResolvers<void>()
    let claudeReads = 0
    const read = vi.fn<ReadLaunchOptions>(async (id) => {
      if (id !== 'claude') return offering()
      claudeReads += 1
      if (claudeReads === 1) return offering()
      if (claudeReads === 2) {
        await held.promise
        return offering('older')
      }
      return offering('newer')
    })
    const { service, agent } = setup({ launchOptions: read })
    await service.detect()
    service.readModels('claude')
    await service.detect()
    expect(modelsOf(agent('claude').launchOptions)).toEqual(['newer'])
    held.resolve()
    await vi.waitFor(() => expect(agent('claude').readingLaunchOptions).toBe(false))
    expect(modelsOf(agent('claude').launchOptions)).toEqual(['newer'])
  })
})

describe('AgentService installs', () => {
  it("installs with the computer's npm into its global folder", async () => {
    setLatest('claude', '2.1.0')
    const { service, tools, agent, ended } = setup()
    await service.detect()
    service.install('claude', 'npm')
    await ended('claude')
    expect(agent('claude').operation).toEqual({
      ...NPM_INSTALL,
      status: 'succeeded',
      message: '✓ Installed 2.1.0',
    })
    expect(agent('claude').installation).toMatchObject({
      path: commandIn(npmCommandsFolder(prefix), 'claude'),
      method: 'npm',
      version: '2.1.0',
    })
    expect(npmRuns()).toContain(
      `${path.join(npmCommandsFolder(prefix), 'npm')} install -g @anthropic-ai/claude-code@latest --loglevel=http`,
    )
    // The new session menu has it at once.
    expect(tools.getState().tools.find((tool) => tool.id === 'claude')?.available).toBe(true)
  })

  it('fails, saying Node.js and npm are needed, when the computer has no npm', async () => {
    const { service, agent, ended } = setup({ withNpm: false })
    await service.detect()
    service.install('claude', 'npm')
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({
      kind: 'install',
      status: 'failed',
      message: '✕ Install failed: Install needs Node.js and npm',
    })
    // Hoot installed nothing of its own.
    expect(fs.existsSync(path.join(home, '.hoot'))).toBe(false)
  })

  // Windows has no permissions on folders that keep the user from creating files.
  it.skipIf(windows)(
    "fails, saying write access is needed, when the user cannot write to npm's global folder",
    async () => {
      const { service, agent, ended } = setup()
      fs.chmodSync(npmCommandsFolder(prefix), 0o555)
      await service.detect()
      service.install('codex', 'npm')
      await ended('codex')
      expect(agent('codex').operation).toMatchObject({
        kind: 'install',
        status: 'failed',
        message: "✕ Install failed: Install needs write access to npm's folder",
      })
      expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([])
      expect(fs.existsSync(path.join(home, '.hoot'))).toBe(false)
    },
  )

  // On Windows node is a program, node.exe, which no script can stand in for.
  it.skipIf(windows)(
    'fails, saying which Node.js is needed, when the node on the login shell PATH is too old for the latest version',
    async () => {
      fakeNode('20.19.6')
      const { service, agent, ended } = setup({ latestNode: { codex: '>=22.19.0' } })
      await service.detect()
      service.install('codex', 'npm')
      await ended('codex')
      expect(agent('codex').operation).toMatchObject({
        kind: 'install',
        status: 'failed',
        message: '✕ Install failed: 2.0.0 needs Node.js 22.19.0 or later (yours is 20.19.6)',
      })
      expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([])
    },
  )

  // On Windows node is a program, node.exe, which no script can stand in for.
  it.skipIf(windows)(
    'installs when the node on the login shell PATH is new enough for the latest version',
    async () => {
      fakeNode('24.15.0')
      const { service, agent, ended } = setup({ latestNode: { codex: '>=22.19.0' } })
      await service.detect()
      service.install('codex', 'npm')
      await ended('codex')
      expect(agent('codex').operation).toMatchObject({ status: 'succeeded' })
    },
  )

  it('fails when npm fails, with the last lines of what it wrote and all of it', async () => {
    npmScript(`
      for (let i = 1; i <= 6; i++) npm.say('line ' + i)
      // Its outputs are two pipes, which on Windows need not arrive in the order written.
      await npm.sleep(200)
      npm.complain('npm error code E404')
      return 1
    `)
    const { service, agent, ended } = setup()
    await service.detect()
    service.install('opencode', 'npm')
    await ended('opencode')
    expect(agent('opencode').operation).toEqual({
      ...NPM_INSTALL,
      status: 'failed',
      message: '✕ Install failed: npm exited with code 1',
      reason: 'npm exited with code 1',
      tail: ['line 3', 'line 4', 'line 5', 'line 6', 'npm error code E404'],
      output: 'line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nnpm error code E404',
      command: npmCommand('install', '-g', '@opencode/cli@latest', '--loglevel=http'),
      exitCode: 1,
      // The test's clock stands still while npm runs.
      seconds: 0,
    })
    expect(agent('opencode').installation).toBeNull()
  })

  it('fails when npm succeeds but the agent does not run afterwards', async () => {
    npmScript(`
      await npm.install('@opencode/cli', 'opencode', 'process.exitCode = 1\\n')
      return 0
    `)
    const { service, agent, ended } = setup()
    await service.detect()
    service.install('opencode', 'npm')
    await ended('opencode')
    expect(agent('opencode').operation).toMatchObject({
      status: 'failed',
      message: "✕ Install failed: npm finished, but OpenCode doesn't run",
    })
  })

  it('fails when npm succeeds but the agent is not found afterwards', async () => {
    npmScript('return 0')
    const { service, agent, ended } = setup()
    await service.detect()
    service.install('codex', 'npm')
    await ended('codex')
    expect(agent('codex').operation).toMatchObject({
      status: 'failed',
      message: '✕ Install failed: npm finished, but Codex is not found',
    })
  })

  it("reports an operation as running without showing its command's output", async () => {
    npmScript(`
      npm.say('fetching')
      await npm.sleep(1000)
    `)
    const { service, agent, ended } = setup()
    await service.detect()
    service.install('claude', 'npm')
    await vi.waitFor(
      () => expect(agent('claude').operation).toEqual({ ...NPM_INSTALL, status: 'running' }),
      { timeout: 5_000 },
    )
    await ended('claude')
  })
})

describe('AgentService updates', () => {
  it('updates an npm installation in its global folder, and counts the sessions still on the old version', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    setLatest('claude', '2.1.0')
    let sessions = ['s1', 's2', 's3']
    const { service, agent, ended } = setup({ sessions: () => sessions })
    await service.detect()
    service.update('claude')
    // One session ends during the update.
    sessions = ['s1', 's3', 's4']
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({
      kind: 'update',
      status: 'succeeded',
      message: '✓ Updated to 2.1.0. 2 running sessions still use 1.0.0.',
    })
    expect(agent('claude').installation?.version).toBe('2.1.0')
    expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([
      `${path.join(npmCommandsFolder(prefix), 'npm')} install -g @anthropic-ai/claude-code@latest --loglevel=http`,
    ])
  })

  it('fails when the version did not change', async () => {
    await installInto(prefix, 'opencode', '1.0.0')
    npmScript(`
      npm.say('up to date')
      return 0
    `)
    const { service, agent, ended } = setup()
    await service.detect()
    service.update('opencode')
    await ended('opencode')
    expect(agent('opencode').operation).toMatchObject({
      status: 'failed',
      message: '✕ Update failed: npm finished, but the version is still 1.0.0',
      output: 'up to date',
      command: npmCommand('install', '-g', '@opencode/cli@latest', '--loglevel=http'),
      exitCode: 0,
    })
  })

  it('fails when the version afterwards is not newer', async () => {
    await installInto(prefix, 'opencode', '1.0.0')
    setLatest('opencode', '0.9.0')
    const { service, agent, ended } = setup()
    await service.detect()
    service.update('opencode')
    await ended('opencode')
    expect(agent('opencode').operation).toMatchObject({
      status: 'failed',
      message: '✕ Update failed: npm finished, but the version is 0.9.0, not newer than 1.0.0',
    })
  })

  it('fails when the agent is found somewhere else afterwards', async () => {
    await installInto(prefix, 'codex', '1.0.0')
    setLatest('codex', '1.2.0')
    // Meanwhile a Codex comes into a folder that comes first on the login shell PATH.
    const elsewhere = path.join(home, '.local', 'bin')
    await writeNodeCommand(
      path.join(elsewhere, 'codex'),
      "require('node:fs').writeSync(1, '3.0.0\\n')\n",
    )
    const aside = path.join(home, '.local', 'aside')
    fs.renameSync(elsewhere, aside)
    npmScript(`
      if (fs.existsSync(${JSON.stringify(aside)})) {
        fs.renameSync(${JSON.stringify(aside)}, ${JSON.stringify(elsewhere)})
      }
    `)
    const { service, agent, ended } = setup()
    await service.detect()
    service.update('codex')
    await ended('codex')
    const codex = commandIn(elsewhere, 'codex')
    expect(agent('codex').operation).toMatchObject({
      status: 'failed',
      message: `✕ Update failed: npm finished, but Codex is now found at ${path.join('~', path.relative(home, codex))}`,
    })
  })

  it("updates an npm installation in another global folder with that folder's npm, first on PATH", async () => {
    const other = path.join(root, 'other-global')
    await writeNodeCommand(path.join(npmCommandsFolder(other), 'npm'), fakeNpm())
    await installInto(other, 'codex', '1.0.0')
    // Found on the login shell PATH, in the folder of the computer's npm's commands.
    await linkCommand(
      path.join(npmPackagesFolder(other), '@openai', 'codex', 'bin', 'codex'),
      npmCommandsFolder(prefix),
      'codex',
    )
    setLatest('codex', '2.1.0')
    const installPath = path.join(root, 'install-path')
    npmScript(`fs.writeFileSync(${JSON.stringify(installPath)}, process.env.PATH + '\\n')`)
    const { service, agent, ended } = setup()
    await service.detect()
    expect(agent('codex').installation).toMatchObject({
      path: commandIn(npmCommandsFolder(prefix), 'codex'),
      method: 'npm',
      version: '1.0.0',
    })
    service.update('codex')
    await ended('codex')
    expect(agent('codex').operation).toMatchObject({
      status: 'succeeded',
      message: '✓ Updated to 2.1.0',
    })
    expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([
      `${path.join(npmCommandsFolder(other), 'npm')} install -g @openai/codex@latest --loglevel=http`,
    ])
    // So that it runs with the node beside it.
    expect(fs.readFileSync(installPath, 'utf8').split(path.delimiter)[0]).toBe(
      npmCommandsFolder(other),
    )
    expect(fs.readdirSync(npmPackagesFolder(prefix))).toEqual([])
  })

  // Homebrew is macOS's.
  it.skipIf(windows)(
    'upgrades only the Homebrew cask or formula an installation comes from',
    async () => {
      const brewPrefix = path.join(root, 'homebrew')
      const brewLog = path.join(root, 'brew.log')
      const claude = (version: string) =>
        path.join(brewPrefix, 'Caskroom', 'claude-code', version, 'claude')
      const opencode = (version: string) =>
        path.join(brewPrefix, 'Cellar', 'opencode', version, 'bin', 'opencode')
      for (const version of ['1.0.0', '2.0.0']) {
        write(claude(version), `#!/bin/sh\necho "${version} (Claude Code)"\n`, 0o755)
        write(opencode(version), `#!/bin/sh\necho "${version}"\n`, 0o755)
      }
      fs.mkdirSync(path.join(prefix, 'bin'), { recursive: true })
      fs.symlinkSync(claude('1.0.0'), path.join(prefix, 'bin', 'claude'))
      fs.symlinkSync(opencode('1.0.0'), path.join(prefix, 'bin', 'opencode'))
      write(
        path.join(brewPrefix, 'bin', 'brew'),
        [
          '#!/bin/sh',
          `echo "$*" >> ${JSON.stringify(brewLog)}`,
          'case "$3" in',
          `  claude-code) ln -sf ${JSON.stringify(claude('2.0.0'))} ${JSON.stringify(path.join(prefix, 'bin', 'claude'))} ;;`,
          `  opencode) ln -sf ${JSON.stringify(opencode('2.0.0'))} ${JSON.stringify(path.join(prefix, 'bin', 'opencode'))} ;;`,
          'esac',
          '',
        ].join('\n'),
        0o755,
      )
      const { service, agent, ended } = setup()
      await service.detect()
      expect(agent('claude').installation?.method).toBe('homebrew')
      expect(agent('opencode').installation?.method).toBe('homebrew')
      service.update('claude')
      service.update('opencode')
      await ended('claude')
      await ended('opencode')
      for (const id of ['claude', 'opencode'] as const) {
        expect(agent(id).operation).toMatchObject({
          status: 'succeeded',
          message: '✓ Updated to 2.0.0',
        })
      }
      expect(fs.readFileSync(brewLog, 'utf8')).toBe(
        'upgrade --cask claude-code\nupgrade --formula opencode\n',
      )
      expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([])
    },
  )

  // On Windows the official installers install programs, which no script can stand in for.
  // Claude Code's own `update` follows the channel its settings name, which
  // need not be the one Hoot follows: its `install` takes the version.
  it.skipIf(windows)(
    "updates Claude Code's official installation with its own install, to the version",
    async () => {
      const versions = path.join(home, '.local', 'share', 'claude', 'versions')
      write(
        path.join(versions, '1.0.0'),
        `#!/bin/sh\nif [ "$1" = install ]; then echo "$0 $*" >> ${JSON.stringify(path.join(root, 'update.log'))}; ln -sf ${JSON.stringify(versions)}/$2 ${JSON.stringify(path.join(prefix, 'bin', 'claude'))}; exit 0; fi\necho "1.0.0 (Claude Code)"\n`,
        0o755,
      )
      write(path.join(versions, '2.0.0'), '#!/bin/sh\necho "2.0.0 (Claude Code)"\n', 0o755)
      fs.mkdirSync(path.join(prefix, 'bin'), { recursive: true })
      fs.symlinkSync(path.join(versions, '1.0.0'), path.join(prefix, 'bin', 'claude'))
      const { service, agent, ended } = setup()
      await service.detect()
      expect(agent('claude').installation?.method).toBe('official')
      service.update('claude')
      await ended('claude')
      expect(agent('claude').operation).toMatchObject({
        status: 'succeeded',
        message: '✓ Updated to 2.0.0',
      })
      expect(fs.readFileSync(path.join(root, 'update.log'), 'utf8')).toBe(
        `${path.join(prefix, 'bin', 'claude')} install 2.0.0\n`,
      )
    },
  )

  // Windows has no permissions on folders that keep the user from creating files.
  it.skipIf(windows)(
    'does not update an npm installation whose global folder the user cannot write to',
    async () => {
      await installInto(prefix, 'codex', '1.0.0')
      const { service, agent, ended } = setup()
      fs.chmodSync(npmCommandsFolder(prefix), 0o555)
      await service.detect()
      service.update('codex')
      await ended('codex')
      expect(agent('codex').operation).toMatchObject({
        status: 'failed',
        message: "✕ Update failed: npm's folder isn't writable",
      })
      expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([])
    },
  )

  // On Windows node is a program, node.exe, which no script can stand in for.
  it.skipIf(windows)(
    'does not update an npm installation when the node on the login shell PATH is too old for the latest version',
    async () => {
      fakeNode('20.19.6')
      await installInto(prefix, 'codex', '1.0.0')
      const { service, agent, ended } = setup({ latestNode: { codex: '>=22.19.0' } })
      await service.detect()
      service.update('codex')
      await ended('codex')
      expect(agent('codex').operation).toMatchObject({
        status: 'failed',
        message: '✕ Update failed: 2.0.0 needs Node.js 22.19.0 or later (yours is 20.19.6)',
      })
      expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([])
    },
  )

  it('does not update an installation it cannot tell the method of', async () => {
    await writeNodeCommand(
      path.join(npmCommandsFolder(prefix), 'codex'),
      "require('node:fs').writeSync(1, 'codex-cli 1.0.0\\n')\n",
    )
    const { service, agent, ended } = setup()
    await service.detect()
    expect(agent('codex').installation?.method).toBe('unknown')
    service.update('codex')
    await ended('codex')
    expect(agent('codex').operation).toMatchObject({
      status: 'failed',
      message:
        '✕ Update failed: Hoot cannot tell how Codex was installed; update it the way you installed it',
    })
    expect(npmRuns().filter((run) => run.includes('install'))).toEqual([])
  })
})

/** A stand-in npm that runs until it is told to go on, or SIGTERM ends it. */
const SLOW_NPM = `
  process.on('SIGTERM', () => {
    npm.say('stopped')
    process.exit(1)
  })
  fs.appendFileSync(path.join(npm.root, 'started.log'), 'started ' + npm.spec + '\\n')
  for (let i = 0; i < 200 && !fs.existsSync(path.join(npm.root, 'go')); i++) await npm.sleep(50)
`

/** The packages the stand-in npm started installing, in order. */
function started(): string[] {
  const log = path.join(root, 'started.log')
  return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []
}

describe('AgentService Update all', () => {
  it('updates every agent that can be updated, one after another, and lets one be cancelled', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    await installInto(prefix, 'codex', '1.0.0')
    setLatest('claude', '2.0.0')
    setLatest('codex', '2.0.0')
    npmScript(SLOW_NPM)
    const { service, agent, ended } = setup()
    await service.detect()
    service.updateAll()
    await vi.waitFor(() => expect(started()).toHaveLength(1), { timeout: 10_000 })
    expect(agent('claude').operation?.status).toBe('running')
    expect(agent('codex').operation).toEqual({ ...updateTo('2.0.0'), status: 'waiting' })
    service.cancel('codex')
    expect(agent('codex').operation).toEqual({ ...updateTo('2.0.0'), status: 'cancelled' })
    fs.writeFileSync(path.join(root, 'go'), '')
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({ status: 'succeeded' })
    expect(started()).toEqual(['started @anthropic-ai/claude-code'])
  })

  it('leaves out an agent whose install failed, even when a newer version is out', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    setLatest('claude', '2.0.0')
    npmScript(
      `if (npm.spec === '@anthropic-ai/claude-code') { npm.complain('install failed'); return 1 }`,
    )
    const { service, agent, ended } = setup({ latest: { claude: '2.0.0' } })
    await service.detect()
    service.install('claude', 'npm')
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({ ...NPM_INSTALL, status: 'failed' })
    service.updateAll()
    expect(agent('claude').operation).toMatchObject({ ...NPM_INSTALL, status: 'failed' })
  })

  it('leaves out agents with no newer version, no update command or a failed version read', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    await installInto(prefix, 'codex', '1.0.0')
    await writeNodeCommand(
      path.join(npmCommandsFolder(prefix), 'opencode'),
      "require('node:fs').writeSync(1, '1.0.0\\n')\n",
    )
    setLatest('claude', '2.0.0')
    setLatest('codex', '1.0.0')
    setLatest('opencode', '2.0.0')
    npmScript('return 0')
    const { service, agent, ended } = setup({
      latest: { claude: '2.0.0', codex: '1.0.0', opencode: '2.0.0' },
    })
    await service.detect()
    // Codex is up to date; OpenCode was installed where Hoot cannot tell how.
    service.updateAll()
    await ended('claude')
    expect(agent('claude').operation).not.toBeNull()
    expect(agent('codex').operation).toBeNull()
    expect(agent('opencode').operation).toBeNull()
  })
})

describe('AgentService queue and cancelling', () => {
  it('runs one operation at a time, in the order they were asked for', async () => {
    npmScript(SLOW_NPM)
    const { service, agent, ended, states } = setup()
    await service.detect()
    service.install('claude', 'npm')
    service.install('codex', 'npm')
    await vi.waitFor(() => expect(started()).toEqual(['started @anthropic-ai/claude-code']), {
      timeout: 10_000,
    })
    expect(agent('claude').operation?.status).toBe('running')
    expect(agent('codex').operation).toEqual({ ...NPM_INSTALL, status: 'waiting' })
    expect(service.pendingOperations()).toEqual([
      { label: 'Claude Code', kind: 'install', waiting: false },
      { label: 'Codex', kind: 'install', waiting: true },
    ])
    // Asking again changes nothing.
    service.install('claude', 'npm')
    fs.writeFileSync(path.join(root, 'go'), '')
    await ended('claude')
    await ended('codex')
    expect(started()).toEqual(['started @anthropic-ai/claude-code', 'started @openai/codex'])
    for (const state of states) {
      const running = state.agents.filter((entry) => entry.operation?.status === 'running')
      expect(running.length).toBeLessThanOrEqual(1)
    }
  })

  it('cancels a waiting operation without running it', async () => {
    npmScript(SLOW_NPM)
    const { service, agent, ended } = setup()
    await service.detect()
    service.install('claude', 'npm')
    service.install('codex', 'npm')
    service.cancel('codex')
    expect(agent('codex').operation).toEqual({ ...NPM_INSTALL, status: 'cancelled' })
    fs.writeFileSync(path.join(root, 'go'), '')
    await ended('claude')
    expect(agent('claude').operation?.status).toBe('succeeded')
    expect(started()).toEqual(['started @anthropic-ai/claude-code'])
  })

  it('lets a running operation go on to its end when it is cancelled, then starts the next one', async () => {
    npmScript(SLOW_NPM)
    await installInto(prefix, 'claude', '1.0.0')
    setLatest('claude', '2.0.0')
    const { service, agent, ended } = setup()
    await service.detect()
    service.update('claude')
    service.install('codex', 'npm')
    await vi.waitFor(() => expect(started()).toHaveLength(1), { timeout: 10_000 })
    service.cancel('claude')
    expect(agent('claude').operation).toEqual({ ...updateTo('2.0.0'), status: 'running' })
    fs.writeFileSync(path.join(root, 'go'), '')
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({ status: 'succeeded' })
    expect(agent('claude').installation?.version).toBe('2.0.0')
    await ended('codex')
    expect(started()).toEqual(['started @anthropic-ai/claude-code', 'started @openai/codex'])
  })

  // On Windows SIGTERM ends a process at once: no npm there ends its step first.
  it.skipIf(windows)(
    'sends SIGTERM only once, however often Hoot stops it for quitting',
    async () => {
      // Like npm, which ends only once the step under way has, after SIGTERM.
      npmScript(`
        let stopping = false
        process.on('SIGTERM', () => {
          fs.appendFileSync(path.join(npm.root, 'signals.log'), 'TERM\\n')
          stopping = true
        })
        fs.appendFileSync(path.join(npm.root, 'started.log'), 'started ' + npm.spec + '\\n')
        for (let i = 0; i < 200 && !fs.existsSync(path.join(npm.root, 'go')); i++) await npm.sleep(50)
        if (stopping) return 1
      `)
      const { service, agent } = setup()
      await service.detect()
      service.install('claude', 'npm')
      await vi.waitFor(() => expect(started()).toHaveLength(1), { timeout: 10_000 })
      // Stopped by the quit confirmation, then again as Hoot quits.
      const stopped = Promise.all([service.stopAll(), service.stopAll()])
      await vi.waitFor(() => expect(fs.existsSync(path.join(root, 'signals.log'))).toBe(true))
      // Still running: it has not ended its step.
      expect(agent('claude').operation?.status).toBe('running')
      fs.writeFileSync(path.join(root, 'go'), '')
      await stopped
      expect(fs.readFileSync(path.join(root, 'signals.log'), 'utf8')).toBe('TERM\n')
      expect(agent('claude').operation).toEqual({ ...NPM_INSTALL, status: 'cancelled' })
    },
  )

  it('stops every operation for quitting, once the running process has ended', async () => {
    npmScript(SLOW_NPM)
    const { service, agent } = setup()
    await service.detect()
    service.install('claude', 'npm')
    service.install('codex', 'npm')
    await vi.waitFor(() => expect(started()).toHaveLength(1), { timeout: 10_000 })
    await service.stopAll()
    expect(agent('codex').operation).toEqual({ ...NPM_INSTALL, status: 'cancelled' })
    await vi.waitFor(() => expect(agent('claude').operation?.status).toBe('cancelled'))
    expect(npmRuns().filter((run) => run.includes('codex'))).toEqual([])
    expect(service.pendingOperations()).toEqual([])
    expect(started()).toHaveLength(1)
  })

  it('runs nothing asked for once it stops every operation for quitting, until it resumes', async () => {
    npmScript(SLOW_NPM)
    const { service, agent, ended } = setup()
    await service.detect()
    service.install('claude', 'npm')
    await vi.waitFor(() => expect(started()).toHaveLength(1), { timeout: 10_000 })
    const stopping = service.stopAll()
    // Asked for while Hoot waits for the running one to end, and after.
    service.install('codex', 'npm')
    expect(agent('codex').operation).toEqual({ ...NPM_INSTALL, status: 'cancelled' })
    await stopping
    service.install('opencode', 'npm')
    expect(agent('opencode').operation).toEqual({ ...NPM_INSTALL, status: 'cancelled' })
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(service.pendingOperations()).toEqual([])
    expect(started()).toEqual(['started @anthropic-ai/claude-code'])
    expect(npmRuns().filter((run) => / -g (@openai|@opencode)/.test(run))).toEqual([])

    // Hoot keeps running after all, as when restarting into an update fails.
    service.resume()
    fs.writeFileSync(path.join(root, 'go'), '')
    service.install('codex', 'npm')
    await ended('codex')
    expect(agent('codex').operation).toEqual({
      ...NPM_INSTALL,
      status: 'succeeded',
      message: '✓ Installed 2.0.0',
    })
  })

  it('waits for the result of a command that has ended, for quitting, and leaves nothing pending', async () => {
    const { service, agent, reads, hold, release } = heldSetup()
    await service.detect()
    hold()
    const before = reads()
    service.install('claude', 'npm')
    service.install('codex', 'npm')
    await vi.waitFor(() => expect(reads()).toBe(before + 1), { timeout: 10_000 })
    let stopped = false
    const stopping = service.stopAll().then(() => {
      stopped = true
    })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(stopped).toBe(false)
    release()
    await stopping
    expect(agent('claude').operation).toMatchObject({ status: 'succeeded' })
    expect(agent('codex').operation).toEqual({ ...NPM_INSTALL, status: 'cancelled' })
    expect(service.pendingOperations()).toEqual([])
    expect(npmRuns().filter((run) => run.includes('codex'))).toEqual([])
  })
})

describe('AgentService official installers', () => {
  it('installs with the official installer, and fails with its output where it fails', async () => {
    // The stand-in installer puts a stand-in in ~/.local/bin, as Claude Code's
    // installer does. On Windows, where that is a program, the batch file npm
    // makes for a script stands in for it, as Hoot runs no other batch file.
    const claude = path.join(home, '.local', 'bin', 'claude')
    const putClaude = windows
      ? `const script = ${JSON.stringify(`${claude}.cjs`)}
fs.writeFileSync(script, "#!/usr/bin/env node\\nconsole.log('2.0.0 (Claude Code)')\\n")
require(${JSON.stringify(CMD_SHIM)})(script, ${JSON.stringify(claude)}).then(() => console.log('Installed'))`
      : `fs.writeFileSync(${JSON.stringify(claude)}, '#!/bin/sh\\necho "2.0.0 (Claude Code)"\\n', { mode: 0o755 })
console.log('Installed')`
    const { service, agent, ended } = setup({
      installers: {
        claude: `const fs = require('node:fs')
fs.mkdirSync(${JSON.stringify(path.dirname(claude))}, { recursive: true })
${putClaude}`,
        codex: `console.error("curl: (28) Failed to connect to chatgpt.com port 443")
process.exitCode = 28`,
      },
    })
    await service.detect()
    service.install('claude')
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({
      kind: 'install',
      route: 'official',
      status: 'succeeded',
      message: '✓ Installed 2.0.0',
    })
    service.install('codex')
    await ended('codex')
    expect(agent('codex').operation).toMatchObject({
      kind: 'install',
      route: 'official',
      status: 'failed',
      command: 'install codex',
      exitCode: 28,
      output: 'curl: (28) Failed to connect to chatgpt.com port 443',
    })
    // npm, which the failure offers instead.
    service.install('codex', 'npm')
    await ended('codex')
    expect(agent('codex').operation).toMatchObject({ route: 'npm', status: 'succeeded' })
    expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([
      `${path.join(npmCommandsFolder(prefix), 'npm')} install -g @openai/codex@latest --loglevel=http`,
    ])
  })

  // On Windows Hoot tells Claude Code's official installation by its program,
  // claude.exe, which no script can stand in for.
  it.skipIf(windows)(
    'finds an agent its official installer put in a folder the login shell PATH lacks',
    async () => {
      installOfficialClaude('1.0.0')
      const { service, agent } = setup({ withNpm: false, offPath: true })
      await service.detect()
      expect(agent('claude').installation).toMatchObject({ method: 'official', version: '1.0.0' })
    },
  )
})

describe('AgentService versions', () => {
  it('stays on a version it installs with npm, and follows the latest again', async () => {
    await installInto(prefix, 'claude', '2.1.330')
    setLatest('claude', '2.1.332')
    const { service, agent, ended } = setup({
      latest: { claude: '2.1.332' },
      releases: { claude: { versions: ['2.1.332', '2.1.330', '2.1.326'] } },
    })
    await service.detect()
    await vi.waitFor(() => expect(agent('claude').releases).toHaveLength(3))
    service.setFollow('claude', { kind: 'stay', version: '2.1.326' })
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({
      kind: 'switch',
      version: '2.1.326',
      status: 'succeeded',
      message: '✓ Switched to 2.1.326',
    })
    expect(agent('claude').installation?.version).toBe('2.1.326')
    expect(agent('claude').follow).toEqual({ kind: 'stay', version: '2.1.326' })
    // Staying, it is left out of Update all, and Update does nothing.
    const runs = npmRuns().length
    service.updateAll()
    service.update('claude')
    expect(agent('claude').operation?.status).toBe('succeeded')
    expect(npmRuns()).toHaveLength(runs)
    // Following the latest again updates it.
    service.setFollow('claude', { kind: 'latest' })
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({ kind: 'update', status: 'succeeded' })
    expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([
      `${path.join(npmCommandsFolder(prefix), 'npm')} install -g @anthropic-ai/claude-code@2.1.326 --loglevel=http`,
      `${path.join(npmCommandsFolder(prefix), 'npm')} install -g @anthropic-ai/claude-code@latest --loglevel=http`,
    ])
  })

  it('never stays on a version older than the oldest Hoot works with', async () => {
    await installInto(prefix, 'opencode', '2.0.32')
    const { service, agent } = setup({ latest: { opencode: '2.4.2' } })
    await service.detect()
    service.setFollow('opencode', { kind: 'stay', version: '2.0.32' })
    expect(agent('opencode').follow).toEqual({ kind: 'latest' })
    expect(agent('opencode').operation).toBeNull()
  })

  it('stays on the installed version without installing anything', async () => {
    await installInto(prefix, 'codex', '2.0.0')
    const { service, agent } = setup({ latest: { codex: '2.1.0' } })
    await service.detect()
    service.setFollow('codex', { kind: 'stay', version: '2.0.0' })
    expect(agent('codex').follow).toEqual({ kind: 'stay', version: '2.0.0' })
    expect(agent('codex').operation).toBeNull()
  })

  it("follows Claude Code's Stable, never installing an older version", async () => {
    await installInto(prefix, 'claude', '1.0.0')
    const { service, agent, ended } = setup({
      latest: { claude: '2.1.0' },
      releases: { claude: { versions: ['2.1.0', '2.0.0', '1.0.0'], stable: '2.0.0' } },
      // Codex has no Stable.
    })
    await service.detect()
    await vi.waitFor(() => expect(agent('claude').stable).toBe('2.0.0'))
    service.setFollow('codex', { kind: 'stable' })
    expect(agent('codex').follow).toEqual({ kind: 'latest' })
    service.setFollow('claude', { kind: 'stable' })
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({
      kind: 'update',
      version: '2.0.0',
      status: 'succeeded',
    })
    expect(agent('claude').installation?.version).toBe('2.0.0')
    expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([
      `${path.join(npmCommandsFolder(prefix), 'npm')} install -g @anthropic-ai/claude-code@2.0.0 --loglevel=http`,
    ])
  })

  it.skipIf(windows)(
    'keeps Antigravity CLI on its latest version, which its own update installs, its updater off as Hoot reads its version',
    async () => {
      // As its installer leaves it: its program in ~/.local/bin, which says its version
      // until `agy update` puts another in its place.
      const state = path.join(root, 'agy-version')
      const log = path.join(root, 'agy.log')
      fs.writeFileSync(state, '1.5.18')
      await writeNodeCommand(
        path.join(home, '.local', 'bin', 'agy'),
        [
          "const fs = require('node:fs')",
          `const state = ${JSON.stringify(state)}`,
          `fs.appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(' ') + ' ' + (process.env.AGY_CLI_DISABLE_AUTO_UPDATE ?? '-') + '\\n')`,
          "if (process.argv[2] === '--version') fs.writeSync(1, fs.readFileSync(state, 'utf8') + '\\n')",
          "else if (process.argv[2] === 'update') fs.writeFileSync(state, '1.6.0')",
          '',
        ].join('\n'),
      )
      const { service, agent, ended, latestCalls } = setup({
        latest: { antigravity: '1.6.0' },
        releases: { antigravity: { versions: ['1.6.0', '1.5.18'] } },
      })
      await service.detect()
      expect(latestCalls).toContain('antigravity')
      expect(agent('antigravity')).toMatchObject({
        installation: { method: 'official', version: '1.5.18', switchable: false, removable: true },
        latest: '1.6.0',
        follow: { kind: 'latest' },
        installRoute: 'official',
      })
      // Its versions are not read: Hoot can install its latest alone, and stays on none.
      service.setFollow('antigravity', { kind: 'stay', version: '1.5.18' })
      expect(agent('antigravity').follow).toEqual({ kind: 'latest' })
      expect(agent('antigravity').operation).toBeNull()
      expect(agent('antigravity').releases).toBeNull()

      service.update('antigravity')
      await ended('antigravity')
      expect(agent('antigravity').operation).toMatchObject({
        kind: 'update',
        version: '1.6.0',
        status: 'succeeded',
      })
      expect(agent('antigravity').installation?.version).toBe('1.6.0')
      // Its own update runs as the user's environment has it; Hoot's readings of its version, without its updater.
      expect(fs.readFileSync(log, 'utf8').trim().split('\n')).toEqual([
        '--version true',
        'update -',
        '--version true',
      ])
    },
  )

  it('goes back to the version it stays on where another has taken its place', async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    const { service, agent, ended } = setup()
    await service.detect()
    service.setFollow('opencode', { kind: 'stay', version: '2.1.0' })
    // Something outside Hoot updates it.
    await installInto(prefix, 'opencode', '2.4.0')
    await service.detect()
    expect(agent('opencode').installation?.version).toBe('2.4.0')
    service.restore('opencode')
    await ended('opencode')
    expect(agent('opencode').operation).toMatchObject({ kind: 'switch', status: 'succeeded' })
    expect(agent('opencode').installation?.version).toBe('2.1.0')
  })
})

describe('AgentService copies and uninstalling', () => {
  it('finds the other copies on PATH, and uninstalls one, leaving the sessions of the one in use', async () => {
    const other = path.join(root, 'other-global')
    await writeNodeCommand(path.join(npmCommandsFolder(other), 'npm'), fakeNpm())
    await installInto(prefix, 'claude', '2.0.0')
    await installInto(other, 'claude', '1.0.0')
    const { service, agent, ended, closed } = setup({ morePath: [npmCommandsFolder(other)] })
    await service.detect()
    const copy = commandIn(npmCommandsFolder(other), 'claude')
    expect(agent('claude').copies).toEqual([
      { path: copy, version: '1.0.0', runs: true, removable: true },
    ])
    service.uninstall('claude', copy)
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({
      kind: 'uninstall',
      version: '1.0.0',
      path: copy,
      status: 'succeeded',
    })
    expect(closed).toEqual([])
    expect(agent('claude').copies).toEqual([])
    expect(agent('claude').installation?.version).toBe('2.0.0')
  })

  it('closes the sessions of the copy in use before uninstalling it, and the next copy takes over', async () => {
    const other = path.join(root, 'other-global')
    await writeNodeCommand(path.join(npmCommandsFolder(other), 'npm'), fakeNpm())
    await installInto(prefix, 'codex', '2.0.0')
    await installInto(other, 'codex', '1.0.0')
    const { service, agent, ended, closed } = setup({ morePath: [npmCommandsFolder(other)] })
    await service.detect()
    service.setFollow('codex', { kind: 'stay', version: '2.0.0' })
    const inUse = agent('codex').installation?.path ?? ''
    service.uninstall('codex', inUse)
    await ended('codex')
    expect(agent('codex').operation).toMatchObject({ kind: 'uninstall', status: 'succeeded' })
    expect(closed).toEqual(['codex'])
    expect(agent('codex').installation?.version).toBe('1.0.0')
    // It no longer stays on the version that is gone.
    expect(agent('codex').follow).toEqual({ kind: 'latest' })
  })

  // On Windows the official installers install programs, which no script can stand in for.
  it.skipIf(windows)("removes the files of Claude Code's official installer", async () => {
    installOfficialClaude('1.0.0')
    const { service, agent, ended } = setup()
    await service.detect()
    service.uninstall('claude', agent('claude').installation?.path ?? '')
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({
      status: 'succeeded',
      message: '✓ Uninstalled',
    })
    expect(agent('claude').installation).toBeNull()
    expect(fs.existsSync(path.join(home, '.local', 'share', 'claude'))).toBe(false)
  })
})

/** Has the stand-in npm fail at whatever it is asked to do, as one that cannot reach its registry. */
function failNpm(): void {
  npmScript(`
    npm.complain('npm error code ECONNRESET')
    return 1
  `)
}

/** Removes an agent's command from a global folder, as uninstalling it outside Hoot does. */
function removeFrom(folder: string, id: NpmAgent): void {
  fs.rmSync(commandIn(npmCommandsFolder(folder), id))
}

describe('AgentService operations with nothing left to do', () => {
  it.each(['2.2.0', '2.3.0'])(
    'shows a failed update until the agent is updated outside Hoot, as to %s',
    async (version) => {
      await installInto(prefix, 'opencode', '2.1.0')
      failNpm()
      const { service, agent, ended } = setup({ latest: { opencode: '2.2.0' } })
      await service.detect()
      service.update('opencode')
      await ended('opencode')
      // Read again, the agent still needs it.
      await service.detect()
      expect(agent('opencode').operation).toMatchObject({ ...updateTo('2.2.0'), status: 'failed' })
      await installInto(prefix, 'opencode', version)
      await service.detect()
      expect(agent('opencode')).toMatchObject({ installation: { version }, operation: null })
    },
  )

  it('shows a failed update or switch no longer once the agent is uninstalled outside Hoot', async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    await installInto(prefix, 'codex', '2.0.0')
    failNpm()
    const { service, agent, ended } = setup({ latest: { opencode: '2.2.0' } })
    await service.detect()
    service.update('opencode')
    service.setFollow('codex', { kind: 'stay', version: '1.9.0' })
    await ended('opencode')
    await ended('codex')
    expect(agent('opencode').operation).toMatchObject({ kind: 'update', status: 'failed' })
    expect(agent('codex').operation).toMatchObject({ kind: 'switch', status: 'failed' })
    removeFrom(prefix, 'opencode')
    removeFrom(prefix, 'codex')
    await service.detect()
    // Their rows offer Install again.
    expect(agent('opencode')).toMatchObject({ installation: null, operation: null })
    expect(agent('codex')).toMatchObject({ installation: null, operation: null })
  })

  it('shows a failed install until the agent is installed outside Hoot', async () => {
    failNpm()
    const { service, agent, ended } = setup()
    await service.detect()
    service.install('codex', 'npm')
    await ended('codex')
    await service.detect()
    expect(agent('codex').operation).toMatchObject({ ...NPM_INSTALL, status: 'failed' })
    await installInto(prefix, 'codex', '2.0.0')
    await service.detect()
    expect(agent('codex')).toMatchObject({ installation: { version: '2.0.0' }, operation: null })
  })

  it('shows a failed switch until the agent has its version', async () => {
    await installInto(prefix, 'codex', '2.0.0')
    failNpm()
    const { service, agent, ended } = setup()
    await service.detect()
    service.setFollow('codex', { kind: 'stay', version: '1.9.0' })
    await ended('codex')
    // Another version than the one asked for leaves it to do.
    await installInto(prefix, 'codex', '1.8.0')
    await service.detect()
    expect(agent('codex').operation).toMatchObject({
      kind: 'switch',
      version: '1.9.0',
      status: 'failed',
    })
    await installInto(prefix, 'codex', '1.9.0')
    await service.detect()
    expect(agent('codex')).toMatchObject({ installation: { version: '1.9.0' }, operation: null })
  })

  it('shows a failed uninstall until the copy is gone', async () => {
    const other = path.join(root, 'other-global')
    await writeNodeCommand(path.join(npmCommandsFolder(other), 'npm'), fakeNpm())
    await installInto(prefix, 'claude', '2.0.0')
    await installInto(other, 'claude', '1.0.0')
    failNpm()
    const { service, agent, ended } = setup({ morePath: [npmCommandsFolder(other)] })
    await service.detect()
    service.uninstall('claude', commandIn(npmCommandsFolder(other), 'claude'))
    await ended('claude')
    await service.detect()
    expect(agent('claude').operation).toMatchObject({ kind: 'uninstall', status: 'failed' })
    removeFrom(other, 'claude')
    await service.detect()
    expect(agent('claude')).toMatchObject({
      installation: { version: '2.0.0' },
      copies: [],
      operation: null,
    })
  })

  it('shows a failure no longer once the user picks another version that needs nothing installed', async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    await installInto(prefix, 'codex', '2.0.0')
    failNpm()
    const { service, agent, ended } = setup({ latest: { opencode: '2.2.0', codex: '2.0.0' } })
    await service.detect()
    service.update('opencode')
    service.setFollow('codex', { kind: 'stay', version: '1.9.0' })
    await ended('opencode')
    await ended('codex')
    service.setFollow('opencode', { kind: 'stay', version: '2.1.0' })
    expect(agent('opencode').operation).toBeNull()
    service.setFollow('codex', { kind: 'latest' })
    expect(agent('codex').operation).toBeNull()
  })

  it('never runs a waiting update whose version is installed outside Hoot meanwhile', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    await installInto(prefix, 'codex', '1.0.0')
    npmScript(SLOW_NPM)
    const { service, agent, ended } = setup()
    await service.detect()
    service.updateAll()
    await vi.waitFor(() => expect(started()).toHaveLength(1), { timeout: 10_000 })
    expect(agent('codex').operation).toEqual({ ...updateTo('2.0.0'), status: 'waiting' })
    const ready = service.ready('codex')
    await installInto(prefix, 'codex', '2.0.0')
    await service.detect()
    expect(agent('codex')).toMatchObject({ installation: { version: '2.0.0' }, operation: null })
    expect(service.pendingOperations()).toEqual([
      { label: 'Claude Code', kind: 'update', waiting: false },
    ])
    // Its sessions no longer wait for it to start.
    await ready
    fs.writeFileSync(path.join(root, 'go'), '')
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({ status: 'succeeded' })
    expect(started()).toEqual(['started @anthropic-ai/claude-code'])
    // The queue goes on with what is asked for next.
    service.install('opencode', 'npm')
    await ended('opencode')
    expect(agent('opencode').operation).toMatchObject({ kind: 'install', status: 'succeeded' })
  })
})

describe('AgentService keeping agents up to date', () => {
  it('looks for newer versions 30 seconds after it starts keeping them up to date, then every hour', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const { service } = setup()
      const look = vi.spyOn(service, 'checkForUpdates').mockResolvedValue(undefined)
      service.startUpdateChecks()
      vi.advanceTimersByTime(29_999)
      expect(look).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(look).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(60 * 60 * 1000 - 1)
      expect(look).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(1)
      expect(look).toHaveBeenCalledTimes(2)
      // Starting again starts nothing more, and stopping stops it.
      service.startUpdateChecks()
      vi.advanceTimersByTime(60 * 60 * 1000)
      expect(look).toHaveBeenCalledTimes(3)
      service.stopUpdateChecks()
      vi.advanceTimersByTime(2 * 60 * 60 * 1000)
      expect(look).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('updates an agent that follows its latest version once a newer one is out, reading where it is first', async () => {
    await installInto(prefix, 'claude', '1.0.0')
    const latest: Partial<Record<CodingToolId, string>> = { claude: '1.0.0' }
    let reads = 0
    const { service, agent, ended } = setup({
      latest,
      beforeLoginEnvironment: async () => {
        reads += 1
      },
    })
    service.startUpdateChecks()
    // The first look reads where the agents are, as no detection has yet.
    await service.checkForUpdates()
    expect(reads).toBe(1)
    expect(agent('claude')).toMatchObject({
      installation: { version: '1.0.0' },
      latest: '1.0.0',
      operation: null,
    })
    // With nothing newer out, a look reads the latest versions alone.
    await service.checkForUpdates()
    expect(reads).toBe(1)
    expect(agent('claude').operation).toBeNull()

    latest.claude = '2.0.0'
    setLatest('claude', '2.0.0')
    await service.checkForUpdates()
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({ ...updateTo('2.0.0'), status: 'succeeded' })
    expect(agent('claude').installation?.version).toBe('2.0.0')
    // Read again before the update, and after it, as after every operation.
    expect(reads).toBe(3)
    expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([
      `${path.join(npmCommandsFolder(prefix), 'npm')} install -g @anthropic-ai/claude-code@latest --loglevel=http`,
    ])
  })

  it('updates nothing outdated that something else has updated since it was last read', async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    const latest: Partial<Record<CodingToolId, string>> = { opencode: '2.1.0' }
    const { service, agent } = setup({ latest })
    service.startUpdateChecks()
    await service.checkForUpdates()
    // As OpenCode's own `/update` in a terminal would.
    await installInto(prefix, 'opencode', '2.2.0')
    latest.opencode = '2.2.0'
    await service.checkForUpdates()
    expect(agent('opencode').installation?.version).toBe('2.2.0')
    expect(agent('opencode').operation).toBeNull()
    expect(npmRuns().filter((run) => run.includes('install'))).toEqual([])
  })

  it('leaves an agent that stays on a version, and one it cannot tell how it was installed', async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    await writeNodeCommand(
      path.join(npmCommandsFolder(prefix), 'codex'),
      "require('node:fs').writeSync(1, 'codex-cli 0.170.0\\n')\n",
    )
    const { service, agent } = setup({ latest: { opencode: '2.2.0', codex: '0.174.0' } })
    service.setFollow('opencode', { kind: 'stay', version: '2.1.0' })
    service.startUpdateChecks()
    await service.checkForUpdates()
    expect(agent('codex').installation?.method).toBe('unknown')
    expect(agent('opencode').operation).toBeNull()
    expect(agent('codex').operation).toBeNull()
    expect(npmRuns().filter((run) => run.includes('install'))).toEqual([])
  })

  it("updates Claude Code that follows Stable to Stable's version, which it reads each time", async () => {
    await installInto(prefix, 'claude', '1.0.0')
    const releases = { claude: { versions: ['2.1.0', '2.0.0', '1.0.0'], stable: '1.0.0' } }
    const { service, agent, ended } = setup({ latest: { claude: '2.1.0' }, releases })
    service.setFollow('claude', { kind: 'stable' })
    service.startUpdateChecks()
    await service.checkForUpdates()
    expect(agent('claude')).toMatchObject({ stable: '1.0.0', operation: null })
    releases.claude.stable = '2.0.0'
    await service.checkForUpdates()
    await ended('claude')
    expect(agent('claude').operation).toMatchObject({ ...updateTo('2.0.0'), status: 'succeeded' })
    expect(npmRuns().filter((run) => run.includes(' install '))).toEqual([
      `${path.join(npmCommandsFolder(prefix), 'npm')} install -g @anthropic-ai/claude-code@2.0.0 --loglevel=http`,
    ])
  })

  it('updates what a detection finds out of date, once it keeps the agents up to date', async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    setLatest('opencode', '2.2.0')
    const { service, agent, ended } = setup({ latest: { opencode: '2.2.0' } })
    await service.detect()
    expect(agent('opencode').operation).toBeNull()
    service.startUpdateChecks()
    await service.detect()
    await ended('opencode')
    expect(agent('opencode').operation).toMatchObject({ ...updateTo('2.2.0'), status: 'succeeded' })
  })

  it('leaves an agent whose updates are held for now, and updates it at a later look', async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    setLatest('opencode', '2.2.0')
    let held = true
    const { service, agent, ended } = setup({
      latest: { opencode: '2.2.0' },
      holdUpdates: () => held,
    })
    service.startUpdateChecks()
    await service.checkForUpdates()
    expect(agent('opencode').operation).toBeNull()
    held = false
    await service.checkForUpdates()
    await ended('opencode')
    expect(agent('opencode').operation).toMatchObject({ status: 'succeeded' })
  })

  it('tries an update that failed again at the next look', async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    setLatest('opencode', '2.2.0')
    npmScript(`
      const once = path.join(npm.root, 'failed-once')
      if (!fs.existsSync(once)) {
        fs.writeFileSync(once, '')
        npm.complain('npm error code ECONNRESET')
        return 1
      }
    `)
    const { service, agent, ended } = setup({ latest: { opencode: '2.2.0' } })
    service.startUpdateChecks()
    await service.checkForUpdates()
    await ended('opencode')
    expect(agent('opencode').operation).toMatchObject({ ...updateTo('2.2.0'), status: 'failed' })
    await service.checkForUpdates()
    expect(agent('opencode').operation?.status).not.toBe('failed')
    await ended('opencode')
    expect(agent('opencode').operation).toMatchObject({ ...updateTo('2.2.0'), status: 'succeeded' })
  })

  it('shows a failed update no longer once a look finds it done outside Hoot, and runs nothing', async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    failNpm()
    const { service, agent, ended } = setup({ latest: { opencode: '2.2.0' } })
    service.startUpdateChecks()
    await service.checkForUpdates()
    await ended('opencode')
    expect(agent('opencode').operation).toMatchObject({ ...updateTo('2.2.0'), status: 'failed' })
    await installInto(prefix, 'opencode', '2.2.0')
    await service.checkForUpdates()
    expect(agent('opencode')).toMatchObject({
      installation: { version: '2.2.0' },
      operation: null,
    })
    expect(npmRuns().filter((run) => run.includes(' install '))).toHaveLength(1)
  })

  it('lets a session start once an update has ended, without waiting for an uninstall', async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    setLatest('opencode', '2.2.0')
    npmScript(SLOW_NPM)
    const { service, agent, ended } = setup({ latest: { opencode: '2.2.0' } })
    await service.detect()
    await service.ready('opencode')
    service.update('opencode')
    let ready = false
    const waiting = service.ready('opencode').then(() => {
      ready = true
    })
    await vi.waitFor(() => expect(started()).toHaveLength(1), { timeout: 10_000 })
    expect(ready).toBe(false)
    fs.writeFileSync(path.join(root, 'go'), '')
    await waiting
    expect(agent('opencode').operation).toMatchObject({ kind: 'update', status: 'succeeded' })

    fs.rmSync(path.join(root, 'go'))
    service.uninstall('opencode', agent('opencode').installation?.path ?? '')
    await vi.waitFor(() => expect(started()).toHaveLength(2), { timeout: 10_000 })
    // It closes the sessions first, which waits for those starting.
    await service.ready('opencode')
    expect(agent('opencode').operation).toMatchObject({ kind: 'uninstall', status: 'running' })
    fs.writeFileSync(path.join(root, 'go'), '')
    await ended('opencode')
  })

  it("leaves an agent's own updater on in its sessions only where Hoot does not keep it up to date, or cannot", async () => {
    await installInto(prefix, 'opencode', '2.1.0')
    await writeNodeCommand(
      path.join(npmCommandsFolder(prefix), 'codex'),
      "require('node:fs').writeSync(1, 'codex-cli 0.170.0\\n')\n",
    )
    const { service } = setup()
    // Before Hoot keeps the agents up to date, those that follow their latest versions do.
    expect(service.updatesItself('opencode')).toBe(true)
    service.setFollow('claude', { kind: 'stable' })
    expect(service.updatesItself('claude')).toBe(false)
    service.startUpdateChecks()
    // Hoot updates them, also before it has read how they were installed.
    expect(service.updatesItself('opencode')).toBe(false)
    await service.detect()
    expect(service.updatesItself('opencode')).toBe(false)
    expect(service.updatesItself('claude')).toBe(false)
    // It cannot tell how this Codex was installed, and so cannot update it.
    expect(service.updatesItself('codex')).toBe(true)
  })
})
