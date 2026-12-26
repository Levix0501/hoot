import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatActivity, ChatTurnAttachment } from '../../shared/issue-chat'
import { ownProvider, type ModelCatalogs, type Provider } from '../../shared/providers'
import type { CodexCatalogSupport } from '../providers/codex-catalog'
import { CODEX_KEY_VARIABLE } from '../providers/codex-config'
import type { Env } from '../env/env'
import { removeTestFolder } from '../test-support'
import {
  CodexIssueWriter,
  codexCommandTarget,
  codexEventActivity,
  codexPicture,
  codexWriterArguments,
  codexWriterFilesystem,
  codexWriterLaunch,
  type CodexWriterTurn,
} from './codex-writer'
import { ISSUE_WRITER_PROMPT } from './issue-writer-protocol'
import { askingTurn } from './turns'
import type { SessionWriterAgent } from './writer-agent'

/**
 * A stand-in for `codex exec --json`: it notes how it was run in the file
 * FAKE_LOG names, a JSON line a run, with the files its settings name, and
 * does what the step of FAKE_PLAN's list for its run says, the last one for
 * every run past the list's end.
 */
const FAKE_CODEX = String.raw`
const fs = require('node:fs')
const args = process.argv.slice(2)
const setting = (name) => {
  for (let at = 0; at < args.length - 1; at += 1) {
    if (args[at] === '-c' && args[at + 1].startsWith(name + '=')) return args[at + 1].slice(name.length + 1)
  }
  return null
}
const fileOf = (name) => {
  const value = setting(name)
  if (value === null) return null
  const file = JSON.parse(value)
  return { file, content: fs.readFileSync(file, 'utf8'), mode: fs.statSync(file).mode & 0o777 }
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
  const at = args.indexOf('resume')
  const resumed = at === -1 ? null : args[at + 1]
  fs.appendFileSync(
    log,
    JSON.stringify({
      args,
      cwd: process.cwd(),
      message: input,
      home: process.env.CODEX_HOME ?? null,
      key: process.env.${CODEX_KEY_VARIABLE} ?? null,
      instructions: fileOf('model_instructions_file'),
      catalog: fileOf('model_catalog_json'),
      resumed,
    }) + '\n',
  )
  if (step.kind === 'lost' && resumed !== null) {
    process.stderr.write('Error: thread/resume: thread/resume failed: no rollout found for thread id ' + resumed + ' (code -32600)\n')
    process.exitCode = 1
    return
  }
  if (step.kind === 'startup') {
    process.stderr.write(step.stderr)
    process.exitCode = step.code
    return
  }
  write({ type: 'thread.started', thread_id: resumed ?? 'thread-' + (runs + 1) })
  write({ type: 'turn.started' })
  if (step.kind === 'hang') {
    process.on('SIGINT', () => process.exit(1))
    setInterval(() => {}, 1000)
    return
  }
  if (step.kind === 'silent') {
    setInterval(() => {}, 1000)
    return
  }
  if (step.kind === 'failed') {
    write({ type: 'error', message: step.error })
    write({ type: 'turn.failed', error: { message: step.error } })
    process.exitCode = 1
    return
  }
  if (step.kind === 'retry') {
    write({ type: 'error', message: 'Reconnecting... 1/2 (We are busy, try again soon.)' })
  }
  write({ type: 'item.completed', item: { id: 'item_0', type: 'reasoning', text: '**Looking**' } })
  write({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: 'Let me look first.' } })
  const command = "/bin/zsh -c 'cat /project/src/cart.js'"
  write({ type: 'item.started', item: { id: 'item_2', type: 'command_execution', command, status: 'in_progress' } })
  write({ type: 'item.completed', item: { id: 'item_2', type: 'command_execution', command, exit_code: 0, status: 'completed' } })
  write({ type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text: step.reply } })
  write({ type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 5 } })
})
`

