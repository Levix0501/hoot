import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HOOT_ENV } from '../../shared/hoot-cli'
import type { ChatActivity, ChatTurnAttachment } from '../../shared/issue-chat'
import { ownProvider, type ModelCatalogs, type Provider } from '../../shared/providers'
import { removeTestFolder } from '../test-support'
import { ISSUE_WRITER_PROMPT } from './issue-writer-protocol'
import {
  PiIssueWriter,
  piPicture,
  piWriterArguments,
  piWriterModel,
  type PiWriterTurn,
} from './pi-writer'
import { askingTurn } from './turns'
import type { SessionWriterAgent } from './writer-agent'

/**
 * A stand-in for Pi in its JSON mode: it notes how it was run in the file
 * FAKE_LOG names, a JSON line a run, and does what the step of FAKE_PLAN's
 * list for its run says, the last one for every run past the list's end.
 */
const FAKE_PI = String.raw`
const fs = require('node:fs')
const args = process.argv.slice(2)
const flag = (name) => {
  const at = args.indexOf(name)
  return at === -1 ? null : args[at + 1]
}
const write = (event) => process.stdout.write(JSON.stringify(event) + '\n')
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  input += chunk
})
process.stdin.on('end', () => {
  const log = process.env.FAKE_LOG
  const runs = fs.existsSync(log)
    ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length
    : 0
  const plan = JSON.parse(fs.readFileSync(process.env.FAKE_PLAN, 'utf8'))
  const step = plan[Math.min(runs, plan.length - 1)]
  const providerFile = process.env.HOOT_PI_PROVIDER ?? null
  fs.appendFileSync(
    log,
    JSON.stringify({
      args,
      cwd: process.cwd(),
      message: input,
      offline: process.env.PI_OFFLINE ?? null,
      versionCheck: process.env.PI_SKIP_VERSION_CHECK ?? null,
      readable: process.env.HOOT_PI_READABLE ?? null,
      session: process.env.HOOT_SESSION_ID ?? null,
      provider: providerFile === null ? null : JSON.parse(fs.readFileSync(providerFile, 'utf8')),
      providerMode: providerFile === null ? null : fs.statSync(providerFile).mode & 0o777,
      providerFile,
    }) + '\n',
  )
  const resumed = flag('--session')
  if (step.kind === 'lost' && resumed !== null) {
    process.stderr.write("No session found matching '" + resumed + "'\n")
    process.exitCode = 1
    return
  }
  if (step.kind === 'fail') {
    process.stderr.write(step.stderr)
    process.exitCode = step.code
    return
  }
  const id = resumed ?? flag('--session-id')
  const dir = flag('--session-dir')
  write({ type: 'session', version: 3, id: id ?? 'unkept', cwd: process.cwd() })
  if (dir !== null && !fs.readdirSync(dir).some((name) => name.endsWith('_' + id + '.jsonl'))) {
    process.stderr.write("Warning: No project session found with id '" + id + "'; creating a new session with that id.\n")
  }
  write({ type: 'agent_start' })
  write({ type: 'turn_start' })
  write({ type: 'message_end', message: { role: 'user', content: [{ type: 'text', text: input }] } })
  if (dir !== null) fs.writeFileSync(dir + '/2026-12-20T00-00-00-000Z_' + id + '.jsonl', '{}\n')
  if (step.kind === 'hang') {
    write({ type: 'message_update', assistantMessageEvent: { type: 'thinking_start' } })
    setInterval(() => {}, 1000)
    return
  }
  if (step.kind === 'silent') {
    setInterval(() => {}, 1000)
    return
  }
  const update = (type, fields) =>
    write({ type: 'message_update', assistantMessageEvent: { type, ...fields } })
  const kind = step.kind === 'lost' ? 'answer' : step.kind
  if (kind === 'answer') {
    update('thinking_start')
    write({ type: 'tool_execution_start', toolCallId: 't1', toolName: 'read', args: { path: '/project/src/cart.js' } })
    write({ type: 'turn_start' })
    update('text_start')
    const half = Math.floor(step.reply.length / 2)
    update('text_delta', { contentIndex: 1, delta: step.reply.slice(0, half) })
    update('text_delta', { contentIndex: 1, delta: step.reply.slice(half) })
  }
  if (kind === 'retry') {
    write({ type: 'message_end', message: { role: 'assistant', content: [], stopReason: 'error', errorMessage: '500 boom' } })
    write({ type: 'auto_retry_start', attempt: 1, maxAttempts: 3, delayMs: 2000, errorMessage: '500 boom' })
    write({ type: 'turn_start' })
  }
  const reply = {
    answer: { content: [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: step.reply }], stopReason: 'stop' },
    retry: { content: [{ type: 'text', text: step.reply }], stopReason: 'stop' },
    error: { content: [], stopReason: 'error', errorMessage: step.error },
    cutoff: { content: [{ type: 'text', text: '<issue><title>Fix' }], stopReason: 'length' },
  }[kind]
  if (reply !== undefined) write({ type: 'message_end', message: { role: 'assistant', ...reply } })
  write({ type: 'agent_end', messages: [], willRetry: false })
  if (kind !== 'unsettled') write({ type: 'agent_settled', aborted: false })
})
`

