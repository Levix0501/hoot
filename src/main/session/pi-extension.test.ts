import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import hoot, {
  HOOT_PI_PROVIDER,
  HOOT_PI_READABLE,
  messageReport,
  modelReport,
  readableFolders,
  toolBlock,
  toolPath,
  windowsDrivePath,
  type PiContext,
  type PiModelEvent,
  type PiToolCall,
  type ToolBlock,
} from '../../../resources/pi-extension/hoot'
import { HOOT_ENV } from '../../shared/hoot-cli'
import type { CatalogModel, ModelCatalogs, Provider } from '../../shared/providers'
import { ownProvider } from '../../shared/providers'
import { removeTestFolder } from '../test-support'
import {
  piExtensionFile,
  piLiteral,
  piModelEntry,
  piProviderFilePath,
  piSessionProvider,
} from './pi-extension'

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-pi-extension-')))

afterAll(() => removeTestFolder(root))

describe('piExtensionFile', () => {
  it('is in the packaged app’s resources, or in the repository', () => {
    const where = {
      resourcesPath: '/Applications/Hoot.app/Contents/Resources',
      appPath: '/work/hoot',
      platform: 'darwin' as const,
    }
    expect(piExtensionFile({ ...where, packaged: true })).toBe(
      '/Applications/Hoot.app/Contents/Resources/pi-extension/hoot.ts',
    )
    expect(piExtensionFile({ ...where, packaged: false })).toBe(
      '/work/hoot/resources/pi-extension/hoot.ts',
    )
    expect(
      piExtensionFile({
        packaged: true,
        resourcesPath: 'C:\\Users\\me\\AppData\\Local\\Programs\\Hoot\\resources',
        appPath: 'C:\\Users\\me\\AppData\\Local\\Programs\\Hoot\\resources\\app.asar',
        platform: 'win32',
      }),
    ).toBe('C:\\Users\\me\\AppData\\Local\\Programs\\Hoot\\resources\\pi-extension\\hoot.ts')
  })
})

describe('piModelEntry', () => {
  it('tells Pi the limits models.dev lists, and sends each level it takes as it is named', () => {
    const listed: CatalogModel = {
      id: 'kimi-k3',
      context: 262_144,
      output: 32_768,
      efforts: ['none', 'low', 'high', 'max'],
    }
    expect(piModelEntry('kimi-k3', listed)).toEqual({
      id: 'kimi-k3',
      name: 'kimi-k3',
      reasoning: true,
      input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 262_144,
      maxTokens: 32_768,
      thinkingLevelMap: {
        minimal: null,
        low: 'low',
        medium: null,
        high: 'high',
        xhigh: null,
        max: 'max',
      },
    })
  })

  it('tells Pi a model takes pictures where models.dev says it does', () => {
    const listed: CatalogModel = { id: 'kimi-k3', context: null, output: null, efforts: [] }
    expect(piModelEntry('kimi-k3', { ...listed, input: ['text', 'image'] }).input).toEqual([
      'text',
      'image',
    ])
    expect(piModelEntry('kimi-k3', { ...listed, input: ['text'] }).input).toEqual(['text'])
    expect(piModelEntry('kimi-k3', null).input).toEqual(['text'])
  })

  it('takes what Pi takes for a model it is told nothing of, and has one models.dev lists no levels for not think', () => {
    const unlisted = piModelEntry('glm-5', null)
    expect(unlisted).toMatchObject({ reasoning: false, contextWindow: 128_000, maxTokens: 16_384 })
    expect(unlisted).not.toHaveProperty('thinkingLevelMap')
    expect(
      piModelEntry('glm-5', { id: 'glm-5', context: null, output: 8_192, efforts: [] }),
    ).toMatchObject({ reasoning: false, contextWindow: 128_000, maxTokens: 8_192 })
  })
})

describe('piLiteral', () => {
  it('writes a key so that Pi neither reads a variable in it nor runs it as a command', () => {
    expect(piLiteral('sk-plain')).toBe('sk-plain')
    expect(piLiteral('sk-$HOME-${PATH}')).toBe('sk-$$HOME-$${PATH}')
    expect(piLiteral('!cat key')).toBe('$!cat key')
    expect(piLiteral('$!x')).toBe('$$!x')
    expect(piLiteral('sk!')).toBe('sk!')
  })
})

