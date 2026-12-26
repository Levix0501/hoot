import http from 'node:http'
import type { AddressInfo } from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatActivity } from '../../shared/issue-chat'
import { removeTestFolder } from '../test-support'
import {
  IssueWriter,
  issueWriterConfig,
  issueWriterEnv,
  parseEventBlock,
  prepareIssueWriterHome,
  toolTarget,
  type WriterTurn,
} from './issue-writer'
import { askingTurn } from './turns'

const PASSWORD = 'secret'

/** What the stand-in does with a prompt: the events it sends, given the conversation's id. */
type Script = (session: string, body: Record<string, unknown>) => Record<string, unknown>[]

/**
 * A stand-in for OpenCode's server: its API as the chat's agent uses it,
 * asking for its password, with an event stream that sends what `script`
 * says for each prompt.
 */
class FakeOpenCode {
  readonly requests: { method: string; route: string; body: Record<string, unknown> }[] = []
  private readonly streams = new Set<http.ServerResponse>()
  private sessions = 0
  models: unknown[] = [
    { id: 'big-pickle', providerID: 'opencode', capabilities: { input: ['text'] } },
    { id: 'seer', providerID: 'opencode', capabilities: { input: ['text', 'image'] } },
  ]
  /** What the last message of the agent's says, read from the API. */
  lastMessage = ''
  script: Script = () => []
  private readonly server = http.createServer((request, response) => this.answer(request, response))
  url = ''

  async start(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve))
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
  }

  async stop(): Promise<void> {
    for (const stream of this.streams) stream.destroy()
    this.server.closeAllConnections()
    await new Promise((resolve) => this.server.close(resolve))
  }

  /** Sends an event to every open stream. */
  emit(type: string, data: Record<string, unknown>): void {
    for (const stream of this.streams) stream.write(`data: ${JSON.stringify({ type, data })}\n\n`)
  }

  private answer(request: http.IncomingMessage, response: http.ServerResponse): void {
    const expected = `Basic ${Buffer.from(`opencode:${PASSWORD}`).toString('base64')}`
    if (request.headers.authorization !== expected) {
      response.statusCode = 401
      response.end()
      return
    }
    let text = ''
    request.on('data', (chunk) => (text += String(chunk)))
    request.on('end', () => {
      const body = (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>
      const route = request.url ?? ''
      this.requests.push({ method: request.method ?? '', route, body })
      const json = (value: unknown) => {
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify(value))
      }
      if (route === '/api/event') {
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.write(': open\n\n')
        this.streams.add(response)
        response.on('close', () => this.streams.delete(response))
        return
      }
      if (route === '/api/model') return json({ data: this.models })
      if (route === '/api/session' && request.method === 'POST') {
        this.sessions += 1
        return json({ data: { id: `ses_${this.sessions}` } })
      }
      if (
        /^\/api\/session\/[^/]+$/.test(route) &&
        (request.method === 'PATCH' || request.method === 'DELETE')
      ) {
        response.statusCode = 204
        response.end()
        return
      }
      const prompt = /^\/api\/session\/([^/]+)\/prompt$/.exec(route)
      if (prompt !== null) {
        const session = prompt[1]!
        json({ data: {} })
        // After the answer, as OpenCode runs a prompt once it is queued.
        setTimeout(() => {
          for (const event of this.script(session, body)) {
            const { type, ...data } = event
            this.emit(String(type), { sessionID: session, ...data })
          }
        }, 10)
        return
      }
      const interrupt = /^\/api\/session\/([^/]+)\/interrupt$/.exec(route)
      if (interrupt !== null) {
        json({ data: true })
        this.emit('session.execution.interrupted', { sessionID: interrupt[1] })
        return
      }
      if (/^\/api\/session\/[^/]+\/message/.test(route)) {
        return json({ data: [{ content: [{ type: 'text', text: this.lastMessage }] }] })
      }
      response.statusCode = 404
      json({ message: `No route ${route}` })
    })
  }
}

