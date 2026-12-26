import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatActivity, ChatTurnAttachment } from '../../shared/issue-chat'
import { ownProvider } from '../../shared/providers'
import { removeTestFolder } from '../test-support'
import {
  antigravityAgentFile,
  antigravityAgentFilePath,
  AntigravityIssueWriter,
  antigravityWriterArguments,
  antigravityWriterSettings,
  type AntigravityWriterTurn,
} from './antigravity-writer'
import { ISSUE_WRITER_PROMPT } from './issue-writer-protocol'
import { askingTurn } from './turns'
import type { SessionWriterAgent } from './writer-agent'

/**
 * A stand-in for Antigravity CLI without its terminal interface: it notes
 * how it was run in the file FAKE_LOG names, a JSON line a run, and does
 * what the step of FAKE_PLAN's list for its run says, the last one for
 * every run past the list's end.
 */
const FAKE_AGY = String.raw`
const fs = require('node:fs')
const path = require('node:path')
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
  if (args[0] === 'conversations') {
    fs.appendFileSync(process.env.FAKE_DELETED, JSON.stringify(args) + '\n')
    return
  }
  const runs = fs.existsSync(log)
    ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length
    : 0
  const plan = JSON.parse(fs.readFileSync(process.env.FAKE_PLAN, 'utf8'))
  const step = plan[Math.min(runs, plan.length - 1)]
  const agentFile = path.join(process.cwd(), '.agents', 'agents', flag('--agent') + '.md')
  fs.appendFileSync(
    log,
    JSON.stringify({
      args,
      cwd: process.cwd(),
      message: JSON.parse(input),
      settings: JSON.parse(flag('--settings')),
      agentFile: fs.existsSync(agentFile) ? fs.readFileSync(agentFile, 'utf8') : null,
      temp: process.platform === 'win32' ? process.env.TEMP : process.env.TMPDIR,
    }) + '\n',
  )
  const resumed = (args.find((arg) => arg.startsWith('--conversation=')) ?? '').slice(15) || null
  const result = (fields) =>
    write({ event: 'result', result: { conversation_id: id, num_turns: 1, ...fields } })
  if (step.kind === 'lost' && resumed !== null) {
    const error = 'conversation "' + resumed + '" not found'
    write({ event: 'result', result: { conversation_id: resumed, status: 'ERROR', response: '', error, finished_reason: 'error' } })
    process.stderr.write('error: ' + error + '\n')
    process.exitCode = 1
    return
  }
  if (step.kind === 'refused') {
    const error = 'invalid model selection (--model "' + (flag('--model') ?? '') + '" --effort "' + flag('--effort') + '"): --effort is not supported for the current model'
    write({ event: 'result', result: { conversation_id: '', status: 'ERROR', response: '', error, duration_seconds: 0, num_turns: 0, finished_reason: 'error' } })
    process.stderr.write('error: ' + error + '\n')
    process.exitCode = 1
    return
  }
  if (step.kind === 'stderr') {
    process.stderr.write(step.stderr)
    process.exitCode = step.code
    return
  }
  const id = step.kind === 'renamed' || resumed === null ? 'conv-' + (runs + 1) : resumed
  const update = (fields) =>
    write({ event: 'step_update', step_update: { conversation_id: id, state: 'DONE', ...fields } })
  write({ event: 'init', conversation_id: id, init: { cwd: process.cwd(), agent: flag('--agent') } })
  update({ step_type: 'user_input' })
  if (step.kind === 'hang') {
    process.on('SIGINT', () => {
      result({ status: 'ERROR', response: '', error: 'interrupted', finished_reason: 'interrupted' })
      process.exit(1)
    })
    setInterval(() => {}, 1000)
    return
  }
  if (step.kind === 'silent') {
    setInterval(() => {}, 1000)
    return
  }
  if (step.kind === 'loop') {
    setInterval(() => {
      update({ step_type: 'agent_response' })
      update({ step_type: 'error_message' })
    }, 1)
    return
  }
  if (step.kind === 'fail') {
    update({ step_type: 'error_message' })
    result({ status: 'ERROR', response: '', error: step.error, finished_reason: 'error' })
    process.stderr.write('error: ' + step.error + '\nAGY_ERROR: {}\n')
    process.exitCode = 3
    return
  }
  const read = (file, state, error) =>
    update({
      step_type: 'tool',
      state,
      tool_name: 'read_file',
      tool_info: { name: 'read_file', parameters: { Path: file }, ...(error ? { error } : {}) },
    })
  update({ step_type: 'agent_response', state: 'ACTIVE', text_delta: 'Let me look first.\n' })
  update({ step_type: 'agent_response' })
  if (step.kind === 'denied') {
    read('/etc/hosts', 'ACTIVE')
    read('/etc/hosts', 'ERROR', {
      type: 'TOOL_ERROR',
      message: 'permission check failed for read_file "/etc/hosts": user denied permission for read_file(/private/etc/hosts)',
    })
    result({ status: 'SUCCESS', response: 'Let me look first.\n', denied_actions: [{ action: 'read_file', display_name: 'ReadFile' }] })
    return
  }
  read('/project/src/cart.js', 'ACTIVE')
  read('/project/src/cart.js', 'DONE')
  const half = Math.floor(step.reply.length / 2)
  update({ step_type: 'agent_response', state: 'ACTIVE', text_delta: step.reply.slice(0, half) })
  update({ step_type: 'agent_response', text_delta: step.reply.slice(half) + '\n' })
  result({ status: 'SUCCESS', response: 'Let me look first.\n' + step.reply + '\n' })
})
`