describe('piSessionProvider', () => {
  const kimi: Provider = {
    id: 'p-kimi',
    name: 'Kimi',
    presetId: null,
    planId: null,
    apiKey: 'sk-kimi',
    keyHeader: 'x-api-key',
    urls: {
      anthropic: ' https://api.moonshot.cn/anthropic/ ',
      responses: 'https://api.moonshot.cn/v1',
    },
    models: ['kimi-k3[1m]', 'kimi-k3', 'kimi-k2.5'],
    cloud: null,
    own: null,
  }
  const catalogs: ModelCatalogs = {}

  it('gives Pi the provider at its Anthropic-compatible address, with its models, once each, and the session’s', () => {
    const given = piSessionProvider(kimi, catalogs, 'kimi-k4')
    // Pi shows it after its name, and tells Hoot of it by its id.
    expect(given).toMatchObject({ name: 'hoot-kimi', reportedAs: 'hoot-p-kimi' })
    expect(given?.config).toMatchObject({
      name: 'Kimi',
      baseUrl: 'https://api.moonshot.cn/anthropic',
      apiKey: 'sk-kimi',
      api: 'anthropic-messages',
    })
    expect(given?.config).not.toHaveProperty('authHeader')
    expect(given?.config.models.map((model) => model.id)).toEqual([
      'kimi-k3',
      'kimi-k2.5',
      'kimi-k4',
    ])
  })

  it('sends the key as a bearer token too where the provider asks, and runs one at a Responses address alone there', () => {
    expect(
      piSessionProvider({ ...kimi, keyHeader: 'bearer' }, catalogs, 'kimi-k3')?.config,
    ).toMatchObject({ api: 'anthropic-messages', authHeader: true })
    const responses = piSessionProvider(
      { ...kimi, keyHeader: 'bearer', urls: { responses: kimi.urls.responses } },
      catalogs,
      'kimi-k3',
    )
    expect(responses?.config).toMatchObject({
      baseUrl: 'https://api.moonshot.cn/v1',
      api: 'openai-responses',
    })
    expect(responses?.config).not.toHaveProperty('authHeader')
  })

  it('gives none for Pi’s own providers, or one at no address Pi takes', () => {
    expect(piSessionProvider(ownProvider('pi'), catalogs, 'anthropic/claude-opus-4-5')).toBeNull()
    expect(piSessionProvider({ ...kimi, urls: {} }, catalogs, 'kimi-k3')).toBeNull()
  })

  it('is kept beside the session’s other files, named after the session', () => {
    expect(piProviderFilePath(path.join(root, 'sessions'), 'session-1')).toBe(
      path.join(root, 'sessions', 'session-1.pi-provider.json'),
    )
  })
})

/** What Hoot's extension is given of Pi. */
type Pi = Parameters<typeof hoot>[0]

/** A Pi that records what Hoot's extension gives it, and runs the handlers it registers. */
function fakePi() {
  const handlers: Record<string, Array<(event: unknown, context: PiContext) => unknown>> = {}
  const providers: Array<{ name: string; config: Record<string, unknown> }> = []
  const pi = {
    on(event: string, handler: (event: never, context: never) => unknown) {
      ;(handlers[event] ??= []).push(handler as (event: unknown, context: PiContext) => unknown)
    },
    registerProvider(name: string, config: Record<string, unknown>) {
      providers.push({ name, config })
    },
  } as unknown as Pi
  return {
    pi,
    providers,
    registered: () => Object.keys(handlers),
    emit: (event: string, details: unknown, context: PiContext) => {
      for (const handler of handlers[event] ?? []) handler(details, context)
    },
  }
}

/** What Pi tells its extensions of a conversation. */
function conversation(id: string, cwd = '/work/w'): PiContext {
  return { sessionManager: { getSessionId: () => id, getCwd: () => cwd } }
}

/** The environment of a Pi session of Hoot's, with a stand-in for Hoot's executable. */
function inSession(record: string): void {
  const script = path.join(root, 'hoot-cli.cjs')
  fs.writeFileSync(
    script,
    [
      "const fs = require('node:fs')",
      'const chunks = []',
      "process.stdin.on('data', (chunk) => chunks.push(chunk))",
      "process.stdin.on('end', () => {",
      '  fs.appendFileSync(process.env.RECORD_FILE, JSON.stringify({',
      '    args: process.argv.slice(2),',
      "    input: Buffer.concat(chunks).toString('utf8'),",
      '    runAsNode: process.env.ELECTRON_RUN_AS_NODE,',
      "    nodeOptions: process.env.NODE_OPTIONS ?? 'unset',",
      "  }) + '\\n')",
      '})',
      '',
    ].join('\n'),
  )
  vi.stubEnv(HOOT_ENV.node, process.execPath)
  vi.stubEnv(HOOT_ENV.script, script)
  vi.stubEnv(HOOT_ENV.socket, path.join(root, 'hoot.sock'))
  vi.stubEnv(HOOT_ENV.sessionId, 'session-1')
  vi.stubEnv('NODE_OPTIONS', '--max-old-space-size=100')
  vi.stubEnv('RECORD_FILE', record)
}