const ISSUE =
  '<issue><title>Fix the total</title><project>storefront</project><priority>high</priority><branch>fix/cart-total</branch><description>Tax is added twice.</description></issue>'

const STOREFRONT = { id: 1, root: '/work/storefront', name: 'storefront', icon: null }
const DOCS = { id: 2, root: '/work/docs', name: 'docs', icon: null }

/** A run that reads a file, then writes `reply`, and succeeds. */
const answers =
  (reply: string): Script =>
  () => [
    { type: 'session.step.started' },
    { type: 'session.tool.input.started', id: 't1', name: 'read' },
    { type: 'session.tool.called', id: 't1', input: { filePath: '/project/src/cart.js' } },
    { type: 'session.text.started', assistantMessageID: 'm1', ordinal: 0 },
    ...[reply.slice(0, 4), reply.slice(4)].map((delta) => ({
      type: 'session.text.delta',
      assistantMessageID: 'm1',
      ordinal: 0,
      delta,
    })),
    { type: 'session.text.ended', assistantMessageID: 'm1', ordinal: 0, text: reply },
    { type: 'session.execution.succeeded' },
  ]

let folder: string
/** The folder of the agent's own. */
let work: string
let fake: FakeOpenCode
let writer: IssueWriter

beforeEach(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-issue-writer-'))
  work = path.join(folder, 'work')
  fake = new FakeOpenCode()
  await fake.start()
  writer = new IssueWriter({
    server: async () => ({ url: fake.url, password: PASSWORD }),
    folder: work,
    log: () => {},
  })
})

afterEach(async () => {
  writer.close()
  await fake.stop()
  await removeTestFolder(folder)
})

/** The rule of a conversation's that lets the agent read in `dir`. */
const reading = (dir: string) => ({
  action: 'external_directory',
  resource: path.join(dir, '*'),
  effect: 'allow',
})

const BIG_PICKLE = { providerID: 'opencode', id: 'big-pickle', variant: null }
const SEER = { providerID: 'opencode', id: 'seer', variant: null }

const turn = (changes: Partial<WriterTurn> = {}): WriterTurn => ({
  job: 'write',
  conversation: 'c1',
  picked: null,
  model: BIG_PICKLE,
  projects: [STOREFRONT, DOCS],
  text: 'The total is wrong',
  draft: null,
  attachments: [],
  ...changes,
})

/** An issue the user wrote, as the agent is asked to name it. */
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

/** The text of each prompt sent. */
const promptTexts = (): string[] =>
  fake.requests
    .filter((request) => request.route.endsWith('/prompt'))
    .map((request) => String(request.body.text))