/** What the stand-in does in a run. */
type Step =
  | { kind: 'answer'; reply: string }
  /** Answers, unless it is to go on with a conversation, which it says it does not have. */
  | { kind: 'lost'; reply: string }
  /** Answers in a conversation of another id, as one before 1.5.20 did for one it lacked. */
  | { kind: 'renamed'; reply: string }
  /** Tries to read a file it was not let read, which ends its turn. */
  | { kind: 'denied' }
  /** The model fails for good. */
  | { kind: 'fail'; error: string }
  /** Ends before it starts, as its model does not come in the effort level it was given. */
  | { kind: 'refused' }
  /** Ends before it starts, saying why on its error output alone. */
  | { kind: 'stderr'; stderr: string; code: number }
  /** Tries the model again without end, as where it answers with nothing. */
  | { kind: 'loop' }
  /** Waits to be stopped, which it says as Antigravity CLI does. */
  | { kind: 'hang' }
  /** Says nothing more, ever. */
  | { kind: 'silent' }

/** How the stand-in was run. */
interface FakeRun {
  args: string[]
  cwd: string
  message: { event: string; message: { content: string } }
  settings: {
    agentMode: string
    toolPermission: string
    allowNonWorkspaceAccess: boolean
    permissions: { allow: string[]; ask: string[]; deny: string[] }
  }
  agentFile: string | null
  temp: string | undefined
}

const ISSUE =
  '<issue><title>Fix the total</title><project>storefront</project><priority>high</priority><description>Tax is added twice.</description></issue>'

const STOREFRONT = { id: 1, root: '/work/storefront', name: 'storefront', icon: null }
const DOCS = { id: 2, root: '/work/docs', name: 'docs', icon: null }

const ON_ACCOUNT: SessionWriterAgent = {
  provider: ownProvider('antigravity'),
  model: 'gemini-3.1-pro',
  effort: 'high',
}