/** The reports a stand-in for Hoot's executable got, once it got `count`. */
async function reports(record: string, count: number): Promise<unknown[]> {
  const read = () =>
    fs.existsSync(record)
      ? fs
          .readFileSync(record, 'utf8')
          .split('\n')
          .filter((line) => line !== '')
          .map((line) => JSON.parse(line) as unknown)
      : []
  for (let tries = 0; tries < 200 && read().length < count; tries++) await delay(50)
  await delay(200)
  return read()
}

describe('the extension Hoot gives Pi', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('tells of the conversation a turn is in, with its folder, and of the model picked, with its provider as Hoot knows it', () => {
    expect(messageReport(conversation('019b-one'))).toEqual({
      hook_event_name: 'UserPromptSubmit',
      session_id: '019b-one',
      cwd: '/work/w',
    })
    expect(messageReport(conversation('019b-one', ''))).toEqual({
      hook_event_name: 'UserPromptSubmit',
      session_id: '019b-one',
    })
    expect(messageReport(conversation(''))).toBeNull()
    const session = { name: 'hoot-kimi', reportedAs: 'hoot-p-kimi' }
    const picked: PiModelEvent = { model: { provider: 'hoot-kimi', id: 'kimi-k3' } }
    expect(modelReport(picked, conversation('019b-one'), session)).toEqual({
      hook_event_name: 'ModelSelected',
      session_id: '019b-one',
      provider_id: 'hoot-p-kimi',
      model_id: 'kimi-k3',
    })
    // One of Pi's own, as Pi names it.
    const own: PiModelEvent = { model: { provider: 'anthropic', id: 'claude-opus-4-5' } }
    expect(modelReport(own, conversation('019b-one'), session)?.provider_id).toBe('anthropic')
    expect(modelReport(own, conversation('019b-one'))?.provider_id).toBe('anthropic')
    expect(modelReport({ model: { id: 'kimi-k3' } }, conversation('019b-one'))).toBeNull()
    expect(modelReport({}, conversation('019b-one'))).toBeNull()
    expect(modelReport(picked, conversation(''))).toBeNull()
  })

  it('reads the provider file from the variable Hoot sets', () => {
    expect(HOOT_PI_PROVIDER).toBe(HOOT_ENV.piProvider)
  })

  it("reports each turn and model by running hoot's hook command with Hoot's executable", async () => {
    const record = path.join(root, 'reported.jsonl')
    inSession(record)
    const file = path.join(root, 'reporting.pi-provider.json')
    fs.writeFileSync(
      file,
      JSON.stringify({ name: 'hoot-kimi', reportedAs: 'hoot-p-kimi', config: {} }),
    )
    vi.stubEnv(HOOT_ENV.piProvider, file)
    const fake = fakePi()
    hoot(fake.pi)
    // Those of the chat view too (see pi-chat.test.ts), which begin with a conversation.
    expect(fake.registered()).toEqual(
      expect.arrayContaining(['agent_start', 'model_select', 'session_start']),
    )
    fake.emit('agent_start', {}, conversation('019b-one'))
    expect(await reports(record, 1)).toEqual([
      {
        args: ['hook'],
        input: JSON.stringify({
          hook_event_name: 'UserPromptSubmit',
          session_id: '019b-one',
          cwd: '/work/w',
        }),
        runAsNode: '1',
        nodeOptions: 'unset',
      },
    ])
    fake.emit(
      'model_select',
      { model: { provider: 'anthropic', id: 'claude-opus-4-5' } },
      conversation('019b-one'),
    )
    expect((await reports(record, 2))[1]).toMatchObject({
      input: JSON.stringify({
        hook_event_name: 'ModelSelected',
        session_id: '019b-one',
        provider_id: 'anthropic',
        model_id: 'claude-opus-4-5',
      }),
    })
    // One of the session's provider, as Hoot knows it.
    fake.emit(
      'model_select',
      { model: { provider: 'hoot-kimi', id: 'kimi-k3' } },
      conversation('019b-one'),
    )
    expect((await reports(record, 3))[2]).toMatchObject({
      input: JSON.stringify({
        hook_event_name: 'ModelSelected',
        session_id: '019b-one',
        provider_id: 'hoot-p-kimi',
        model_id: 'kimi-k3',
      }),
    })
    // Nor does a failing context stop Pi.
    const broken = {
      sessionManager: {
        getSessionId: () => {
          throw new Error('gone')
        },
        getCwd: () => '/work/w',
      },
    }
    expect(() => fake.emit('agent_start', {}, broken)).not.toThrow()
  })

  it('gives Pi the provider of the session’s file, and nothing for a file it cannot read', () => {
    const file = path.join(root, 'session-1.pi-provider.json')
    const config = { name: 'Kimi', baseUrl: 'https://api.moonshot.cn/anthropic', models: [] }
    fs.writeFileSync(file, JSON.stringify({ name: 'hoot-kimi', reportedAs: 'hoot-p-kimi', config }))
    vi.stubEnv(HOOT_ENV.piProvider, file)
    // Outside a session of Hoot's, which the tests themselves may run in.
    for (const name of [HOOT_ENV.node, HOOT_ENV.script, HOOT_ENV.socket, HOOT_ENV.sessionId]) {
      vi.stubEnv(name, undefined)
    }
    const fake = fakePi()
    hoot(fake.pi)
    expect(fake.providers).toEqual([{ name: 'hoot-kimi', config }])
    // There it registers no handler.
    expect(fake.registered()).toEqual([])

    for (const text of [
      '{',
      JSON.stringify({ name: 'hoot-kimi', reportedAs: 'hoot-p-kimi' }),
      JSON.stringify({ name: 'hoot-kimi', config }),
      JSON.stringify([1]),
    ]) {
      fs.writeFileSync(file, text)
      const other = fakePi()
      expect(() => hoot(other.pi)).not.toThrow()
      expect(other.providers).toEqual([])
    }
    vi.stubEnv(HOOT_ENV.piProvider, path.join(root, 'missing.json'))
    const missing = fakePi()
    expect(() => hoot(missing.pi)).not.toThrow()
    expect(missing.providers).toEqual([])
  })

  it('does nothing in a Pi Hoot did not start, as one in a Terminal session or another terminal', () => {
    inSession(path.join(root, 'unreported.jsonl'))
    vi.stubEnv(HOOT_ENV.sessionId, undefined)
    const fake = fakePi()
    hoot(fake.pi)
    expect(fake.registered()).toEqual([])
    expect(fake.providers).toEqual([])
  })
})