describe('IssueWriter', () => {
  it('turns what was said into an issue about the project it names, telling what the agent does meanwhile', async () => {
    fake.script = answers(ISSUE)
    const activities: ChatActivity[] = []
    const outcome = await writer.send(turn(), (activity) => activities.push(activity))
    expect(outcome).toEqual({
      kind: 'issue',
      issue: {
        title: 'Fix the total',
        projectId: 1,
        priority: 2,
        branch: 'fix/cart-total',
        description: 'Tax is added twice.',
      },
    })
    expect(activities).toEqual([
      { kind: 'thinking' },
      { kind: 'tool', tool: 'read', target: 'cart.js' },
      { kind: 'writing' },
    ])
    // In a folder of its own, which holds nothing, rather than in a project's.
    const created = fake.requests.find((request) => request.route === '/api/session')
    expect(created?.body).toEqual({
      agent: 'issue-writer',
      model: { providerID: 'opencode', id: 'big-pickle' },
      location: { directory: work },
      title: 'Issue',
    })
    expect(fs.readdirSync(work)).toEqual([])
    const prompt = fake.requests.find((request) => request.route.endsWith('/prompt'))
    expect(prompt?.body).toEqual({
      text: '<projects>\n- storefront\n- docs\n</projects>\n\n<request>\nThe total is wrong\n</request>',
    })
  })

  it('tells the agent of the project picked, and puts an issue that names none there', async () => {
    fake.script = answers(
      '<issue><title>Fix the total</title><priority>high</priority><description>Why</description></issue>',
    )
    const outcome = await writer.send(turn({ picked: 2 }))
    expect(outcome).toMatchObject({ kind: 'issue', issue: { projectId: 2 } })
    expect(promptTexts()[0]).toContain('</projects>\n\n<picked-project>docs</picked-project>\n\n')
  })

  it("gives an issue that names no project of the user's none", async () => {
    fake.script = answers(
      '<issue><title>Fix the editor</title><project>notra</project><description>Why</description></issue>',
    )
    const outcome = await writer.send(turn({ picked: 1 }))
    expect(outcome).toMatchObject({ kind: 'issue', issue: { projectId: null } })
  })

  it('goes on in the same conversation of OpenCode, with the draft as the user has it', async () => {
    fake.script = answers(ISSUE)
    await writer.send(turn())
    fake.script = answers('Which tax do you mean?')
    const draft = {
      title: 'Fix it',
      projectId: 2,
      priority: 0 as const,
      branch: 'fix/vat',
      description: 'Edited',
    }
    expect(await writer.send(turn({ text: 'Only VAT', draft }))).toEqual({
      kind: 'reply',
      text: 'Which tax do you mean?',
    })
    const sent = fake.requests.filter((request) => request.route.endsWith('/prompt'))
    expect(sent.map((request) => request.route)).toEqual([
      '/api/session/ses_1/prompt',
      '/api/session/ses_1/prompt',
    ])
    expect(promptTexts()[1]).toContain(
      '<draft>\n<project>docs</project>\n<description>\nEdited\n</description>\n<title>Fix it</title>\n<priority>none</priority>\n<branch>fix/vat</branch>\n</draft>',
    )
  })

  it('keeps a draft in its project where the agent names none of them', async () => {
    const draft = {
      title: 'Fix it',
      projectId: 2,
      priority: 0 as const,
      branch: null,
      description: 'Edited',
    }
    fake.script = answers(
      '<issue><title>Fix it now</title><project>nowhere</project><description>Edited</description></issue>',
    )
    expect(await writer.send(turn({ draft }))).toMatchObject({ issue: { projectId: 2 } })
    fake.script = answers(ISSUE)
    expect(await writer.send(turn({ draft }))).toMatchObject({ issue: { projectId: 1 } })
  })

  it('starts a new conversation of OpenCode for another model or effort level', async () => {
    fake.script = answers(ISSUE)
    await writer.send(turn())
    await writer.send(turn({ model: SEER }))
    await writer.send(turn({ model: { ...SEER, variant: 'high' } }))
    writer.forget('c1')
    await writer.send(turn({ model: { ...SEER, variant: 'high' } }))
    const created = fake.requests.filter((request) => request.route === '/api/session')
    expect(created).toHaveLength(4)
    expect(created[2]?.body.model).toEqual({ providerID: 'opencode', id: 'seer', variant: 'high' })
  })

  it('shows the model the pictures of this message, where OpenCode lists it as taking pictures', async () => {
    fake.script = answers(ISSUE)
    const picture = path.join(folder, 'a.png')
    const attachments = [{ name: 'shot.png', kind: 'image' as const, path: picture, fresh: true }]
    await writer.send(turn({ model: SEER, attachments }))
    await writer.send(turn({ conversation: 'c2', attachments }))
    await writer.send(turn({ conversation: 'c3', model: { ...SEER, id: 'unlisted' }, attachments }))
    const prompts = fake.requests.filter((request) => request.route.endsWith('/prompt'))
    expect(prompts.map((request) => request.body.files)).toEqual([
      [{ uri: pathToFileURL(picture).href, name: 'shot.png' }],
      undefined,
      undefined,
    ])
    // The others are told of, as not shown.
    expect(String(prompts[1]?.body.text)).toContain('- shot.png (picture, not shown)')
  })

  it('lets the agent read in the folders of what is attached, by their real paths too', async () => {
    fake.script = answers(ISSUE)
    const real = fs.realpathSync.native(folder)
    const media = path.join(real, 'media')
    const designs = path.join(real, 'designs')
    const linked = path.join(real, 'linked')
    fs.mkdirSync(media)
    fs.mkdirSync(designs)
    fs.symlinkSync(designs, linked, 'junction')
    const copy = { name: 'log.txt', kind: 'file' as const, path: path.join(media, 'a.txt') }
    const shared = { name: 'designs', kind: 'folder' as const, path: linked }
    await writer.send(turn({ attachments: [{ ...copy, fresh: true }] }))
    await writer.send(
      turn({
        attachments: [
          { ...copy, fresh: false },
          { ...shared, fresh: true },
        ],
      }),
    )
    await writer.send(turn({ attachments: [{ ...copy, fresh: false }] }))
    const created = fake.requests.filter((request) => request.route === '/api/session')
    expect(created.map((request) => request.body.permissions)).toEqual([[reading(media)]])
    const updates = fake.requests.filter((request) => request.method === 'PATCH')
    expect(updates).toEqual([
      {
        method: 'PATCH',
        route: '/api/session/ses_1',
        body: { permissions: [reading(media), reading(linked), reading(designs)] },
      },
    ])
  })

  it('names an issue the user wrote with an agent of its own, shown its pictures, with no folder to look in', async () => {
    fake.script = answers(
      '<issue><title>Widen the coupon field</title><priority>medium</priority><branch>fix/coupon-field</branch></issue>',
    )
    const picture = path.join(folder, 'a.png')
    const attachments = [{ name: 'a.png', kind: 'image' as const, path: picture, fresh: true }]
    await expect(writer.send(turn({ ...NAMING, model: SEER, attachments }))).resolves.toEqual({
      kind: 'issue',
      issue: {
        title: 'Widen the coupon field',
        projectId: 1,
        priority: 3,
        branch: 'fix/coupon-field',
        description: '',
      },
    })
    const created = fake.requests.find((request) => request.route === '/api/session')
    expect(created?.body).toMatchObject({ agent: 'issue-namer' })
    expect(created?.body).not.toHaveProperty('permissions')
    const prompt = fake.requests.find((request) => request.route.endsWith('/prompt'))
    expect(prompt?.body).toEqual({
      text: `<project>storefront</project>\n\n<attachments>\n- a.png (picture, shown with this message): ${picture}\n</attachments>\n\n<description>\nThe coupon field is too narrow.\n</description>\n\nName this task.`,
      files: [{ uri: pathToFileURL(picture).href, name: 'a.png' }],
    })
  })

  it('answers what it is asked with an agent of its own, telling what it has written as it writes, and deletes the conversation after it', async () => {
    fake.script = answers('Bonjour.')
    const written: string[] = []
    await expect(
      writer.send(turn(askingTurn('q1', 'Say hello in French.')), undefined, (text) =>
        written.push(text),
      ),
    ).resolves.toEqual({ kind: 'reply', text: 'Bonjour.' })
    expect(written).toEqual(['Bonj', 'Bonjour.'])
    const created = fake.requests.find((request) => request.route === '/api/session')
    expect(created?.body).toMatchObject({ agent: 'asked', title: 'Question' })
    expect(promptTexts()).toEqual(['Say hello in French.'])
    const deleted = () =>
      fake.requests.filter(({ method }) => method === 'DELETE').map(({ route }) => route)
    await expect.poll(deleted).toEqual(['/api/session/ses_1'])

    // One that writes an issue goes on in its own.
    fake.script = answers(ISSUE)
    await writer.send(turn())
    expect(deleted()).toHaveLength(1)
  })

  it('reads the reply from OpenCode when the events carried no text', async () => {
    fake.script = () => [{ type: 'session.execution.succeeded' }]
    fake.lastMessage = ISSUE
    expect((await writer.send(turn())).kind).toBe('issue')
  })

  it('stops a run when asked', async () => {
    fake.script = () => [{ type: 'session.step.started' }]
    const sent = writer.send(turn())
    await expect
      .poll(() => fake.requests.some((request) => request.route.endsWith('/prompt')))
      .toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 50))
    await writer.stop('c1')
    expect(await sent).toEqual({ kind: 'stopped' })
  })

  it('says why a run failed, and starts afresh after it', async () => {
    fake.script = () => [
      { type: 'session.execution.failed', error: { message: 'Model unavailable' } },
    ]
    await expect(writer.send(turn())).rejects.toThrow('Model unavailable')
    fake.script = answers(ISSUE)
    await writer.send(turn())
    expect(fake.requests.filter((request) => request.route === '/api/session')).toHaveLength(2)
  })

  it('gives up on a model that cannot be reached after a few tries', async () => {
    fake.script = () =>
      [1, 2, 3, 4].map((attempt) => ({
        type: 'session.retry.scheduled',
        attempt,
        error: { type: 'provider.transport', message: 'ECONNREFUSED' },
      }))
    await expect(writer.send(turn())).rejects.toThrow('ECONNREFUSED')
  })

  it('gives up on a run that stays silent', async () => {
    writer.close()
    writer = new IssueWriter({
      server: async () => ({ url: fake.url, password: PASSWORD }),
      folder: work,
      log: () => {},
      silenceMs: 100,
    })
    fake.script = () => []
    await expect(writer.send(turn())).rejects.toThrow('The model stopped answering.')
  })

  it('refuses a turn while one of the same conversation runs', async () => {
    fake.script = () => [{ type: 'session.step.started' }]
    const sent = writer.send(turn())
    await expect(writer.send(turn())).rejects.toThrow('The agent is still at work.')
    await writer.stop('c1')
    await sent
  })

  it('fails a run whose server ends, and starts another server for the next turn', async () => {
    let starts = 0
    writer.close()
    writer = new IssueWriter({
      server: async () => {
        starts += 1
        return { url: fake.url, password: PASSWORD }
      },
      folder: work,
      log: () => {},
    })
    fake.script = () => [{ type: 'session.step.started' }]
    const sent = writer.send(turn())
    await expect
      .poll(() => fake.requests.some((request) => request.route.endsWith('/prompt')))
      .toBe(true)
    await fake.stop()
    await expect(sent).rejects.toThrow('OpenCode ended.')
    fake = new FakeOpenCode()
    await fake.start()
    fake.script = answers(ISSUE)
    expect((await writer.send(turn())).kind).toBe('issue')
    expect(starts).toBe(2)
  })
})

