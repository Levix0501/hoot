import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AgentLaunchOptions } from '../../shared/agents'
import { removeTestFolder } from '../test-support'
import {
  piAgentFolder,
  piInstallFiles,
  piInstallRoot,
  piModelsOf,
  piSessionFolders,
  readPiLaunchOptions,
} from './pi'
import type { CommandResult } from './processes'

/** Lines of what `pi --list-models` 1.8.0 prints, as it pads its columns. */
const MODELS = [
  'provider   model                      context  max-out  thinking  images',
  'anthropic  claude-haiku-4-5           200K     64K      yes       yes   ',
  'anthropic  claude-opus-4-5            200K     64K      yes       yes   ',
  'deepseek   deepseek-flash             1M       384K     yes       yes   ',
  'openai     gpt-4.1                    1.0M     32.8K    no        yes   ',
  '',
].join('\n')

/** What `pi --list-models` 1.8.0 prints, and exits 0 with, while it has no provider to reach. */
const NO_MODELS = [
  'No models available. Use /login to log into a provider via OAuth or API key. See:',
  '  /usr/local/lib/node_modules/@earendil-works/pi-coding-agent/docs/providers.md',
  '',
].join('\n')

const THINKING = ['minimal', 'low', 'medium', 'high']

/** A program that stands in for Pi, which runs as it is on every system, a Windows one too. */
const PROGRAM = process.execPath

function result(code: number, stdout: string): CommandResult {
  return { code, signal: null, error: null, stdout, output: stdout, timedOut: false }
}

let root: string

beforeAll(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-pi-')))
})

afterAll(() => removeTestFolder(root))

function write(file: string, text: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, { mode: 0o755 })
  return file
}

describe('piAgentFolder', () => {
  it('is where PI_CODING_AGENT_DIR says, with `~` for the home folder, else ~/.pi/agent', () => {
    expect(piAgentFolder('/home/me', {}, 'darwin')).toBe('/home/me/.pi/agent')
    expect(piAgentFolder('/home/me', { PI_CODING_AGENT_DIR: '/data/pi' }, 'darwin')).toBe(
      '/data/pi',
    )
    expect(piAgentFolder('/home/me', { PI_CODING_AGENT_DIR: '~/pi' }, 'darwin')).toBe('/home/me/pi')
    // Pi would take a relative one from wherever it starts.
    expect(piAgentFolder('/home/me', { PI_CODING_AGENT_DIR: 'pi' }, 'darwin')).toBe(
      '/home/me/.pi/agent',
    )
    expect(piAgentFolder('C:\\Users\\me', { pi_coding_agent_dir: '~\\pi-agent' }, 'win32')).toBe(
      'C:\\Users\\me\\pi-agent',
    )
  })
})

describe('piModelsOf', () => {
  it('reads each model with its provider, as `--model` takes it, and the levels of one that thinks', () => {
    expect(piModelsOf(`Warning: something\n${MODELS}`)).toEqual([
      {
        value: 'anthropic/claude-haiku-4-5',
        label: 'anthropic/claude-haiku-4-5',
        efforts: THINKING,
      },
      { value: 'anthropic/claude-opus-4-5', label: 'anthropic/claude-opus-4-5', efforts: THINKING },
      { value: 'deepseek/deepseek-flash', label: 'deepseek/deepseek-flash', efforts: THINKING },
      { value: 'openai/gpt-4.1', label: 'openai/gpt-4.1', efforts: [] },
    ])
  })

  it('reads a model whose name has a space in it whole, by where the header puts the columns', () => {
    const output = [
      'provider  model          context  max-out  thinking  images',
      'local     my model 7b    32K      8K       no        no    ',
    ].join('\n')
    expect(piModelsOf(output)).toEqual([
      { value: 'local/my model 7b', label: 'local/my model 7b', efforts: [] },
    ])
  })

  it('reads none where Pi lists none', () => {
    expect(piModelsOf(NO_MODELS)).toEqual([])
    expect(piModelsOf('')).toEqual([])
  })
})

/** The launch options of a Pi without settings, which lists its models as `run` does. */
function read(run: () => Promise<CommandResult>): Promise<AgentLaunchOptions> {
  return readPiLaunchOptions({
    command: PROGRAM,
    env: { PI_CODING_AGENT_DIR: path.join(root, 'no-settings') },
    home: root,
    run,
  })
}

