import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatActivity } from '../../shared/issue-chat'
import { ownProvider, type ModelCatalogs, type Provider } from '../../shared/providers'
import { removeTestFolder } from '../test-support'
import {
  ClaudeIssueWriter,
  claudeTakesPictures,
  claudeWriterArguments,
  claudeWriterSettings,
  eventActivity,
  type ClaudeWriterAgent,
  type ClaudeWriterTurn,
} from './claude-writer'
import { ISSUE_WRITER_PROMPT } from './issue-writer-protocol'
import { askingTurn } from './turns'

/**
 * A stand-in for Claude Code without its terminal interface: it notes how it
 * was run in the file FAKE_LOG names, a JSON line a run, and does what the
 * step of FAKE_PLAN's list for its run says, the last one for every run past
 * the list's end.
 */
const FAKE_CLAUDE = String.raw`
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
  const settingsFile = flag('--settings')
  fs.appendFileSync(
    log,
    JSON.stringify({
      args,
      cwd: process.cwd(),
      message: JSON.parse(input),
      retries: process.env.CLAUDE_CODE_MAX_RETRIES ?? null,
      folderInstructions: process.env.CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD ?? null,
      settings: JSON.parse(fs.readFileSync(settingsFile, 'utf8')),
      settingsMode: fs.statSync(settingsFile).mode & 0o777,
    }) + '\n',
  )
  const session = flag('--resume') ?? flag('--session-id')
  const result = (fields) => write({ type: 'result', session_id: session, ...fields })
  if (step.kind === 'lost' && flag('--resume') !== null) {
    const error = 'No conversation found with session ID: ' + session
    process.stderr.write(error + '\n')
    result({ subtype: 'error_during_execution', is_error: true, errors: [error] })
    process.exitCode = 1
    return
  }
  if (step.kind === 'hang') {
    process.on('SIGINT', () => {
      result({ subtype: 'error_during_execution', is_error: true, errors: [] })
      process.exit(0)
    })
    write({ type: 'system', subtype: 'status', status: 'requesting' })
    setInterval(() => {}, 1000)
    return
  }
  if (step.kind === 'silent') {
    setInterval(() => {}, 1000)
    return
  }
  if (step.kind === 'fail') {
    if (step.stderr) process.stderr.write(step.stderr)
    if (step.result) result(step.result)
    process.exitCode = step.code
    return
  }
  const start = (type) => ({
    type: 'stream_event',
    event: { type: 'content_block_start', index: 0, content_block: { type } },
  })
  write({ type: 'system', subtype: 'init', session_id: session, tools: ['Glob', 'Grep', 'Read'] })
  write({ type: 'system', subtype: 'status', status: 'requesting' })
  write(start('thinking'))
  write({
    type: 'assistant',
    message: {
      content: [
        { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/project/src/cart.js' } },
      ],
    },
  })
  write({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1' }] } })
  write(start('text'))
  const half = Math.floor(step.reply.length / 2)
  for (const text of [step.reply.slice(0, half), step.reply.slice(half)]) {
    write({
      type: 'stream_event',
      event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    })
  }
  write({ type: 'assistant', message: { content: [{ type: 'text', text: step.reply }] } })
  result({ subtype: 'success', is_error: false, result: step.reply })
})
`

/** What the stand-in does in a run. */
type Step =
  | { kind: 'answer'; reply: string }
  /** Answers, unless it is to go on with a conversation, which it says it does not have. */
  | { kind: 'lost'; reply: string }
  /** Waits to be stopped, which it says as Claude Code does. */
  | { kind: 'hang' }
  /** Says nothing, ever. */
  | { kind: 'silent' }
  | { kind: 'fail'; stderr?: string; result?: Record<string, unknown>; code: number }