/** What the stand-in does in a run. */
type Step =
  | { kind: 'answer'; reply: string }
  /** Answers after a request that failed and was tried again. */
  | { kind: 'retry'; reply: string }
  /** Answers, unless it is to go on with a conversation, which it says it does not have. */
  | { kind: 'lost'; reply: string }
  /** Takes the message in, then waits to be stopped. */
  | { kind: 'hang' }
  /** Takes the message in, then says nothing, ever. */
  | { kind: 'silent' }
  /** Ends without starting, as Pi does where it cannot. */
  | { kind: 'fail'; stderr: string; code: number }
  /** The model's request fails for good. */
  | { kind: 'error'; error: string }
  /** The model's answer runs out of room. */
  | { kind: 'cutoff' }
  /** Ends without settling. */
  | { kind: 'unsettled' }

/** How the stand-in was run. */
interface FakeRun {
  args: string[]
  cwd: string
  message: string
  offline: string | null
  versionCheck: string | null
  readable: string | null
  session: string | null
  provider: { name: string; reportedAs: string; config: Record<string, unknown> } | null
  providerMode: number | null
  providerFile: string | null
}

const ISSUE =
  '<issue><title>Fix the total</title><project>storefront</project><priority>high</priority><description>Tax is added twice.</description></issue>'

const STOREFRONT = { id: 1, root: '/work/storefront', name: 'storefront', icon: null }
const DOCS = { id: 2, root: '/work/docs', name: 'docs', icon: null }

const deepseek: Provider = {
  id: 'p1',
  name: 'DeepSeek',
  presetId: 'deepseek',
  planId: null,
  apiKey: 'sk-deepseek',
  keyHeader: 'bearer',
  urls: { anthropic: 'https://api.deepseek.com/anthropic', responses: 'https://api.deepseek.com' },
  models: ['deepseek-pro', 'deepseek-vision'],
  cloud: null,
  own: null,
}

const catalogs: ModelCatalogs = {
  deepseek: [
    {
      id: 'deepseek-pro',
      context: 1_000_000,
      output: 384_000,
      efforts: ['high', 'max'],
      input: ['text'],
    },
    {
      id: 'deepseek-vision',
      context: 128_000,
      output: 8_000,
      efforts: [],
      input: ['text', 'image'],
    },
  ],
}

const ON_DEEPSEEK: SessionWriterAgent = {
  provider: deepseek,
  model: 'deepseek-pro',
  effort: 'high',
}

const OWN: SessionWriterAgent = {
  provider: ownProvider('pi'),
  model: 'anthropic/claude-opus-4-5',
  effort: null,
}

const turn = (changes: Partial<PiWriterTurn> = {}): PiWriterTurn => ({
  job: 'write',
  conversation: 'c1',
  picked: null,
  agent: ON_DEEPSEEK,
  projects: [STOREFRONT, DOCS],
  text: 'The total is wrong',
  draft: null,
  attachments: [],
  ...changes,
})