describe('readPiLaunchOptions', () => {
  it("lists Pi's models, and the model and thinking level its settings start sessions with", async () => {
    const agent = path.join(root, 'agent-settings')
    write(
      path.join(agent, 'settings.json'),
      `\uFEFF${JSON.stringify({
        defaultProvider: 'anthropic',
        defaultModel: 'claude-opus-4-5',
        defaultThinkingLevel: 'high',
      })}`,
    )
    const runs: Array<{ file: string; args: string[]; cwd: string }> = []
    const options = await readPiLaunchOptions({
      command: PROGRAM,
      env: { PI_CODING_AGENT_DIR: agent },
      home: root,
      run: async (spec) => {
        runs.push({ file: spec.file, args: spec.args, cwd: spec.cwd })
        return result(0, MODELS)
      },
    })
    expect(runs).toEqual([{ file: PROGRAM, args: ['--list-models'], cwd: root }])
    expect(options.models.map((model) => model.value)).toEqual([
      'anthropic/claude-haiku-4-5',
      'anthropic/claude-opus-4-5',
      'deepseek/deepseek-flash',
      'openai/gpt-4.1',
    ])
    expect(options.defaultModel).toEqual({
      value: 'anthropic/claude-opus-4-5',
      source: 'settings.json',
    })
    expect(options.defaultEffort).toEqual({ value: 'high', source: 'settings.json' })
    expect(options.defaultEfforts).toEqual(THINKING)
    expect(options.signedOut).toBe(false)
  })

  it('names no default its settings do not, and is signed out where Pi lists no model', async () => {
    const listed = await read(async () => result(0, MODELS))
    expect(listed.defaultModel).toBeNull()
    expect(listed.defaultEffort).toBeNull()
    expect(listed.defaultEfforts).toEqual([])
    expect(await read(async () => result(0, NO_MODELS))).toEqual({
      models: [],
      defaultEfforts: [],
      defaultModel: null,
      defaultEffort: null,
      signedOut: true,
    })
    // One that fails to list them says nothing of being signed in.
    expect((await read(async () => result(1, ''))).signedOut).toBe(false)
  })
})

describe('piSessionFolders', () => {
  it("is the working folder's own in the sessions folder, else the one Pi is told of", async () => {
    const work = path.join(root, 'work', 'app')
    fs.mkdirSync(work, { recursive: true })
    const agent = path.join(root, 'sessions-agent')
    // As Pi names it: its path without the slash it starts with, `/`, `\` and `:` each a `-`.
    const name = work.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')
    const own = path.join(agent, 'sessions', `--${name}--`)
    expect(await piSessionFolders(root, { PI_CODING_AGENT_DIR: agent }, work)).toEqual({
      folders: [own],
      shared: false,
    })
    expect(
      await piSessionFolders(
        root,
        { PI_CODING_AGENT_DIR: agent, PI_CODING_AGENT_SESSION_DIR: '~/pi-sessions' },
        work,
      ),
    ).toEqual({ folders: [path.join(root, 'pi-sessions')], shared: true })
    const configured = path.join(root, 'data', 'sessions')
    write(path.join(agent, 'settings.json'), JSON.stringify({ sessionDir: configured }))
    expect(await piSessionFolders(root, { PI_CODING_AGENT_DIR: agent }, work)).toEqual({
      folders: [configured],
      shared: true,
    })
  })
})

/** A copy as Pi's installer leaves it, its command on PATH a link to its launcher. */
function install(name: string): { agent: string; launcher: string; entry: string } {
  const agent = path.join(root, name, '.pi', 'agent')
  const launcher = write(path.join(agent, 'bin', 'pi'), '#!/bin/sh\n')
  const entry = path.join(root, name, 'homebrew', 'bin', 'pi')
  fs.mkdirSync(path.dirname(entry), { recursive: true })
  fs.symlinkSync(launcher, entry)
  write(
    path.join(agent, 'install', 'managed-install.json'),
    JSON.stringify({
      kind: 'pi-managed-install',
      schemaVersion: 1,
      layout: 'releases-v1',
      entrypoint: { type: 'symlink', path: entry },
    }),
  )
  return { agent, launcher, entry }
}

describe.skipIf(process.platform === 'win32')("Pi's official installation", () => {
  it('is told by the mark beside its launcher', async () => {
    const { agent, launcher } = install('told')
    expect(await piInstallRoot(launcher, 'darwin')).toBe(path.join(agent, 'install'))
    expect(await piInstallRoot(path.join(agent, 'bin', 'pi-other'), 'darwin')).toBeNull()
    expect(await piInstallRoot(path.join(root, 'told', 'pi'), 'darwin')).toBeNull()
  })

  it('removes the links to its launcher, the launcher and its releases, and leaves the rest', async () => {
    const { agent, launcher, entry } = install('removed')
    const releases = path.join(agent, 'install')
    // Found by its entry, which its mark names too: named once.
    expect(await piInstallFiles(entry, releases, 'darwin')).toEqual([entry, launcher, releases])
    // Found by the launcher itself.
    expect(await piInstallFiles(launcher, releases, 'darwin')).toEqual([entry, launcher, releases])
    // A link that leads elsewhere is not its.
    const other = path.join(root, 'removed', 'other-bin', 'pi')
    fs.mkdirSync(path.dirname(other), { recursive: true })
    fs.symlinkSync(write(path.join(root, 'removed', 'elsewhere'), ''), other)
    expect(await piInstallFiles(other, releases, 'darwin')).toEqual([entry, launcher, releases])
    expect(await piInstallFiles(entry, releases, 'win32')).toBeNull()
  })
})