const turn = (changes: Partial<AntigravityWriterTurn> = {}): AntigravityWriterTurn => ({
  job: 'write',
  conversation: 'c1',
  picked: null,
  agent: ON_ACCOUNT,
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
let tempFolder: string
let home: string
let writer: AntigravityIssueWriter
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

/** The arguments of each run that deleted a conversation. */
const deleted = (): string[][] => {
  const file = path.join(folder, 'deleted.jsonl')
  if (!fs.existsSync(file)) return []
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[])
}

/** The effort level a run was given; `null` for none. */
const effortOf = (run: FakeRun) =>
  run.args.includes('--effort') ? run.args[run.args.indexOf('--effort') + 1] : null

/** The conversation a run went on with; `null` for one it started. */
const resumedIn = (run: FakeRun) =>
  run.args.find((arg) => arg.startsWith('--conversation='))?.slice('--conversation='.length) ?? null

const newWriter = (changes: { silenceMs?: number } = {}) =>
  new AntigravityIssueWriter({
    command: async () => ({
      file: process.execPath,
      args: [path.join(folder, 'fake-agy.cjs')],
      env: {
        ...process.env,
        FAKE_LOG: path.join(folder, 'runs.jsonl'),
        FAKE_PLAN: path.join(folder, 'plan.json'),
        FAKE_DELETED: path.join(folder, 'deleted.jsonl'),
      },
    }),
    instructions: (job) => ({ write: instructions, name: 'Name it.', ask: 'Answer it.' })[job],
    folder: work,
    home,
    tempFolder,
    log: () => {},
    ...(changes.silenceMs === undefined ? {} : { silenceMs: changes.silenceMs }),
  })

/**
 * Sends a turn that runs until it is stopped, resolved once Antigravity CLI
 * named the conversation and took the message in, with what the turn comes
 * to.
 */
async function runningTurn(changes: Partial<AntigravityWriterTurn> = {}) {
  const { promise: running, resolve: started } = Promise.withResolvers<void>()
  let heard = 0
  const sent = writer.send(turn(changes), () => {
    heard += 1
    if (heard === 2) started()
  })
  await running
  return { sent }
}

beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-agy-writer-')))
  work = path.join(folder, 'work')
  tempFolder = path.join(folder, 'temp')
  home = path.join(folder, 'home')
  fs.writeFileSync(path.join(folder, 'fake-agy.cjs'), FAKE_AGY)
  plan({ kind: 'answer', reply: ISSUE })
  instructions = ISSUE_WRITER_PROMPT
  writer = newWriter()
})

afterEach(async () => {
  writer.close()
  await removeTestFolder(folder)
})