/** How the stand-in was run. */
interface FakeRun {
  args: string[]
  cwd: string
  message: { type: string; message: { content: Record<string, unknown>[] }; session_id: string }
  retries: string | null
  folderInstructions: string | null
  settings: Record<string, unknown>
  settingsMode: number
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

const ON_DEEPSEEK: ClaudeWriterAgent = {
  provider: deepseek,
  model: 'deepseek-pro',
  effort: null,
  modelMap: {},
  leavesRoles: false,
}

const SUBSCRIPTION: ClaudeWriterAgent = {
  provider: ownProvider('claude'),
  model: null,
  effort: null,
  modelMap: {},
  leavesRoles: false,
}

const turn = (changes: Partial<ClaudeWriterTurn> = {}): ClaudeWriterTurn => ({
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
let writer: ClaudeIssueWriter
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
  const at = run.args.findIndex((arg) => arg === '--resume' || arg === '--session-id')
  return { flag: run.args[at], id: run.args[at + 1] }
}

/** The folders a run was let look in besides its own. */
const addedFolders = (run: FakeRun) =>
  run.args.flatMap((arg, index) => (arg === '--add-dir' ? [run.args[index + 1]] : []))

const newWriter = (changes: { silenceMs?: number; file?: string } = {}) =>
  new ClaudeIssueWriter({
    command: async () => ({
      file: changes.file ?? process.execPath,
      args: [path.join(folder, 'fake-claude.cjs')],
      env: {
        ...process.env,
        // As the user may have set it, to read the instructions of folders added.
        CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1',
        FAKE_LOG: path.join(folder, 'runs.jsonl'),
        FAKE_PLAN: path.join(folder, 'plan.json'),
      },
    }),
    instructions: (job) => ({ write: instructions, name: 'Name it.', ask: 'Answer it.' })[job],
    folder: work,
    settingsFolder,
    catalogs: () => catalogs,
    log: () => {},
    ...(changes.silenceMs === undefined ? {} : { silenceMs: changes.silenceMs }),
  })

/**
 * Sends a turn that runs until it is stopped, resolved once the run is
 * under way, with what the turn comes to.
 */
async function runningTurn(changes: Partial<ClaudeWriterTurn> = {}) {
  const { promise: running, resolve: started } = Promise.withResolvers<void>()
  const sent = writer.send(turn(changes), () => started())
  await running
  return { sent }
}

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-claude-writer-'))
  work = path.join(folder, 'work')
  settingsFolder = path.join(folder, 'settings')
  fs.writeFileSync(path.join(folder, 'fake-claude.cjs'), FAKE_CLAUDE)
  plan({ kind: 'answer', reply: ISSUE })
  instructions = ISSUE_WRITER_PROMPT
  writer = newWriter()
})

afterEach(async () => {
  writer.close()
  await removeTestFolder(folder)
})