/** A folder of a writer's run, a folder attached in it, and what is around them. */
function writerFolders() {
  const base = fs.mkdtempSync(path.join(root, 'writer-'))
  const work = path.join(base, 'work')
  const attached = path.join(base, 'attached')
  const sibling = path.join(base, 'attached sib')
  const outside = path.join(base, 'outside')
  for (const folder of [work, attached, sibling, outside]) fs.mkdirSync(folder)
  fs.writeFileSync(path.join(attached, 'notes.txt'), 'notes')
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret')
  // A link inside, to a folder outside, as Windows makes one without leave.
  fs.symlinkSync(outside, path.join(attached, 'link'), 'junction')
  return { base, work, attached, sibling, outside }
}

/** A call of a tool that looks at `target`. */
const lookAt = (target: string, toolName = 'read'): PiToolCall => ({
  toolName,
  input: { path: target },
})

describe('the extension Hoot gives a run of Pi that writes an issue', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('lets the tools that look at files look in the folders given, and nowhere else', () => {
    const { work, attached, sibling, outside } = writerFolders()
    const given = readableFolders(JSON.stringify([work, attached]))
    const context = { cwd: work }
    const verdict = (call: PiToolCall): ToolBlock | undefined => toolBlock(call, context, given)
    for (const call of [
      lookAt(path.join(attached, 'notes.txt')),
      lookAt(`@${path.join(attached, 'notes.txt')}`),
      lookAt(path.join('..', 'attached', 'notes.txt')),
      lookAt(path.join(attached, 'missing.txt')),
      lookAt(attached, 'ls'),
      { toolName: 'ls', input: {} },
      { toolName: 'grep', input: { pattern: 'notes', path: attached } },
      { toolName: 'find', input: { pattern: '*.txt', path: attached } },
    ]) {
      expect({ call, verdict: verdict(call) }).toEqual({ call, verdict: undefined })
    }
    for (const call of [
      lookAt(path.join(outside, 'secret.txt')),
      lookAt(path.join(attached, '..', 'outside', 'secret.txt')),
      lookAt(path.join(sibling, 'a.txt')),
      lookAt(path.join(attached, 'link', 'secret.txt')),
      lookAt(path.join(attached, 'link'), 'ls'),
      lookAt(path.parse(root).root, 'ls'),
      lookAt(pathToFileURL(path.join(outside, 'secret.txt')).href),
      { toolName: 'grep', input: { pattern: 'secret', path: outside } },
      { toolName: 'find', input: { pattern: '*', path: outside } },
    ]) {
      expect({ call, verdict: verdict(call) }).toMatchObject({
        call,
        verdict: {
          block: true,
          reason: expect.stringContaining('is outside the folders you may look at.'),
        },
      })
    }
    expect(verdict({ toolName: 'bash', input: { command: 'cat /etc/hosts' } })).toEqual({
      block: true,
      reason: 'bash is not available here.',
    })
    // With no folder given, nothing.
    expect(toolBlock(lookAt(path.join(attached, 'notes.txt')), context, [])).toMatchObject({
      block: true,
    })
  })

  it('reads paths as Pi’s tools do', () => {
    const home = path.resolve('/home/me')
    const cwd = path.resolve('/work')
    expect(toolPath('~', cwd, home)).toBe(home)
    expect(toolPath('~/notes.txt', cwd, home)).toBe(path.join(home, 'notes.txt'))
    expect(toolPath('@notes.txt', cwd, home)).toBe(path.join(cwd, 'notes.txt'))
    expect(toolPath('a\u00a0b.txt', cwd, home)).toBe(path.join(cwd, 'a b.txt'))
    expect(windowsDrivePath('/c/Users/me')).toBe('C:\\Users\\me')
    expect(windowsDrivePath('/mnt/d/work')).toBe('D:\\work')
    expect(windowsDrivePath('/cygdrive/e')).toBe('E:\\')
    expect(windowsDrivePath('/usr/local')).toBe('/usr/local')
    expect(windowsDrivePath('//server/share')).toBe('//server/share')
  })

  it('takes the folders as a JSON array of whole paths, and nothing else', () => {
    const { attached } = writerFolders()
    expect(readableFolders(JSON.stringify([attached, 'relative', 7]))).toEqual([
      fs.realpathSync.native(attached),
    ])
    expect(readableFolders('{')).toEqual([])
    expect(readableFolders('"/a"')).toEqual([])
    expect(readableFolders(undefined)).toEqual([])
  })

  it('gives Pi the provider, keeps its tools to the folders, and reports nothing', () => {
    const { work, attached, outside } = writerFolders()
    inSession(path.join(root, 'writer-unreported.jsonl'))
    const file = path.join(root, 'writer.pi-provider.json')
    const config = { name: 'Kimi', baseUrl: 'https://api.moonshot.cn/anthropic', models: [] }
    fs.writeFileSync(file, JSON.stringify({ name: 'hoot-kimi', reportedAs: 'hoot-p-kimi', config }))
    vi.stubEnv(HOOT_ENV.piProvider, file)
    vi.stubEnv(HOOT_ENV.piReadable, JSON.stringify([work, attached]))
    const handlers: Array<(event: PiToolCall, context: { cwd: string }) => unknown> = []
    const providers: string[] = []
    const pi = {
      on(event: string, handler: (event: PiToolCall, context: { cwd: string }) => unknown) {
        expect(event).toBe('tool_call')
        handlers.push(handler)
      },
      registerProvider(name: string) {
        providers.push(name)
      },
    } as unknown as Pi
    hoot(pi)
    expect(providers).toEqual(['hoot-kimi'])
    expect(handlers).toHaveLength(1)
    const handle = handlers[0]!
    expect(handle(lookAt(path.join(attached, 'notes.txt')), { cwd: work })).toBeUndefined()
    expect(handle(lookAt(path.join(outside, 'secret.txt')), { cwd: work })).toMatchObject({
      block: true,
    })
    expect(HOOT_PI_READABLE).toBe(HOOT_ENV.piReadable)
  })
})