/** What the stand-in does in a run. */
type Step =
  | { kind: 'answer'; reply: string }
  /** Answers after Codex tried a request again. */
  | { kind: 'retry'; reply: string }
  /** Answers, unless it is to go on with a conversation, which it says it does not have. */
  | { kind: 'lost'; reply: string }
  /** Starts its turn, then waits to be stopped. */
  | { kind: 'hang' }
  /** Starts its turn, then says nothing, ever. */
  | { kind: 'silent' }
  /** Ends without starting, as Codex does where it cannot. */
  | { kind: 'startup'; stderr: string; code: number }
  /** The model's request fails for good. */
  | { kind: 'failed'; error: string }

/** A file a run's setting names, as the run found it. */
interface FakeFile {
  file: string
  content: string
  mode: number
}

/** How the stand-in was run. */
interface FakeRun {
  args: string[]
  cwd: string
  message: string
  home: string | null
  key: string | null
  instructions: FakeFile | null
  catalog: FakeFile | null
  resumed: string | null
}

const ISSUE =
  '<issue><title>Fix the total</title><project>storefront</project><priority>high</priority><description>Tax is added twice.</description></issue>'

const STOREFRONT = { id: 1, root: '/work/storefront', name: 'storefront', icon: null }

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

const OWN: SessionWriterAgent = { provider: ownProvider('codex'), model: null, effort: 'medium' }

/** Codex's own catalog, as `codex debug models` prints it. */
const SUPPORT: CodexCatalogSupport = {
  own: [{ slug: 'gpt-6.2-sol', display_name: 'gpt-6.2-sol', visibility: 'list', priority: 1 }],
}