describe('ClaudeIssueWriter', () => {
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
      { kind: 'writing' },
    ])
    const [run] = runs()
    expect(run?.message).toEqual({
      type: 'user',
      message: {
        role: 'user',
        content: [
          {
            type: 'text',
            text: '<projects>\n- storefront\n- docs\n</projects>\n\n<request>\nThe total is wrong\n</request>',
          },
        ],
      },
      parent_tool_use_id: null,
      session_id: run === undefined ? '' : sessionOf(run).id,
    })
    // Trying a request again a few times at most, so that what went wrong shows soon.
    expect(run?.retries).toBe('3')
  })

  it('runs in a folder of its own, which holds nothing, with settings of its own for the run alone', async () => {
    // What a Hoot that did not quit left behind.
    fs.mkdirSync(settingsFolder)
    fs.writeFileSync(path.join(settingsFolder, 'old.json'), '{}')
    await writer.send(turn())
    const [run] = runs()
    expect(fs.realpathSync.native(run?.cwd ?? '')).toBe(fs.realpathSync.native(work))
    expect(fs.readdirSync(work)).toEqual([])
    expect(run?.settings).toMatchObject({
      env: { ANTHROPIC_AUTH_TOKEN: 'sk-deepseek' },
      model: 'deepseek-pro',
    })
    // Readable by the user alone, as it holds the provider's key.
    expect(run?.settingsMode).toBe(process.platform === 'win32' ? 0o666 : 0o600)
    expect(fs.readdirSync(settingsFolder)).toEqual([])
  })

  it('goes on in the same conversation of Claude Code, and starts another for another agent', async () => {
    await writer.send(turn())
    await writer.send(turn({ text: 'And the tax' }))
    await writer.send(turn({ agent: SUBSCRIPTION }))
    await writer.send(turn({ conversation: 'c2' }))
    const sessions = runs().map(sessionOf)
    expect(sessions.map((session) => session.flag)).toEqual([
      '--session-id',
      '--resume',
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
    expect(runs().map((run) => run.args[run.args.indexOf('--system-prompt') + 1])).toEqual([
      ISSUE_WRITER_PROMPT,
      'Write it my way.',
    ])
  })

  it('names an issue the user wrote, told so instead, with its pictures shown and no tool or folder to look in', async () => {
    plan({ kind: 'answer', reply: NAMES })
    const picture = path.join(folder, 'a.png')
    fs.writeFileSync(picture, 'picture')
    const attachments = [{ name: 'a.png', kind: 'image' as const, path: picture, fresh: true }]
    await expect(
      writer.send(turn({ ...NAMING, agent: SUBSCRIPTION, attachments })),
    ).resolves.toEqual(NAMED)
    const [run] = runs()
    expect(run?.args[run.args.indexOf('--system-prompt') + 1]).toBe('Name it.')
    expect(run?.args[run.args.indexOf('--tools') + 1]).toBe('')
    expect(addedFolders(run!)).toEqual([])
    const [said, shown] = run!.message.message.content
    expect(said?.text).toBe(
      `<project>storefront</project>\n\n<attachments>\n- a.png (picture, shown with this message): ${picture}\n</attachments>\n\n<description>\nThe coupon field is too narrow.\n</description>\n\nName this task.`,
    )
    expect(shown).toMatchObject({ type: 'image' })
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
    expect(run?.message.message.content).toEqual([{ type: 'text', text: 'Say hello in French.' }])
    expect(run?.args[run.args.indexOf('--system-prompt') + 1]).toBe('Answer it.')
    expect(run?.args[run.args.indexOf('--tools') + 1]).toBe('')
    expect(run?.args).toContain('--no-session-persistence')
  })

  it('starts the conversation afresh where Claude Code no longer has it', async () => {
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
      '--resume',
      '--session-id',
    ])
    expect(sessions[2]?.id).not.toBe(sessions[0]?.id)
  })

  it("says why a run failed, in Claude Code's words where it gives any, and starts afresh after it", async () => {
    plan(
      { kind: 'answer', reply: ISSUE },
      {
        kind: 'fail',
        result: { subtype: 'success', is_error: true, result: 'API Error: 500 Internal error' },
        code: 1,
      },
      { kind: 'fail', stderr: 'Something broke\nfor good\n', code: 2 },
      { kind: 'fail', code: 3 },
      { kind: 'answer', reply: ISSUE },
    )
    await writer.send(turn())
    await expect(writer.send(turn())).rejects.toThrow('API Error: 500 Internal error')
    await expect(writer.send(turn())).rejects.toThrow(/^for good$/)
    await expect(writer.send(turn())).rejects.toThrow('Claude Code ended without an answer (3).')
    await writer.send(turn())
    expect(runs().map((run) => sessionOf(run).flag)).toEqual([
      '--session-id',
      '--resume',
      '--session-id',
      '--session-id',
      '--session-id',
    ])
  })

  it('stops a run when asked, and goes on with the conversation after it', async () => {
    plan({ kind: 'answer', reply: ISSUE }, { kind: 'hang' }, { kind: 'answer', reply: ISSUE })
    await writer.send(turn())
    const { sent } = await runningTurn()
    expect(writer.busy()).toBe(true)
    await writer.stop('c1')
    await expect(sent).resolves.toEqual({ kind: 'stopped' })
    expect(writer.busy()).toBe(false)
    await writer.send(turn())
    const sessions = runs().map(sessionOf)
    expect(sessions[2]).toEqual({ flag: '--resume', id: sessions[0]?.id })
  })

  it('refuses a turn while one of the same conversation runs', async () => {
    plan({ kind: 'hang' })
    const { sent } = await runningTurn()
    await expect(writer.send(turn())).rejects.toThrow('The agent is still at work.')
    await writer.stop('c1')
    await expect(sent).resolves.toEqual({ kind: 'stopped' })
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
    await expect(sent).rejects.toThrow('Claude Code ended.')
  })

  it('says that Claude Code could not start', async () => {
    const missing = newWriter({ file: path.join(folder, 'missing') })
    await expect(missing.send(turn())).rejects.toThrow('Could not start Claude Code:')
  })

  it('shows the model the pictures of this message, where it takes them', async () => {
    const picture = path.join(folder, 'a.png')
    fs.writeFileSync(picture, 'picture')
    const attachments = [{ name: 'shot.png', kind: 'image' as const, path: picture, fresh: true }]
    await writer.send(turn({ agent: SUBSCRIPTION, attachments }))
    await writer.send(turn({ conversation: 'c2', attachments }))
    await writer.send(
      turn({
        conversation: 'c3',
        agent: { ...ON_DEEPSEEK, model: 'deepseek-vision' },
        attachments,
      }),
    )
    const gone = [{ ...attachments[0]!, path: path.join(folder, 'gone.png') }]
    await writer.send(turn({ conversation: 'c4', agent: SUBSCRIPTION, attachments: gone }))
    const contents = runs().map((run) => run.message.message.content)
    const image = {
      type: 'image',
      source: {
        type: 'base64',
        media_type: 'image/png',
        data: Buffer.from('picture').toString('base64'),
      },
    }
    expect(contents.map((content) => content.slice(1))).toEqual([[image], [], [image], []])
    expect(contents[0]?.[0]?.text).toContain(
      `- shot.png (picture, shown with this message): ${picture}`,
    )
    expect(contents[1]?.[0]?.text).toContain(`- shot.png (picture, not shown): ${picture}`)
    expect(contents[3]?.[0]?.text).toContain('- shot.png (picture, not shown)')
  })

  it('lets the agent look in the folders of what is attached', async () => {
    const real = fs.realpathSync.native(folder)
    const media = path.join(real, 'media')
    const designs = path.join(real, 'designs')
    fs.mkdirSync(media)
    fs.mkdirSync(designs)
    await writer.send(
      turn({
        attachments: [
          { name: 'log.txt', kind: 'file', path: path.join(media, 'a.txt'), fresh: false },
          { name: 'designs', kind: 'folder', path: designs, fresh: true },
        ],
      }),
    )
    const [run] = runs()
    expect(run === undefined ? [] : addedFolders(run)).toEqual([media, designs])
    // Not the instructions a folder holds.
    expect(run?.folderInstructions).toBe('0')
  })
})