describe('issueWriterConfig', () => {
  it('tells the agent of each job what it is given for it, lets none do more than look, and the one that is asked look at nothing', () => {
    const config = issueWriterConfig(
      (job) => ({ write: 'Write it my way.', name: 'Name it.', ask: 'Answer it.' })[job],
    )
    expect(config.default_agent).toBe('issue-writer')
    const agents = config.agents as Record<string, { system: string; permissions: unknown }>
    expect(Object.entries(agents).map(([name, { system }]) => [name, system])).toEqual([
      ['issue-writer', 'Write it my way.'],
      ['issue-namer', 'Name it.'],
      ['asked', 'Answer it.'],
    ])
    expect(agents['issue-namer']?.permissions).toEqual(agents['issue-writer']?.permissions)
    // Its tools are offered still, for a name nothing has: a free model of OpenCode's refuses a request without any.
    expect(agents.asked?.permissions).toEqual([
      { action: '*', resource: '*', effect: 'deny' },
      { action: 'read', resource: 'nothing', effect: 'allow' },
      { action: 'grep', resource: 'nothing', effect: 'allow' },
      { action: 'glob', resource: 'nothing', effect: 'allow' },
    ])
  })
})

describe('issueWriterEnv', () => {
  it('gives OpenCode a home of its own, without the variables that set it up otherwise', () => {
    expect(
      issueWriterEnv(
        { PATH: '/usr/bin', HOME: '/Users/me', OPENCODE_CONFIG: '/x', opencode_api_key: 'k' },
        '/data/home',
        'darwin',
      ),
    ).toEqual({
      PATH: '/usr/bin',
      HOME: '/data/home',
      XDG_CONFIG_HOME: '/data/home/.config',
      XDG_DATA_HOME: '/data/home/.local/share',
      XDG_CACHE_HOME: '/data/home/.cache',
      XDG_STATE_HOME: '/data/home/.local/state',
      OPENCODE_DISABLE_AUTOUPDATE: '1',
    })
  })

  it('leaves the home alone on Windows, whose programs find it by USERPROFILE', () => {
    const env = issueWriterEnv(
      { Path: 'C:\\bin', USERPROFILE: 'C:\\Users\\me', xdg_config_home: 'C:\\x' },
      'C:\\data\\home',
      'win32',
    )
    expect(env).toEqual({
      Path: 'C:\\bin',
      USERPROFILE: 'C:\\Users\\me',
      XDG_CONFIG_HOME: 'C:\\data\\home\\.config',
      XDG_DATA_HOME: 'C:\\data\\home\\.local\\share',
      XDG_CACHE_HOME: 'C:\\data\\home\\.cache',
      XDG_STATE_HOME: 'C:\\data\\home\\.local\\state',
      OPENCODE_DISABLE_AUTOUPDATE: '1',
    })
  })
})