/** An issue the user wrote, as an agent is asked to name it, and its reply. */
const NAMING = {
  job: 'name',
  conversation: 'n1',
  text: '',
  draft: {
    title: '',
    projectId: 1,
    priority: 0,
    branch: null,
    description: 'The coupon field is too narrow.',
  },
} as const
const NAMES =
  '<issue><title>Widen the coupon field</title><priority>medium</priority><branch>fix/coupon-field</branch></issue>'
const NAMED = {
  kind: 'issue',
  issue: {
    title: 'Widen the coupon field',
    projectId: 1,
    priority: 3,
    branch: 'fix/coupon-field',
    description: '',
  },
}

let folder: string
/** The folder of the agent's own. */
let work: string
let settingsFolder: string
let sessionsFolder: string
let writer: PiIssueWriter
/** What the writer is told now, as the user has its prompt. */
let instructions: string

const plan = (...steps: Step[]) =>
  fs.writeFileSync(path.join(folder, 'plan.json'), JSON.stringify(steps))

const runs = (): FakeRun[] =>
  fs
    .readFileSync(path.join(folder, 'runs.jsonl'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as FakeRun)

/** How a run went on with a conversation, or started one. */
const sessionOf = (run: FakeRun) => {
  const at = run.args.findIndex((arg) => arg === '--session' || arg === '--session-id')
  return { flag: run.args[at], id: run.args[at + 1] }
}

/** The value of an argument of a run's. */
const argument = (run: FakeRun | undefined, name: string) => {
  const at = run?.args.indexOf(name) ?? -1
  return at === -1 ? null : run?.args[at + 1]
}

const newWriter = (changes: { silenceMs?: number } = {}) =>
  new PiIssueWriter({
    command: async () => ({
      file: process.execPath,
      args: [path.join(folder, 'fake-pi.cjs')],
      env: {
        ...process.env,
        // As in a Hoot that runs in a session of another Hoot's.
        [HOOT_ENV.sessionId]: 'outer-session',
        FAKE_LOG: path.join(folder, 'runs.jsonl'),
        FAKE_PLAN: path.join(folder, 'plan.json'),
      },
    }),
    instructions: (job) => ({ write: instructions, name: 'Name it.', ask: 'Answer it.' })[job],
    extension: async () => '/hoot/resources/pi-extension/hoot.ts',
    folder: work,
    settingsFolder,
    sessionsFolder,
    catalogs: () => catalogs,
    log: () => {},
    ...(changes.silenceMs === undefined ? {} : { silenceMs: changes.silenceMs }),
  })

/**
 * Sends a turn that runs until it is stopped, resolved once Pi took the
 * message in and thinks, with what the turn comes to.
 */
async function runningTurn(changes: Partial<PiWriterTurn> = {}) {
  const { promise: running, resolve: started } = Promise.withResolvers<void>()
  let heard = 0
  const sent = writer.send(turn(changes), () => {
    heard += 1
    // The second follows the message's end, as Pi writes them in order.
    if (heard === 2) started()
  })
  await running
  return { sent }
}

/** A PNG that does not move, of its first bytes. */
const STILL_PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0, 0, 0, 13]),
  Buffer.from('IHDR'),
  Buffer.alloc(13),
  Buffer.alloc(4),
  Buffer.from([0, 0, 0, 0]),
  Buffer.from('IDAT'),
  Buffer.alloc(4),
])

/** A PNG that moves: its animation control comes first. */
const MOVING_PNG = Buffer.concat([
  STILL_PNG.subarray(0, 33),
  Buffer.from([0, 0, 0, 8]),
  Buffer.from('acTL'),
  Buffer.alloc(12),
  STILL_PNG.subarray(33),
])

beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-pi-writer-')))
  work = path.join(folder, 'work')
  settingsFolder = path.join(folder, 'settings')
  sessionsFolder = path.join(folder, 'sessions')
  fs.writeFileSync(path.join(folder, 'fake-pi.cjs'), FAKE_PI)
  plan({ kind: 'answer', reply: ISSUE })
  instructions = ISSUE_WRITER_PROMPT
  writer = newWriter()
})

afterEach(async () => {
  writer.close()
  await removeTestFolder(folder)
})