describe('claudeWriterArguments', () => {
  it('runs Claude Code restricted, with the tools that look at files, its own instructions and settings, and the model and effort level', () => {
    expect(
      claudeWriterArguments({
        job: 'write',
        instructions: ISSUE_WRITER_PROMPT,
        agent: { model: 'deepseek-pro', effort: 'max' },
        settingsFile: '/settings.json',
        readable: ['/a', '/b'],
        sessionId: 's1',
        resume: false,
      }),
    ).toEqual([
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--restricted',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--tools',
      'Read,Grep,Glob',
      '--permission-mode',
      'dontAsk',
      '--system-prompt',
      ISSUE_WRITER_PROMPT,
      '--settings',
      '/settings.json',
      '--model',
      'deepseek-pro',
      '--effort',
      'max',
      '--add-dir',
      '/a',
      '--add-dir',
      '/b',
      '--session-id',
      's1',
    ])
    expect(
      claudeWriterArguments({
        job: 'write',
        instructions: ISSUE_WRITER_PROMPT,
        agent: { model: null, effort: null },
        settingsFile: '/settings.json',
        readable: [],
        sessionId: 's1',
        resume: true,
      }).slice(-4),
    ).toEqual(['--settings', '/settings.json', '--resume', 's1'])
  })
})

describe('claudeWriterSettings', () => {
  it("gives the provider's environment, its model, and the effort level it starts at, without Hoot's hooks", () => {
    const settings = claudeWriterSettings(ON_DEEPSEEK, catalogs, ['ANTHROPIC_API_KEY', 'PATH'])
    expect(settings).not.toHaveProperty('hooks')
    expect(settings).toMatchObject({
      env: {
        ANTHROPIC_AUTH_TOKEN: 'sk-deepseek',
        // Unset, as the login shell's would apply otherwise.
        ANTHROPIC_API_KEY: '',
      },
      model: 'deepseek-pro',
      effortLevel: 'high',
    })
    expect(settings.env).not.toHaveProperty('PATH')
    // An effort level the agent picks goes in its arguments.
    expect(
      claudeWriterSettings({ ...ON_DEEPSEEK, effort: 'max' }, catalogs, []),
    ).not.toHaveProperty('effortLevel')
  })

  it("runs the subscription on the account's own model, unsetting a provider the login shell sets", () => {
    expect(
      claudeWriterSettings(SUBSCRIPTION, catalogs, ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN']),
    ).toEqual({
      env: expect.objectContaining({ ANTHROPIC_BASE_URL: '', ANTHROPIC_AUTH_TOKEN: '' }),
      model: '',
    })
  })
})

describe('claudeTakesPictures', () => {
  it("takes pictures on Claude's own models, and on others models.dev says take them", () => {
    const cloud: Provider = { ...deepseek, presetId: null, cloud: { kind: 'bedrock', region: 'x' } }
    const relay: Provider = { ...deepseek, presetId: null, models: ['claude-opus-9'] }
    expect(claudeTakesPictures(SUBSCRIPTION, catalogs)).toBe(true)
    expect(claudeTakesPictures({ ...ON_DEEPSEEK, provider: cloud }, catalogs)).toBe(true)
    expect(claudeTakesPictures({ ...ON_DEEPSEEK, provider: relay, model: null }, catalogs)).toBe(
      true,
    )
    expect(claudeTakesPictures(ON_DEEPSEEK, catalogs)).toBe(false)
    expect(claudeTakesPictures({ ...ON_DEEPSEEK, model: 'deepseek-vision' }, catalogs)).toBe(true)
    expect(claudeTakesPictures({ ...ON_DEEPSEEK, model: 'unlisted' }, catalogs)).toBe(false)
    // A role left to Claude Code runs a model of Claude's.
    expect(
      claudeTakesPictures(
        { ...ON_DEEPSEEK, provider: { ...relay, models: [] }, model: null, leavesRoles: true },
        catalogs,
      ),
    ).toBe(true)
  })
})

describe('eventActivity', () => {
  it("tells what the agent does from Claude Code's events", () => {
    const attached = [
      { name: 'log.txt', kind: 'file' as const, path: '/media/0a1b.txt', fresh: true },
    ]
    expect(eventActivity({ type: 'system', subtype: 'api_retry', attempt: 1 }, [])).toEqual([
      { kind: 'retrying', message: '' },
    ])
    expect(eventActivity({ type: 'system', subtype: 'status', status: 'requesting' }, [])).toEqual([
      { kind: 'thinking' },
    ])
    expect(
      eventActivity(
        {
          type: 'stream_event',
          event: { type: 'content_block_start', content_block: { type: 'redacted_thinking' } },
        },
        [],
      ),
    ).toEqual([{ kind: 'thinking' }])
    expect(
      eventActivity(
        {
          type: 'assistant',
          message: {
            content: [
              { type: 'tool_use', name: 'Read', input: { file_path: '/media/0a1b.txt' } },
              { type: 'tool_use', name: 'Grep', input: { pattern: 'total', path: '/p' } },
              { type: 'text', text: 'Done' },
            ],
          },
        },
        attached,
      ),
    ).toEqual([
      { kind: 'tool', tool: 'read', target: 'log.txt' },
      { kind: 'tool', tool: 'grep', target: 'total' },
    ])
    expect(eventActivity({ type: 'system', subtype: 'init' }, [])).toEqual([])
    expect(
      eventActivity({ type: 'stream_event', event: { type: 'content_block_delta' } }, []),
    ).toEqual([])
    expect(eventActivity({ type: 'result', subtype: 'success' }, [])).toEqual([])
  })
})
