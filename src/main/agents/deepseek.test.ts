import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply } from '../../../resources/deepseek-plugin/models'
import type { Env } from '../env/env'
import { readDeepSeekLaunchOptions } from './deepseek'
import type { CommandResult } from './processes'

const windows = process.platform === 'win32'
const PROGRAM = windows ? 'C:\\bin\\dsh.exe' : '/usr/local/bin/dsh'
const HOME = path.join(path.sep, 'home', 'me')
const PATCH = path.join(path.sep, 'plugin', 'models.patch.yml')

const LEVELS = ['off', 'low', 'high', 'max']

/** The harness's models: by its name of each provider, their ids, names, and how much they think. */
interface Model {
  id: string
  name: string
  reasoning?: { efforts: { id: string }[]; defaultEffort?: string }
}
type Catalog = Record<string, Model[] | Error>

const thinks = { efforts: LEVELS.map((id) => ({ id })), defaultEffort: 'high' }
const FLASH: Model = { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', reasoning: thinks }
const PRO: Model = { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', reasoning: thinks }

afterEach(() => void vi.restoreAllMocks())

/** What Hoot's plugin has a run of the harness with these models write before it ends. */
function listed(catalog: Catalog): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = ''
    vi.spyOn(process.stdout, 'write').mockImplementation(((text: string, written: () => void) => {
      output += text
      written()
      return true
    }) as typeof process.stdout.write)
    const listeners: (() => void)[] = []
    apply({
      llm: {
        listProviders: () => Object.keys(catalog).map((id) => ({ id })),
        listModels: async (provider) => {
          const models = catalog[provider]!
          if (models instanceof Error) throw models
          return models
        },
        resolveModelInfo: async (provider, id) =>
          (catalog[provider] as Model[]).find((model) => model.id === id)!,
      },
      appReady: { onReady: (listener) => void listeners.push(listener) },
      appExit: (code) => (code === 0 ? resolve(output) : reject(new Error(String(code)))),
    })
    // Not before every plugin has started.
    expect(output).toBe('')
    for (const listener of listeners) listener()
  })
}

function result(stdout: string, code = 0): CommandResult {
  return { code, signal: null, error: null, stdout, output: stdout, timedOut: false }
}

const read = (run: () => Promise<CommandResult>) =>
  readDeepSeekLaunchOptions({ command: PROGRAM, env: {}, home: HOME, patch: PATCH, run })

describe('readDeepSeekLaunchOptions', () => {
  it('lists the models of the account or the key, and the level they start at', async () => {
    const output = await listed({ 'deepseek-official': [], 'deepseek-account': [FLASH, PRO] })
    const env = { PATH: '/usr/bin' }
    const runs: { file: string; args: string[]; env: Env; cwd: string }[] = []
    const options = await readDeepSeekLaunchOptions({
      command: PROGRAM,
      env,
      home: HOME,
      patch: PATCH,
      run: async (spec) => {
        runs.push(spec)
        return result(output)
      },
    })
    expect(runs).toEqual([
      { file: PROGRAM, args: ['--profile', 'acp', '--patch', PATCH], env, cwd: HOME },
    ])
    expect(options).toEqual({
      models: [
        { value: 'deepseek-flash', label: 'DeepSeek-V4.1-Flash', efforts: LEVELS },
        { value: 'deepseek-v4-pro', label: 'DeepSeek-V4-Pro', efforts: LEVELS },
      ],
      defaultEfforts: LEVELS,
      defaultModel: { value: 'deepseek-flash', source: 'cordis.patch.yml' },
      defaultEffort: { value: 'high', source: 'cordis.patch.yml' },
      signedOut: false,
    })
  })

  it('has one choice for a model of both, and one of another provider after its name', async () => {
    const output = await listed({
      'deepseek-official': [PRO],
      'deepseek-account': [FLASH, PRO],
      broken: new Error('no catalog'),
      openrouter: [{ id: 'qwen/qwen3.8-max', name: 'Qwen' }],
    })
    const { models } = await read(async () => result(output))
    expect(models.map(({ value, efforts }) => [value, efforts.length])).toEqual([
      ['deepseek-v4-pro', 4],
      ['deepseek-flash', 4],
      ['openrouter/qwen/qwen3.8-max', 0],
    ])
  })

  it('is signed out where the harness has no credentials, but not where it fails to list any', async () => {
    const none = {
      models: [],
      defaultEfforts: [],
      defaultModel: null,
      defaultEffort: null,
      signedOut: false,
    }
    const output = await listed({ 'deepseek-official': [], 'deepseek-account': [] })
    expect(await read(async () => result(output))).toEqual({ ...none, signedOut: true })
    expect(await read(async () => result('', 1))).toEqual(none)
    expect(await read(async () => result('{}'))).toEqual(none)
    expect(await read(async () => Promise.reject(new Error('spawn ENOENT')))).toEqual(none)
  })
})