describe('piPicture', () => {
  it('takes what Pi takes as a picture by its first bytes, and nothing else', () => {
    expect(piPicture(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe(true)
    expect(piPicture(Buffer.from([0xff, 0xd8, 0xff, 0xf7, 0, 0]))).toBe(false)
    expect(piPicture(STILL_PNG)).toBe(true)
    expect(piPicture(MOVING_PNG)).toBe(false)
    expect(piPicture(Buffer.from('GIF89a......'))).toBe(true)
    expect(piPicture(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe(true)
    // A HEIC, which Pi would read as text.
    expect(piPicture(Buffer.from('\0\0\0\x18ftypheic\0\0\0\0'))).toBe(false)
    expect(piPicture(Buffer.from('plain text'))).toBe(false)
    expect(piPicture(Buffer.alloc(0))).toBe(false)
  })
})

describe('piWriterModel', () => {
  it("runs a model of Pi's own providers as Pi names it, and shows it pictures, which Pi says it cannot take where it cannot", () => {
    expect(piWriterModel(OWN, catalogs)).toEqual({
      model: 'anthropic/claude-opus-4-5',
      provider: null,
      pictures: true,
    })
    expect(piWriterModel({ ...OWN, model: null }, catalogs).model).toBeNull()
  })

  it('runs a provider of the user’s by the name its extension registers it under, with pictures where models.dev says the model takes them', () => {
    const picked = piWriterModel(ON_DEEPSEEK, catalogs)
    expect(picked).toMatchObject({ model: 'hoot-deepseek/deepseek-pro', pictures: false })
    expect(picked.provider).toMatchObject({ name: 'hoot-deepseek', reportedAs: 'hoot-p1' })
    expect(piWriterModel({ ...ON_DEEPSEEK, model: 'deepseek-vision' }, catalogs).pictures).toBe(
      true,
    )
    // Its first model, where the agent names none.
    expect(piWriterModel({ ...ON_DEEPSEEK, model: null }, catalogs).model).toBe(
      'hoot-deepseek/deepseek-pro',
    )
    expect(() =>
      piWriterModel({ ...ON_DEEPSEEK, provider: { ...deepseek, urls: {} } }, catalogs),
    ).toThrow('Pi cannot run DeepSeek.')
  })
})

describe('piWriterArguments', () => {
  const base = {
    job: 'write' as const,
    instructions: ISSUE_WRITER_PROMPT,
    extension: '/hoot/hoot.ts',
    model: 'hoot-deepseek/deepseek-pro',
    effort: 'high',
    sessionsFolder: '/hoot/pi-sessions',
    sessionId: 'abc',
    resume: false,
    pictures: ['/media/a.png'],
  }

  it('runs Pi restricted, with the writer’s instructions alone, in the conversation it starts or goes on with', () => {
    expect(piWriterArguments(base)).toEqual([
      '--mode',
      'json',
      '-e',
      '/hoot/hoot.ts',
      '--no-extensions',
      '--no-skills',
      '--no-prompt-templates',
      '--no-themes',
      '--no-context-files',
      '--no-approve',
      '--tools',
      'read,grep,find,ls',
      '--system-prompt',
      ISSUE_WRITER_PROMPT,
      '--append-system-prompt',
      '',
      '--session-dir',
      '/hoot/pi-sessions',
      '--session-id',
      'abc',
      '--model',
      'hoot-deepseek/deepseek-pro',
      '--thinking',
      'high',
      '--',
      '@/media/a.png',
    ])
    const resumed = piWriterArguments({
      ...base,
      model: null,
      effort: null,
      resume: true,
      pictures: [],
    })
    expect(resumed.slice(-2)).toEqual(['--session', 'abc'])
    expect(resumed).not.toContain('--model')
    expect(resumed).not.toContain('--thinking')
  })

  it('gives what is named or only asked no tool, and has Pi keep no session of the latter', () => {
    const named = piWriterArguments({ ...base, job: 'name' })
    const asked = piWriterArguments({ ...base, job: 'ask' })
    const written = piWriterArguments(base)
    expect(named.filter((arg) => !written.includes(arg))).toEqual(['--no-tools'])
    expect(written.filter((arg) => !named.includes(arg))).toEqual(['--tools', 'read,grep,find,ls'])
    expect(asked.filter((arg) => !written.includes(arg))).toEqual(['--no-tools', '--no-session'])
    expect(written.filter((arg) => !asked.includes(arg))).toEqual([
      '--tools',
      'read,grep,find,ls',
      '--session-dir',
      '/hoot/pi-sessions',
      '--session-id',
      'abc',
    ])
  })
})

describe('PiIssueWriter', () => {
  it('turns what was said into an issue, telling what the agent does meanwhile', async () => {
    const activities: ChatActivity[] = []
    const outcome = await writer.send(turn(), (activity) => activities.push(activity))
    expect(outcome).toEqual({
      kind: 'issue',
      issue: {
        title: 'Fix the total',
        projectId: 1,
        priority: 2,
        branch: null,
        description: 'Tax is added twice.',
      },
    })
    expect(activities).toEqual([
      { kind: 'thinking' },
      { kind: 'thinking' },
      { kind: 'tool', tool: 'read', target: 'cart.js' },
      { kind: 'thinking' },
      { kind: 'writing' },
    ])
    const [run] = runs()
    expect(run?.message).toBe(
      '<projects>\n- storefront\n- docs\n</projects>\n\n<request>\nThe total is wrong\n</request>',
    )
    expect(argument(run, '--model')).toBe('hoot-deepseek/deepseek-pro')
    expect(argument(run, '--thinking')).toBe('high')
    expect(argument(run, '-e')).toBe('/hoot/resources/pi-extension/hoot.ts')
  })

  it('runs offline, as no session of Hoot’s, in a folder of its own, with the provider in a file for the run alone', async () => {
    // What a Hoot that did not quit left behind.
    fs.mkdirSync(settingsFolder)
    fs.writeFileSync(path.join(settingsFolder, 'old.json'), '{}')
    fs.mkdirSync(sessionsFolder)
    fs.writeFileSync(path.join(sessionsFolder, 'old.jsonl'), '{}')
    await writer.send(turn())
    const [run] = runs()
    expect(fs.realpathSync.native(run?.cwd ?? '')).toBe(work)
    expect(fs.readdirSync(work)).toEqual([])
    expect(run).toMatchObject({ offline: '1', versionCheck: '1', session: null })
    expect(run?.provider).toMatchObject({
      name: 'hoot-deepseek',
      config: { apiKey: 'sk-deepseek', baseUrl: 'https://api.deepseek.com/anthropic' },
    })
    // Readable by the user alone, as it holds the provider's key, and gone once the run ended.
    expect(run?.providerMode).toBe(process.platform === 'win32' ? 0o666 : 0o600)
    expect(fs.readdirSync(settingsFolder)).toEqual([])
    // The conversations a Hoot that started afresh goes on with none of are gone.
    expect(argument(run, '--session-dir')).toBe(sessionsFolder)
    expect(fs.readdirSync(sessionsFolder).filter((name) => name.startsWith('old'))).toEqual([])
  })

  it("runs on one of Pi's own providers with no provider of Hoot's", async () => {
    await writer.send(turn({ agent: OWN }))
    const [run] = runs()
    expect(run?.provider).toBeNull()
    expect(argument(run, '--model')).toBe('anthropic/claude-opus-4-5')
    expect(run?.args).not.toContain('--thinking')
  })

  it('lets the tools look in its own folder and in the folders of what is attached alone', async () => {
    const attached = path.join(folder, 'attached')
    fs.mkdirSync(path.join(attached, 'src'), { recursive: true })
    fs.writeFileSync(path.join(attached, 'notes.txt'), 'notes')
    const attachments: ChatTurnAttachment[] = [
      { name: 'notes.txt', kind: 'file', path: path.join(attached, 'notes.txt'), fresh: true },
      { name: 'src', kind: 'folder', path: path.join(attached, 'src'), fresh: false },
    ]
    await writer.send(turn({ attachments }))
    const [run] = runs()
    expect(JSON.parse(run?.readable ?? '[]')).toEqual([work, attached, path.join(attached, 'src')])
  })

  it('shows the model the pictures of the message that Pi takes as pictures, where the model takes them', async () => {
    const media = path.join(folder, 'media')
    fs.mkdirSync(media)
    const picture = (name: string, bytes: Buffer, fresh = true): ChatTurnAttachment => {
      fs.writeFileSync(path.join(media, name), bytes)
      return { name, kind: 'image', path: path.join(media, name), fresh }
    }
    const attachments = [
      picture('shot.png', STILL_PNG),
      picture('moving.png', MOVING_PNG),
      picture('photo.heic', Buffer.from('\0\0\0\x18ftypheic\0\0\0\0')),
      picture('earlier.png', STILL_PNG, false),
    ]
    await writer.send(turn({ agent: { ...ON_DEEPSEEK, model: 'deepseek-vision' }, attachments }))
    await writer.send(turn({ conversation: 'c2', attachments }))
    const [vision, text] = runs()
    expect(vision?.args.slice(vision.args.indexOf('--'))).toEqual([
      '--',
      `@${path.join(media, 'shot.png')}`,
    ])
    expect(vision?.message).toContain(
      `- shot.png (picture, shown with this message): ${path.join(media, 'shot.png')}`,
    )
    expect(vision?.message).toContain('- moving.png (picture, not shown)')
    expect(vision?.message).toContain('- photo.heic (picture, not shown)')
    expect(vision?.message).toContain('- earlier.png (picture, not shown)')
    expect(text?.args).not.toContain('--')
    expect(text?.message).toContain('- shot.png (picture, not shown)')
  })

  it('goes on in the same conversation of Pi, and starts another for another agent', async () => {
    await writer.send(turn())
    await writer.send(turn({ text: 'And the tax' }))
    await writer.send(turn({ agent: OWN }))
    await writer.send(turn({ conversation: 'c2' }))
    const sessions = runs().map(sessionOf)
    expect(sessions.map((session) => session.flag)).toEqual([
      '--session-id',
      '--session',
      '--session-id',
      '--session-id',
    ])
    expect(sessions[1]?.id).toBe(sessions[0]?.id)
    expect(new Set(sessions.map((session) => session.id)).size).toBe(3)
  })

  it('tells the agent what the user has it told now, turn by turn', async () => {
    await writer.send(turn())
    instructions = 'Write it my way.'
    await writer.send(turn({ text: 'And the tax' }))
    expect(runs().map((run) => argument(run, '--system-prompt'))).toEqual([
      ISSUE_WRITER_PROMPT,
      'Write it my way.',
    ])
  })

  it('names an issue the user wrote, told so instead, with its pictures shown and no folder but its own to look in', async () => {
    plan({ kind: 'answer', reply: NAMES })
    const shot = path.join(folder, 'shot.png')
    fs.writeFileSync(shot, STILL_PNG)
    const attachments: ChatTurnAttachment[] = [
      { name: 'shot.png', kind: 'image', path: shot, fresh: true },
    ]
    const agent = { ...ON_DEEPSEEK, model: 'deepseek-vision' }
    await expect(writer.send(turn({ ...NAMING, agent, attachments }))).resolves.toEqual(NAMED)
    const [run] = runs()
    expect(argument(run, '--system-prompt')).toBe('Name it.')
    expect(JSON.parse(run?.readable ?? '[]')).toEqual([work])
    expect(run?.args.slice(run.args.indexOf('--'))).toEqual(['--', `@${shot}`])
    expect(run?.message).toBe(
      `<project>storefront</project>\n\n<attachments>\n- shot.png (picture, shown with this message): ${shot}\n</attachments>\n\n<description>\nThe coupon field is too narrow.\n</description>\n\nName this task.`,
    )
  })

  it('answers what it is asked without any tool, telling what it has written as it writes, and keeps nothing', async () => {
    plan({ kind: 'answer', reply: 'Bonjour.' })
    const written: string[] = []
    await expect(
      writer.send(turn(askingTurn('q1', 'Say hello in French.')), undefined, (text) =>
        written.push(text),
      ),
    ).resolves.toEqual({ kind: 'reply', text: 'Bonjour.' })
    expect(written).toEqual(['Bonj', 'Bonjour.'])
    const [run] = runs()
    expect(run?.message).toBe('Say hello in French.')
    expect(argument(run, '--system-prompt')).toBe('Answer it.')
    expect(run?.args).toEqual(expect.arrayContaining(['--no-tools', '--no-session']))
    expect(fs.readdirSync(sessionsFolder)).toEqual([])
  })

  it('starts the conversation afresh where Pi no longer has it', async () => {
    plan(
      { kind: 'answer', reply: ISSUE },
      { kind: 'lost', reply: 'Which project?' },
      { kind: 'lost', reply: 'Which project?' },
    )
    await writer.send(turn())
    await expect(writer.send(turn({ text: 'And the tax' }))).resolves.toEqual({
      kind: 'reply',
      text: 'Which project?',
    })
    const sessions = runs().map(sessionOf)
    expect(sessions.map((session) => session.flag)).toEqual([
      '--session-id',
      '--session',
      '--session-id',
    ])
    expect(sessions[2]?.id).not.toBe(sessions[0]?.id)
  })

  it('tries a failed request again as Pi does, saying so', async () => {
    plan({ kind: 'retry', reply: ISSUE })
    const activities: ChatActivity[] = []
    await expect(
      writer.send(turn(), (activity) => activities.push(activity)),
    ).resolves.toMatchObject({ kind: 'issue' })
    expect(activities).toContainEqual({ kind: 'retrying', message: '' })
  })

  it("says why a run failed, in Pi's words, and starts afresh after it", async () => {
    plan(
      { kind: 'answer', reply: ISSUE },
      {
        kind: 'fail',
        stderr:
          'No API key found for hoot-deepseek.\n\nUse /login to log into a provider via OAuth or API key. See: …\n',
        code: 1,
      },
      {
        kind: 'fail',
        stderr:
          'Warning: No models available.\n\x1b[31mError: Model "hoot-deepseek/deepseek-k9" not found. Use --list-models to see available models.\x1b[39m\n',
        code: 1,
      },
      { kind: 'error', error: '401 {"type":"error","error":{"message":"invalid x-api-key"}}' },
      { kind: 'cutoff' },
      { kind: 'unsettled' },
      { kind: 'answer', reply: ISSUE },
    )
    await writer.send(turn())
    await expect(writer.send(turn())).rejects.toThrow(/^No API key found for hoot-deepseek\.$/)
    await expect(writer.send(turn())).rejects.toThrow(
      /^Model "hoot-deepseek\/deepseek-k9" not found\. Use --list-models to see available models\.$/,
    )
    await expect(writer.send(turn())).rejects.toThrow('invalid x-api-key')
    await expect(writer.send(turn())).rejects.toThrow("The model's answer was cut off.")
    await expect(writer.send(turn())).rejects.toThrow('Pi ended without an answer (0).')
    await writer.send(turn())
    expect(runs().map((run) => sessionOf(run).flag)).toEqual([
      '--session-id',
      '--session',
      '--session-id',
      '--session-id',
      '--session-id',
      '--session-id',
      '--session-id',
    ])
  })

  it('stops a run when asked, and goes on with the conversation the message went into', async () => {
    plan({ kind: 'hang' }, { kind: 'answer', reply: ISSUE })
    const { sent } = await runningTurn()
    expect(writer.busy()).toBe(true)
    await writer.stop('c1')
    await expect(sent).resolves.toEqual({ kind: 'stopped' })
    expect(writer.busy()).toBe(false)
    await writer.send(turn())
    const sessions = runs().map(sessionOf)
    expect(sessions[1]).toEqual({ flag: '--session', id: sessions[0]?.id })
  })

  it('gives up on a run that stays silent', async () => {
    plan({ kind: 'silent' })
    const quiet = newWriter({ silenceMs: 300 })
    try {
      await expect(quiet.send(turn())).rejects.toThrow('The model stopped answering.')
    } finally {
      quiet.close()
    }
  })

  it('ends its runs as Hoot quits', async () => {
    plan({ kind: 'hang' })
    const { sent } = await runningTurn()
    writer.close()
    await expect(sent).rejects.toThrow('Pi ended.')
  })
})