const turn = (changes: Partial<CodexWriterTurn> = {}): CodexWriterTurn => ({
  job: 'write',
  conversation: 'c1',
  picked: null,
  agent: ON_DEEPSEEK,
  projects: [STOREFRONT],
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
let homeFolder: string
let catalogSupport: ReturnType<
  typeof vi.fn<(command: string, env: Env) => Promise<CodexCatalogSupport | null>>
>
let writer: CodexIssueWriter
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

/** The values a run's arguments give `name`, in order. */
const values = (run: FakeRun | undefined, name: string) =>
  (run?.args ?? []).flatMap((arg, at, args) => (arg === name ? [args[at + 1]] : []))

const newWriter = (changes: { silenceMs?: number; platform?: NodeJS.Platform } = {}) =>
  new CodexIssueWriter({
    command: async () => ({
      file: process.execPath,
      args: [path.join(folder, 'fake-codex.cjs')],
      env: {
        ...process.env,
        CODEX_HOME: '/users/me/.codex',
        // As in a login shell that holds another key of the same name.
        [CODEX_KEY_VARIABLE]: 'sk-elsewhere',
        FAKE_LOG: path.join(folder, 'runs.jsonl'),
        FAKE_PLAN: path.join(folder, 'plan.json'),
      },
      command: '/usr/local/bin/codex',
    }),
    instructions: (job) => ({ write: instructions, name: 'Name it.', ask: 'Answer it.' })[job],
    catalogSupport,
    userConfig: async () => ({
      model: 'gpt-6.2-sol',
      reasoningEffort: 'low',
      credentialsStore: 'keyring',
    }),
    folder: work,
    settingsFolder,
    homeFolder,
    catalogs: () => catalogs,
    log: () => {},
    ...changes,
  })

/** Sends a turn that runs until it is stopped, resolved once Codex started it, with what the turn comes to. */
async function runningTurn(changes: Partial<CodexWriterTurn> = {}) {
  const { promise: running, resolve: started } = Promise.withResolvers<void>()
  const sent = writer.send(turn(changes), () => started())
  await running
  return { sent }
}

/** A PNG, of its first bytes. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])

beforeEach(() => {
  folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-codex-writer-')))
  work = path.join(folder, 'work')
  settingsFolder = path.join(folder, 'settings')
  homeFolder = path.join(folder, 'codex-home')
  fs.writeFileSync(path.join(folder, 'fake-codex.cjs'), FAKE_CODEX)
  plan({ kind: 'answer', reply: ISSUE })
  catalogSupport = vi.fn<(command: string, env: Env) => Promise<CodexCatalogSupport | null>>(
    async () => SUPPORT,
  )
  instructions = ISSUE_WRITER_PROMPT
  writer = newWriter()
})

afterEach(async () => {
  writer.close()
  await removeTestFolder(folder)
})

describe('codexWriterFilesystem', () => {
  it('lets the shell read its own folders and the system’s, and on macOS keeps it out of the shared temporary folders', () => {
    expect(codexWriterFilesystem('darwin')).toBe(
      '{":minimal"="read", ":workspace_roots"="read", "/private/tmp"="deny", "/private/var/tmp"="deny"}',
    )
    expect(codexWriterFilesystem('win32')).toBe('{":minimal"="read", ":workspace_roots"="read"}')
  })
})

describe('codexWriterArguments', () => {
  const base = {
    job: 'write' as const,
    provider: ['-c', 'model_provider="hoot"'],
    catalog: '/hoot/codex-settings/a.codex-models.json',
    model: 'deepseek-pro',
    effort: 'high',
    instructions: '/hoot/codex-settings/b.md',
    credentialsStore: null,
    folders: ['/attached'],
    thread: null,
    pictures: ['/media/a.png'],
    platform: 'darwin' as const,
  }

  it('runs Codex restricted, with the writer’s instructions and profile, on its provider, model and effort level', () => {
    expect(codexWriterArguments(base)).toEqual([
      'exec',
      '--json',
      '--skip-git-repo-check',
      '-c',
      'model_provider="hoot"',
      '-c',
      'model_catalog_json="/hoot/codex-settings/a.codex-models.json"',
      '--model',
      'deepseek-pro',
      '-c',
      'model_reasoning_effort=high',
      '--ignore-user-config',
      '--ignore-rules',
      '--disable',
      'plugins',
      '--disable',
      'hooks',
      '--disable',
      'multi_agent',
      '--disable',
      'goals',
      '--disable',
      'unbounded_connection_retries',
      '--disable',
      'shell_snapshot',
      '-c',
      'check_for_update_on_startup=false',
      '-c',
      'analytics.enabled=false',
      '-c',
      'project_doc_max_bytes=0',
      '-c',
      'skills.include_instructions=false',
      '-c',
      'skills.bundled.enabled=false',
      '-c',
      'approval_policy="never"',
      '-c',
      'web_search="disabled"',
      '-c',
      'tools.experimental_request_user_input.enabled=false',
      '-c',
      'agents.enabled=false',
      '-c',
      'allow_login_shell=false',
      '-c',
      'shell_environment_policy.inherit="core"',
      '-c',
      'model_instructions_file="/hoot/codex-settings/b.md"',
      '-c',
      'default_permissions="writer"',
      '-c',
      `permissions.writer.filesystem=${codexWriterFilesystem('darwin')}`,
      '--add-dir',
      '/attached',
      '-i',
      '/media/a.png',
    ])
  })

  it('goes on with a conversation after everything else, but the pictures, and keeps the sign-in where the user’s Codex keeps it', () => {
    const resumed = codexWriterArguments({
      ...base,
      catalog: null,
      model: null,
      effort: null,
      credentialsStore: 'keyring',
      thread: 'thread-1',
    })
    expect(resumed.slice(-7)).toEqual([
      'cli_auth_credentials_store="keyring"',
      '--add-dir',
      '/attached',
      'resume',
      'thread-1',
      '-i',
      '/media/a.png',
    ])
    expect(resumed).not.toContain('--model')
    expect(resumed.join(' ')).not.toContain('model_catalog_json')
    expect(resumed.join(' ')).not.toContain('model_reasoning_effort')
  })

  it('leaves out Codex’s tools too for what is named or only asked, and its record for the latter', () => {
    const written = codexWriterArguments(base)
    const added = (job: 'name' | 'ask') =>
      codexWriterArguments({ ...base, job }).filter((arg) => !written.includes(arg))
    expect(added('name')).toEqual(['shell_tool', 'view_image'])
    expect(added('ask')).toEqual(['--ephemeral', 'shell_tool', 'view_image'])
    const named = codexWriterArguments({ ...base, job: 'name' })
    expect(named[named.indexOf('view_image') - 1]).toBe('--disable')
  })
})

describe('codexWriterLaunch', () => {
  it("runs Codex's own sign-in on OpenAI's provider, and shows its models pictures", () => {
    expect(codexWriterLaunch(OWN, catalogs)).toEqual({
      args: ['-c', 'model_provider="openai"'],
      env: {},
      model: null,
      effort: 'medium',
      pictures: true,
    })
  })

  it("runs a provider of the user's with fewer tries, and shows pictures where models.dev says the model takes them", () => {
    const launch = codexWriterLaunch(ON_DEEPSEEK, catalogs)
    expect(launch).toMatchObject({
      env: { [CODEX_KEY_VARIABLE]: 'sk-deepseek' },
      model: 'deepseek-pro',
      effort: 'high',
      pictures: false,
    })
    expect(launch.args[3]).toContain(',request_max_retries=2,stream_max_retries=2}')
    expect(codexWriterLaunch({ ...ON_DEEPSEEK, model: 'deepseek-vision' }, catalogs).pictures).toBe(
      true,
    )
    expect(() =>
      codexWriterLaunch({ ...ON_DEEPSEEK, provider: { ...deepseek, urls: {} } }, catalogs),
    ).toThrow('Codex cannot run DeepSeek.')
  })
})

describe('codexPicture', () => {
  it('takes the pictures Codex shows by their first bytes, and nothing else', () => {
    expect(codexPicture(PNG)).toBe(true)
    expect(codexPicture(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe(true)
    expect(codexPicture(Buffer.from('GIF89a......'))).toBe(true)
    expect(codexPicture(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe(true)
    expect(codexPicture(Buffer.from('\0\0\0\x18ftypheic\0\0\0\0'))).toBe(false)
    expect(codexPicture(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">'))).toBe(false)
    expect(codexPicture(Buffer.alloc(0))).toBe(false)
  })
})

describe('codexCommandTarget', () => {
  it('shows a command without the shell that runs it, with what is attached by its name', () => {
    // Whole paths as the computer writes them: on Windows, with a drive.
    const designs = path.resolve('/users/me/designs')
    const spec = path.join(designs, 'spec.md')
    const attachments: ChatTurnAttachment[] = [
      { name: 'designs', kind: 'folder', path: designs, fresh: true },
      { name: 'spec.md', kind: 'file', path: spec, fresh: true },
    ]
    expect(codexCommandTarget(`/bin/zsh -c 'cat ${spec}'`, attachments)).toBe('cat spec.md')
    expect(
      codexCommandTarget(`/bin/zsh -lc 'rg -n '\\''total'\\'' ${designs}\n  | head'`, attachments),
    ).toBe("rg -n 'total' designs | head")
    expect(codexCommandTarget('ls -la', [])).toBe('ls -la')
  })
})

/** An item of an event of Codex's. */
const item = (type: string, more: Record<string, unknown> = {}) => ({ type, ...more })

describe('codexEventActivity', () => {
  it('tells what the agent does from its events', () => {
    expect(codexEventActivity({ type: 'turn.started' }, [])).toEqual([{ kind: 'thinking' }])
    expect(
      codexEventActivity(
        { type: 'item.started', item: item('command_execution', { command: 'ls' }) },
        [],
      ),
    ).toEqual([{ kind: 'tool', tool: 'run', target: 'ls' }])
    expect(codexEventActivity({ type: 'item.completed', item: item('agent_message') }, [])).toEqual(
      [{ kind: 'writing' }],
    )
    expect(codexEventActivity({ type: 'item.completed', item: item('reasoning') }, [])).toEqual([
      { kind: 'thinking' },
    ])
    expect(
      codexEventActivity(
        { type: 'error', message: 'Reconnecting... 2/5 (stream disconnected before completion)' },
        [],
      ),
    ).toEqual([{ kind: 'retrying', message: 'stream disconnected before completion' }])
    // A failure, which the turn's end tells.
    expect(codexEventActivity({ type: 'error', message: 'Quota exceeded.' }, [])).toEqual([])
    expect(codexEventActivity({ type: 'thread.started', thread_id: 'x' }, [])).toEqual([])
  })
})

describe('CodexIssueWriter', () => {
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
      { kind: 'writing' },
      { kind: 'tool', tool: 'run', target: 'cat /project/src/cart.js' },
      { kind: 'thinking' },
      { kind: 'writing' },
    ])
    const [run] = runs()
    expect(run?.message).toBe(
      '<projects>\n- storefront\n</projects>\n\n<request>\nThe total is wrong\n</request>',
    )
    expect(run?.args.slice(0, 3)).toEqual(['exec', '--json', '--skip-git-repo-check'])
    expect(values(run, '--model')).toEqual(['deepseek-pro'])
    expect(run?.resumed).toBeNull()
  })

  it("runs a provider of the user's in a Codex folder of its own, with its key, catalog and instructions in files for the run alone", async () => {
    // What a Hoot that did not quit left behind.
    fs.mkdirSync(homeFolder)
    fs.writeFileSync(path.join(homeFolder, 'old.jsonl'), '{}')
    await writer.send(turn())
    const [run] = runs()
    expect(fs.realpathSync.native(run?.cwd ?? '')).toBe(work)
    expect(run).toMatchObject({ home: homeFolder, key: 'sk-deepseek' })
    expect(fs.readdirSync(homeFolder)).toEqual([])
    expect(catalogSupport).toHaveBeenCalledWith(
      '/usr/local/bin/codex',
      expect.objectContaining({ CODEX_HOME: '/users/me/.codex' }),
    )
    expect(run?.instructions?.content).toBe(ISSUE_WRITER_PROMPT)
    const catalog = JSON.parse(run?.catalog?.content ?? '{}') as { models: { slug: string }[] }
    expect(catalog.models.map((model) => model.slug)).toEqual(['deepseek-pro', 'deepseek-vision'])
    for (const file of [run?.instructions, run?.catalog]) {
      expect(path.dirname(file?.file ?? '')).toBe(settingsFolder)
      expect(file?.mode).toBe(process.platform === 'win32' ? 0o666 : 0o600)
    }
    // Gone once the run ended.
    expect(fs.readdirSync(settingsFolder)).toEqual([])
    expect(run?.args.join(' ')).not.toContain('cli_auth_credentials_store')
  })

  it("runs Codex's own sign-in in the user's Codex folder, where it keeps its sign-in, without a catalog", async () => {
    await writer.send(turn({ agent: OWN }))
    const [run] = runs()
    expect(run).toMatchObject({ home: '/users/me/.codex', key: null, catalog: null })
    expect(catalogSupport).not.toHaveBeenCalled()
    expect(run?.args).toContain('cli_auth_credentials_store="keyring"')
    expect(run?.args).toContain('model_provider="openai"')
    // The model the user's configuration names, as the agent names none, at the agent's effort level.
    expect(values(run, '--model')).toEqual(['gpt-6.2-sol'])
    expect(run?.args).toContain('model_reasoning_effort=medium')
    // The agent's model, at the effort level of the user's configuration, as the agent names none.
    await writer.send(
      turn({ conversation: 'c2', agent: { ...OWN, model: 'gpt-6.3', effort: null } }),
    )
    expect(values(runs()[1], '--model')).toEqual(['gpt-6.3'])
    expect(runs()[1]?.args).toContain('model_reasoning_effort=low')
  })

  it('runs without a catalog where the installed Codex takes none', async () => {
    catalogSupport.mockResolvedValue(null)
    await writer.send(turn())
    expect(runs()[0]?.catalog).toBeNull()
  })

  it('lets the shell read in the folders of what is attached', async () => {
    const attached = path.join(folder, 'attached')
    fs.mkdirSync(path.join(attached, 'src'), { recursive: true })
    fs.writeFileSync(path.join(attached, 'notes.txt'), 'notes')
    const attachments: ChatTurnAttachment[] = [
      { name: 'notes.txt', kind: 'file', path: path.join(attached, 'notes.txt'), fresh: true },
      { name: 'src', kind: 'folder', path: path.join(attached, 'src'), fresh: false },
    ]
    await writer.send(turn({ attachments }))
    expect(values(runs()[0], '--add-dir')).toEqual([attached, path.join(attached, 'src')])
  })

  it('shows the model the pictures of the message Codex shows, where the model takes them', async () => {
    const media = path.join(folder, 'media')
    fs.mkdirSync(media)
    const picture = (name: string, bytes: Buffer, fresh = true): ChatTurnAttachment => {
      fs.writeFileSync(path.join(media, name), bytes)
      return { name, kind: 'image', path: path.join(media, name), fresh }
    }
    const attachments = [
      picture('shot.png', PNG),
      picture('photo.heic', Buffer.from('\0\0\0\x18ftypheic\0\0\0\0')),
      picture('earlier.png', PNG, false),
    ]
    const vision = { ...ON_DEEPSEEK, model: 'deepseek-vision' }
    await writer.send(turn({ agent: vision, attachments }))
    await writer.send(turn({ agent: vision, text: 'This one too', attachments }))
    await writer.send(turn({ conversation: 'c2', attachments }))
    const [first, second, text] = runs()
    expect(values(first, '-i')).toEqual([path.join(media, 'shot.png')])
    expect(first?.message).toContain(
      `- shot.png (picture, shown with this message): ${path.join(media, 'shot.png')}`,
    )
    expect(first?.message).toContain('- photo.heic (picture, not shown)')
    expect(first?.message).toContain('- earlier.png (picture, not shown)')
    // After the conversation it goes on with.
    expect(second?.args.slice(-4)).toEqual([
      'resume',
      'thread-1',
      '-i',
      path.join(media, 'shot.png'),
    ])
    expect(text?.args).not.toContain('-i')
  })

  it('goes on in the same conversation of Codex, and starts another for another agent', async () => {
    await writer.send(turn())
    await writer.send(turn({ text: 'And the tax' }))
    await writer.send(turn({ agent: OWN }))
    await writer.send(turn({ conversation: 'c2' }))
    expect(runs().map((run) => run.resumed)).toEqual([null, 'thread-1', null, null])
  })

  it('tells the agent what the user has it told now, turn by turn', async () => {
    await writer.send(turn())
    instructions = 'Write it my way.'
    await writer.send(turn({ text: 'And the tax' }))
    expect(runs().map((run) => run.instructions?.content)).toEqual([
      ISSUE_WRITER_PROMPT,
      'Write it my way.',
    ])
  })

  it('names an issue the user wrote, told so instead, with its pictures shown and no folder to look in', async () => {
    plan({ kind: 'answer', reply: NAMES })
    const shot = path.join(folder, 'shot.png')
    fs.writeFileSync(shot, PNG)
    const attachments: ChatTurnAttachment[] = [
      { name: 'shot.png', kind: 'image', path: shot, fresh: true },
    ]
    const agent = { ...ON_DEEPSEEK, model: 'deepseek-vision' }
    await expect(writer.send(turn({ ...NAMING, agent, attachments }))).resolves.toEqual(NAMED)
    const [run] = runs()
    expect(run?.instructions?.content).toBe('Name it.')
    expect(values(run, '--add-dir')).toEqual([])
    expect(values(run, '-i')).toEqual([shot])
    expect(run?.message).toBe(
      `<project>storefront</project>\n\n<attachments>\n- shot.png (picture, shown with this message): ${shot}\n</attachments>\n\n<description>\nThe coupon field is too narrow.\n</description>\n\nName this task.`,
    )
  })

  it('answers what it is asked without any tool, and keeps nothing', async () => {
    plan({ kind: 'answer', reply: 'Bonjour.' })
    await expect(writer.send(turn(askingTurn('q1', 'Say hello in French.')))).resolves.toEqual({
      kind: 'reply',
      text: 'Bonjour.',
    })
    const [run] = runs()
    expect(run?.message).toBe('Say hello in French.')
    expect(run?.instructions?.content).toBe('Answer it.')
    expect(run?.args).toContain('--ephemeral')
    expect(values(run, '--disable')).toEqual(expect.arrayContaining(['shell_tool', 'view_image']))
  })

  it('starts afresh where Codex no longer has the conversation', async () => {
    plan(
      { kind: 'answer', reply: ISSUE },
      { kind: 'lost', reply: ISSUE },
      { kind: 'answer', reply: ISSUE },
    )
    await writer.send(turn())
    const outcome = await writer.send(turn({ text: 'And the tax' }))
    expect(outcome.kind).toBe('issue')
    expect(runs().map((run) => run.resumed)).toEqual([null, 'thread-1', null])
    // Then goes on with the conversation it started.
    await writer.send(turn({ text: 'Once more' }))
    expect(runs().map((run) => run.resumed)).toEqual([null, 'thread-1', null, 'thread-3'])
  })

  it('tells of a request it tries again', async () => {
    plan({ kind: 'retry', reply: ISSUE })
    const activities: ChatActivity[] = []
    await writer.send(turn(), (activity) => activities.push(activity))
    expect(activities).toContainEqual({ kind: 'retrying', message: 'We are busy, try again soon.' })
  })

  it('says why a turn failed, in Codex’s words, and starts afresh after it', async () => {
    plan(
      { kind: 'answer', reply: ISSUE },
      { kind: 'failed', error: 'unexpected status 401 Unauthorized: Incorrect API key provided' },
      {
        kind: 'startup',
        stderr:
          'Reading prompt from stdin...\nError: Not logged in. Run `codex login` or set CODEX_API_KEY.\n',
        code: 1,
      },
      { kind: 'startup', stderr: 'Reading prompt from stdin...\n', code: 3 },
      { kind: 'answer', reply: ISSUE },
    )
    await writer.send(turn())
    await expect(writer.send(turn({ text: 'Again' }))).rejects.toThrow(
      'unexpected status 401 Unauthorized: Incorrect API key provided',
    )
    await expect(writer.send(turn({ agent: OWN }))).rejects.toThrow(
      'Not logged in. Run `codex login` or set CODEX_API_KEY.',
    )
    await expect(writer.send(turn())).rejects.toThrow('Codex ended without an answer (3).')
    await writer.send(turn())
    expect(runs().map((run) => run.resumed)).toEqual([null, 'thread-1', null, null, null])
  })

  it('stops a turn, and the next one goes on in the same conversation', async () => {
    plan({ kind: 'hang' }, { kind: 'answer', reply: ISSUE })
    const { sent } = await runningTurn()
    await writer.stop('c1')
    expect(await sent).toEqual({ kind: 'stopped' })
    expect(writer.busy()).toBe(false)
    expect((await writer.send(turn({ text: 'Go on' }))).kind).toBe('issue')
    expect(runs().map((run) => run.resumed)).toEqual([null, 'thread-1'])
  })

  it('gives up on a run that stays silent', async () => {
    writer = newWriter({ silenceMs: 300 })
    plan({ kind: 'silent' })
    await expect(writer.send(turn())).rejects.toThrow('The model stopped answering.')
  })

  it('ends what it does as Hoot closes it', async () => {
    plan({ kind: 'hang' })
    const { sent } = await runningTurn()
    writer.close()
    await expect(sent).rejects.toThrow('Codex ended.')
  })
})