describe('antigravityAgentFile', () => {
  it('defines an agent with the writer’s instructions alone, under one heading, and the tool that reads a file', () => {
    const file = antigravityAgentFile('write', ISSUE_WRITER_PROMPT)
    expect(file.startsWith('---\nname: hoot-issue-writer\n')).toBe(true)
    const [, front, body] = file.split('---\n')
    expect(front).toContain('tools:\n  - read_file\n')
    expect(front).toContain('excludeDefaultComponents: true\n')
    expect(front).toContain('inheritMcp: false\n')
    expect(body?.split('\n').filter((line) => line.startsWith('# '))).toEqual(['# Instructions'])
    expect(body).toContain('## What to reply')
    expect(body?.replace(/^## /gm, '# ')).toContain(ISSUE_WRITER_PROMPT)
  })

  it('defines another agent for each job, in a file of its own', () => {
    expect(
      antigravityAgentFile('name', 'Name it.').startsWith('---\nname: hoot-issue-namer\n'),
    ).toBe(true)
    expect(antigravityAgentFilePath('/work', 'name')).toBe(
      path.join('/work', '.agents', 'agents', 'hoot-issue-namer.md'),
    )
    expect(antigravityAgentFilePath('/work', 'write')).toBe(
      path.join('/work', '.agents', 'agents', 'hoot-issue-writer.md'),
    )
    expect(antigravityAgentFile('ask', 'Answer it.').startsWith('---\nname: hoot-asked\n')).toBe(
      true,
    )
  })
})

describe('antigravityWriterSettings', () => {
  it('asks before reading anything else, which it cannot, lets it read what is attached, and none of its own data', () => {
    expect(antigravityWriterSettings(['/a/notes.txt', '/a/src', '/a/src'], '/home/me')).toEqual({
      agentMode: '',
      toolPermission: 'request-review',
      allowNonWorkspaceAccess: false,
      permissions: {
        allow: ['read_file(/a/notes.txt)', 'read_file(/a/src)'],
        ask: [],
        deny: [`read_file(${path.join('/home/me', '.gemini')})`],
      },
    })
  })
})

describe('antigravityWriterArguments', () => {
  it('runs the agent of Hoot’s, with the run’s settings, the model and effort level, in the conversation it goes on with', () => {
    const settings = { agentMode: '' }
    expect(
      antigravityWriterArguments({
        job: 'write',
        model: 'gemini-3.1-pro',
        effort: 'high',
        settings,
        conversation: 'conv-1',
      }),
    ).toEqual([
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--agent',
      'hoot-issue-writer',
      '--disable-slash-commands',
      '--settings',
      '{"agentMode":""}',
      '--model',
      'gemini-3.1-pro',
      '--effort',
      'high',
      '--conversation=conv-1',
    ])
    expect(
      antigravityWriterArguments({
        job: 'name',
        model: null,
        effort: null,
        settings,
        conversation: null,
      }),
    ).toEqual([
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--agent',
      'hoot-issue-namer',
      '--disable-slash-commands',
      '--settings',
      '{"agentMode":""}',
    ])
  })
})

describe('AntigravityIssueWriter', () => {
  it('turns what was said into an issue, telling what the agent does meanwhile, from what it wrote after it read', async () => {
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
      { kind: 'writing' },
      { kind: 'tool', tool: 'read', target: 'cart.js' },
      { kind: 'thinking' },
      { kind: 'writing' },
    ])
    const [run] = runs()
    expect(run?.message).toEqual({
      event: 'user',
      message: {
        content:
          '<projects>\n- storefront\n- docs\n</projects>\n\n<request>\nThe total is wrong\n</request>',
      },
    })
    expect(run?.args).toContain('--model')
    expect(resumedIn(run!)).toBeNull()
  })

  it('answers in plain text without what it wrote before it read', async () => {
    plan({ kind: 'answer', reply: 'Which project is it for?' })
    await expect(writer.send(turn())).resolves.toEqual({
      kind: 'reply',
      text: 'Which project is it for?',
    })
  })

  it('runs as an agent of Hoot’s in a folder of its own, reading what is attached, with a temporary folder of its own', async () => {
    // What a Hoot that did not quit left behind.
    fs.mkdirSync(tempFolder)
    fs.writeFileSync(path.join(tempFolder, 'old.txt'), 'old')
    const media = path.join(folder, 'media')
    fs.mkdirSync(media)
    fs.writeFileSync(path.join(media, 'shot.png'), 'png')
    const attachments: ChatTurnAttachment[] = [
      { name: 'shot.png', kind: 'image', path: path.join(media, 'shot.png'), fresh: true },
      { name: 'src', kind: 'folder', path: path.join(folder, 'src'), fresh: false },
    ]
    await writer.send(turn({ attachments }))
    const [run] = runs()
    expect(fs.realpathSync.native(run?.cwd ?? '')).toBe(work)
    expect(run?.agentFile).toBe(antigravityAgentFile('write', ISSUE_WRITER_PROMPT))
    expect(fs.readdirSync(work)).toEqual(['.agents'])
    expect(fs.existsSync(antigravityAgentFilePath(work, 'write'))).toBe(true)
    expect(run?.settings.permissions).toEqual({
      allow: [
        `read_file(${path.join(media, 'shot.png')})`,
        `read_file(${path.join(folder, 'src')})`,
      ],
      ask: [],
      deny: [`read_file(${path.join(home, '.gemini')})`],
    })
    expect(run?.temp).toBe(tempFolder)
    expect(fs.readdirSync(tempFolder)).toEqual([])
    // It cannot be shown pictures with a message.
    expect(run?.message.message.content).toContain('- shot.png (picture, not shown)')
  })

  it('goes on in the conversation Antigravity CLI named, and starts another for another agent', async () => {
    await writer.send(turn())
    await writer.send(turn({ text: 'And the tax' }))
    await writer.send(turn({ agent: { ...ON_ACCOUNT, effort: 'low' } }))
    await writer.send(turn({ conversation: 'c2' }))
    expect(runs().map(resumedIn)).toEqual([null, 'conv-1', null, null])
  })

  it('tells the agent what the user has it told now, turn by turn', async () => {
    await writer.send(turn())
    instructions = 'Write it my way.'
    await writer.send(turn({ text: 'And the tax' }))
    expect(runs().map((run) => run.agentFile)).toEqual([
      antigravityAgentFile('write', ISSUE_WRITER_PROMPT),
      antigravityAgentFile('write', 'Write it my way.'),
    ])
  })

  it('names an issue the user wrote, as an agent told so instead, which reads nothing', async () => {
    plan({ kind: 'answer', reply: NAMES })
    const shot = path.join(folder, 'shot.png')
    const attachments: ChatTurnAttachment[] = [
      { name: 'shot.png', kind: 'image', path: shot, fresh: true },
    ]
    await expect(writer.send(turn({ ...NAMING, attachments }))).resolves.toEqual(NAMED)
    const [run] = runs()
    expect(run?.args[run.args.indexOf('--agent') + 1]).toBe('hoot-issue-namer')
    expect(run?.agentFile).toBe(antigravityAgentFile('name', 'Name it.'))
    expect(run?.settings.permissions.allow).toEqual([])
    expect(run?.message.message.content).toBe(
      `<project>storefront</project>\n\n<attachments>\n- shot.png (picture, not shown): ${shot}\n</attachments>\n\n<description>\nThe coupon field is too narrow.\n</description>\n\nName this task.`,
    )
  })

  it('answers what it is asked, telling what it has written as it writes, and deletes the conversation after it', async () => {
    const reply = 'Bonjour.'
    plan({ kind: 'answer', reply })
    const written: string[] = []
    await expect(
      writer.send(turn(askingTurn('q1', 'Say hello in French.')), undefined, (text) =>
        written.push(text),
      ),
    ).resolves.toEqual({ kind: 'reply', text: expect.stringContaining(reply) })
    expect(written.at(-1)).toContain(reply)
    const [run] = runs()
    expect(run?.message.message.content).toBe('Say hello in French.')
    expect(run?.args[run.args.indexOf('--agent') + 1]).toBe('hoot-asked')
    expect(run?.agentFile).toBe(antigravityAgentFile('ask', 'Answer it.'))
    expect(run?.settings.permissions.allow).toEqual([])
    await expect.poll(deleted).toEqual([['conversations', 'clean', '--yes', 'conv-1']])

    // One that writes an issue goes on in its own.
    await writer.send(turn())
    expect(deleted()).toHaveLength(1)
  })

  it('names an issue at the lowest effort level, and does the rest at the agent’s own', async () => {
    plan({ kind: 'answer', reply: NAMES })
    const agent = { ...ON_ACCOUNT, model: null, effort: 'xhigh' }
    await expect(writer.send(turn({ ...NAMING, agent }))).resolves.toEqual(NAMED)
    await writer.send(turn({ agent }))
    await writer.send(turn({ ...askingTurn('q1', 'Say hello in French.'), agent }))
    expect(runs().map(effortOf)).toEqual(['low', 'xhigh', 'xhigh'])
    expect(runs().some((run) => run.args.includes('--model'))).toBe(false)
  })

  it('names an issue at the agent’s own effort level where its model does not come in the lowest', async () => {
    for (const effort of ['high', null]) {
      fs.rmSync(path.join(folder, 'runs.jsonl'), { force: true })
      plan({ kind: 'refused' }, { kind: 'answer', reply: NAMES })
      const agent = { ...ON_ACCOUNT, effort }
      await expect(writer.send(turn({ ...NAMING, agent }))).resolves.toEqual(NAMED)
      expect(runs().map(effortOf)).toEqual(['low', effort])
    }
  })

  it('says that its model does not come in the agent’s own effort level, running no more', async () => {
    plan({ kind: 'refused' })
    const refused =
      'invalid model selection (--model "gemini-3.1-pro" --effort "high"): --effort is not supported for the current model'
    await expect(writer.send(turn())).rejects.toThrow(refused)
    expect(runs()).toHaveLength(1)
    await expect(writer.send(turn(NAMING))).rejects.toThrow(refused)
    expect(runs().map(effortOf)).toEqual(['high', 'low', 'high'])
  })

  it('starts the conversation afresh where Antigravity CLI no longer has it', async () => {
    plan(
      { kind: 'answer', reply: ISSUE },
      { kind: 'lost', reply: 'Which project?' },
      { kind: 'lost', reply: 'Which project?' },
      { kind: 'answer', reply: ISSUE },
    )
    await writer.send(turn())
    await expect(writer.send(turn({ text: 'And the tax' }))).resolves.toEqual({
      kind: 'reply',
      text: 'Which project?',
    })
    await writer.send(turn({ text: 'And the fee' }))
    expect(runs().map(resumedIn)).toEqual([null, 'conv-1', null, 'conv-3'])
  })

  it('goes on in the conversation an older Antigravity CLI started in place of one it lacked', async () => {
    plan(
      { kind: 'answer', reply: ISSUE },
      { kind: 'renamed', reply: ISSUE },
      { kind: 'answer', reply: ISSUE },
    )
    await writer.send(turn())
    await writer.send(turn())
    await writer.send(turn())
    expect(runs().map(resumedIn)).toEqual([null, 'conv-1', 'conv-2'])
  })

  it('says which file the agent was not let read, and starts afresh after it', async () => {
    plan({ kind: 'answer', reply: ISSUE }, { kind: 'denied' }, { kind: 'answer', reply: ISSUE })
    await writer.send(turn())
    await expect(writer.send(turn())).rejects.toThrow(
      /^The agent was not allowed to read \/etc\/hosts\.$/,
    )
    await writer.send(turn())
    expect(runs().map(resumedIn)).toEqual([null, 'conv-1', null])
  })

  it("says why a run failed, in Antigravity CLI's words", async () => {
    plan(
      { kind: 'fail', error: 'agent executor error: Error 429, Status: RESOURCE_EXHAUSTED' },
      { kind: 'stderr', stderr: 'Fetching…\nerror: authentication failed or timed out\n', code: 1 },
      { kind: 'stderr', stderr: '', code: 2 },
    )
    await expect(writer.send(turn())).rejects.toThrow(
      'agent executor error: Error 429, Status: RESOURCE_EXHAUSTED',
    )
    await expect(writer.send(turn())).rejects.toThrow(/^authentication failed or timed out$/)
    await expect(writer.send(turn())).rejects.toThrow(
      'Antigravity CLI ended without an answer (2).',
    )
  })

  it('gives up on a run that tries the model again without end', async () => {
    plan({ kind: 'loop' })
    const activities: ChatActivity[] = []
    await expect(writer.send(turn(), (activity) => activities.push(activity))).rejects.toThrow(
      'The model keeps answering with nothing.',
    )
    expect(activities.filter((activity) => activity.kind === 'retrying')).toHaveLength(20)
    expect(writer.busy()).toBe(false)
  })

  it('stops a run when asked, and goes on with the conversation after it', async () => {
    plan({ kind: 'hang' }, { kind: 'answer', reply: ISSUE })
    const { sent } = await runningTurn()
    expect(writer.busy()).toBe(true)
    await writer.stop('c1')
    await expect(sent).resolves.toEqual({ kind: 'stopped' })
    expect(writer.busy()).toBe(false)
    await writer.send(turn())
    expect(runs().map(resumedIn)).toEqual([null, 'conv-1'])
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
    await expect(sent).rejects.toThrow('Antigravity CLI ended.')
  })
})