describe('prepareIssueWriterHome', () => {
  it("turns OpenCode's background service off in the home", async () => {
    await prepareIssueWriterHome(path.join(folder, 'home'))
    expect(
      fs.readFileSync(path.join(folder, 'home', '.config', 'opencode', 'service.json'), 'utf8'),
    ).toBe('{"disabled": true}\n')
  })
})

describe('parseEventBlock', () => {
  it('reads the JSON of the data lines', () => {
    expect(parseEventBlock('event: message\ndata: {"type":"a","data":{"x":1}}')).toEqual({
      type: 'a',
      data: { x: 1 },
    })
    expect(parseEventBlock(': comment')).toBeNull()
    expect(parseEventBlock('data: not json')).toBeNull()
    expect(parseEventBlock('data: {"data":{}}')).toBeNull()
  })
})

describe('toolTarget', () => {
  const attached = [
    { name: 'log.txt', kind: 'file' as const, path: '/media/0a1b.txt', fresh: true },
    { name: 'designs', kind: 'folder' as const, path: '/Users/me/designs', fresh: false },
  ]

  it("names a read's file by what was attached, and a search's pattern", () => {
    expect(toolTarget('read', { filePath: '/media/0a1b.txt' }, attached)).toBe('log.txt')
    // As Claude Code names it.
    expect(toolTarget('read', { file_path: '/media/0a1b.txt' }, attached)).toBe('log.txt')
    expect(toolTarget('read', { filePath: '/Users/me/designs/a/b.md' }, attached)).toBe(
      path.join('designs', 'a', 'b.md'),
    )
    expect(toolTarget('grep', { path: '/Users/me/designs' }, attached)).toBe('designs')
    expect(toolTarget('glob', { pattern: '**/*.ts', path: '/p' }, attached)).toBe('**/*.ts')
    expect(toolTarget('read', null, attached)).toBe('')
  })

  it('names what is not attached by the last part of its path alone', () => {
    expect(toolTarget('read', { filePath: '/Users/me/designs-old/a.md' }, attached)).toBe('a.md')
    expect(toolTarget('read', { filePath: '/elsewhere/a.ts' }, [])).toBe('a.ts')
    expect(toolTarget('read', { filePath: 'src/a.ts' }, [])).toBe('src/a.ts')
  })
})
