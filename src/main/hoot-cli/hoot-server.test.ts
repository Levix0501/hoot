import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SESSION_HEADER } from '../../shared/hoot-cli'
import type { Issue } from '../../shared/issues'
import { HootServer } from './hoot-server'
import { leaveSocket, socketIn, startTestHoot, TEST_PAGE, type TestHoot } from './test-support'

let hoot: TestHoot

beforeEach(async () => {
  hoot = await startTestHoot()
})

afterEach(async () => {
  await hoot.stop()
})

/** Sends a request to the test Hoot, and returns its status and JSON answer. */
function request(
  method: string,
  url: string,
  options: { session?: string | null; body?: string } = {},
): Promise<{ status: number; answer: Record<string, unknown> }> {
  const session = options.session === undefined ? 'gamma-session' : options.session
  return new Promise((resolve, reject) => {
    const sent = http.request(
      {
        socketPath: hoot.socket,
        method,
        path: url,
        agent: false,
        headers: session === null ? {} : { [SESSION_HEADER]: session },
      },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () =>
          resolve({
            status: response.statusCode!,
            answer: JSON.parse(Buffer.concat(chunks).toString('utf8')),
          }),
        )
      },
    )
    sent.on('error', reject)
    sent.end(options.body)
  })
}

const issue = { title: 'New', description: '', status: 'todo', priority: 0 } as const

/** The project of a session, as the server answers with it. */
const gamma = () => ({ id: hoot.gamma.id, name: 'gamma' })
const hotel = () => ({ id: hoot.hotel.id, name: 'hotel' })

/** What hoot reports of an event of a hook, by any name. */
const report = (event: string, subagent = false, turn: string | null = 't1') => ({
  event,
  startedAt: 1_000.5,
  subagent,
  turn,
})

describe('HootServer', () => {
  it("answers with the session's project and its issues", async () => {
    const alpha = hoot.issues.create({ projectId: hoot.gamma.id, ...issue, title: 'Alpha' })!
    const other = hoot.issues.create({ projectId: hoot.hotel.id, ...issue, title: 'Other' })!
    const loose = hoot.issues.create({ projectId: null, ...issue, title: 'Loose' })!
    expect(await request('GET', '/issues')).toEqual({
      status: 200,
      answer: { ok: true, project: gamma(), issues: [alpha] },
    })
    expect(await request('GET', '/issues/1')).toEqual({
      status: 200,
      answer: { ok: true, project: gamma(), issue: alpha },
    })
    // Not the issues of another project or of none, nor numbers no issue has.
    for (const number of [other.id, loose.id, 99]) {
      expect((await request('GET', `/issues/${number}`)).answer).toEqual({
        ok: true,
        project: gamma(),
        issue: null,
      })
    }
    expect((await request('GET', `/issues/${'9'.repeat(40)}`)).answer.issue).toBeNull()
    expect((await request('GET', '/issues/1', { session: 'hotel-session' })).answer).toEqual({
      ok: true,
      project: hotel(),
      issue: null,
    })
    expect(
      (await request('GET', `/issues/${other.id}`, { session: 'hotel-session' })).answer,
    ).toEqual({ ok: true, project: hotel(), issue: other })
  })

  it('creates an issue in the project, and reports it once it is saved', async () => {
    const { status, answer } = await request('POST', '/issues', {
      body: JSON.stringify({ ...issue, title: ' Gamma ', status: 'done', priority: 3 }),
    })
    expect(status).toBe(201)
    const saved = hoot.issues.getInProject(hoot.gamma.id, 1)
    expect(saved).toMatchObject({ title: 'Gamma', status: 'done', priority: 3 })
    expect(answer).toEqual({ ok: true, project: gamma(), issue: saved })
    expect(hoot.created).toEqual([saved])
  })

  it('saves the title on one line, as the new issue dialog does', async () => {
    const { status, answer } = await request('POST', '/issues', {
      body: JSON.stringify({ ...issue, title: 'Fix\r\nthe\nlogin\rbug' }),
    })
    expect(status).toBe(201)
    expect(answer).toMatchObject({ ok: true, issue: { title: 'Fix the login bug' } })
    expect(hoot.issues.getInProject(hoot.gamma.id, 1)?.title).toBe('Fix the login bug')
  })

  it('creates nothing from a request it cannot take, and says why', async () => {
    const refused: Array<[string, Record<string, unknown>, number, string]> = [
      ['not JSON', {}, 400, 'The request is not JSON.'],
      [JSON.stringify({ ...issue, status: 'started' }), {}, 400, 'Invalid issue.'],
      [JSON.stringify({ ...issue, priority: 5 }), {}, 400, 'Invalid issue.'],
      [JSON.stringify({ ...issue, title: 'T'.repeat(10_001) }), {}, 400, 'Invalid issue.'],
      [JSON.stringify({ ...issue, projectId: hoot.hotel.id }), {}, 400, 'Invalid issue.'],
      [JSON.stringify({ ...issue, priority: undefined }), {}, 400, 'Invalid issue.'],
      [JSON.stringify({ ...issue, labels: ['bug'] }), {}, 400, 'Invalid issue.'],
      [JSON.stringify({ ...issue, title: ' \t ' }), {}, 400, 'An issue needs a title.'],
    ]
    for (const [body, , status, message] of refused) {
      expect(await request('POST', '/issues', { body })).toEqual({
        status,
        answer: { ok: false, message },
      })
    }
    expect(hoot.issues.list()).toEqual([])
    expect(hoot.created).toEqual([])
  })

  it('starts a session for an issue of the project, unless it cannot be started now', async () => {
    const alpha = hoot.issues.create({ projectId: hoot.gamma.id, ...issue, title: 'Alpha' })!
    const beta = hoot.issues.create({ projectId: hoot.gamma.id, ...issue, title: 'Beta' })!
    expect(
      await request('POST', '/sessions', {
        body: JSON.stringify({ issue: String(alpha.id), prompt: 'Hello' }),
      }),
    ).toEqual({
      status: 201,
      answer: { ok: true, project: gamma(), worktreePath: `/worktrees/gamma/iss-${alpha.id}` },
    })
    expect(hoot.startedSessions).toEqual([{ issueId: alpha.id, prompt: 'Hello' }])
    hoot.setTools({ detecting: true, tools: [], error: null })
    const refused = await request('POST', '/sessions', {
      body: JSON.stringify({ issue: String(beta.id) }),
    })
    expect(refused.status).toBe(409)
    expect(refused.answer.message).toBe(
      `Work on #${beta.id} cannot be started now:\n` +
        '- Hoot is still checking whether Claude Code is installed.',
    )
    for (const body of ['not JSON', JSON.stringify({ issue: '#1' }), JSON.stringify({})]) {
      expect((await request('POST', '/sessions', { body })).status).toBe(400)
    }
    expect(hoot.startedSessions).toHaveLength(1)
  })

  it('answers only for a session it knows, and only what it knows', async () => {
    expect(await request('GET', '/issues', { session: null })).toEqual({
      status: 400,
      answer: { ok: false, message: 'The request does not say which session it comes from.' },
    })
    expect(await request('GET', '/issues', { session: 'closed' })).toEqual({
      status: 404,
      answer: { ok: false, message: 'No such session.' },
    })
    for (const [method, url] of [
      ['GET', '/'],
      ['DELETE', '/issues/1'],
      ['GET', '/issues/abc'],
      ['PUT', '/issues'],
    ]) {
      expect(await request(method!, url!)).toEqual({
        status: 404,
        answer: { ok: false, message: 'Hoot does not know this request.' },
      })
    }
  })

  it("takes the events of the hooks of a session's Claude Code or Codex, or of its OpenCode's plugin, and nothing else", async () => {
    for (const event of [
      'PermissionRequest',
      'Elicitation',
      'UserPromptSubmit',
      'Stop',
      'StopFailure',
    ]) {
      expect(
        await request('POST', '/hook-events', { body: JSON.stringify(report(event)) }),
      ).toEqual({
        status: 200,
        answer: { ok: true },
      })
    }
    expect(
      await request('POST', '/hook-events', {
        session: 'hotel-session',
        body: JSON.stringify(report('PermissionRequest', true)),
      }),
    ).toMatchObject({ status: 200, answer: { ok: true } })
    expect(
      await request('POST', '/hook-events', {
        body: JSON.stringify(report('StopFailure', false, null)),
      }),
    ).toMatchObject({ status: 200, answer: { ok: true } })
    // A message OpenCode sent in a conversation of a folder.
    const message = {
      ...report('UserPromptSubmit', false, null),
      conversationId: 'ses_one',
      folder: '/work/gamma/sub',
    }
    expect(await request('POST', '/hook-events', { body: JSON.stringify(message) })).toMatchObject({
      status: 200,
      answer: { ok: true },
    })
    for (const body of [
      JSON.stringify(report('Notification')),
      JSON.stringify({ ...report('Stop'), extra: true }),
      JSON.stringify({ event: 'Stop' }),
      JSON.stringify({ event: 'Stop', startedAt: 1_000, subagent: false }),
      JSON.stringify({ event: 'Stop', startedAt: '1000', subagent: false, turn: 't1' }),
      JSON.stringify({ event: 'Stop', startedAt: 1_000, subagent: 'no', turn: 't1' }),
      JSON.stringify({ event: 'Stop', startedAt: 1_000, subagent: false, turn: '' }),
      JSON.stringify({ event: 'Stop', startedAt: 1_000, subagent: false, turn: 7 }),
      JSON.stringify({ ...report('UserPromptSubmit'), folder: '' }),
      JSON.stringify({ ...report('UserPromptSubmit'), folder: 7 }),
      JSON.stringify({}),
    ]) {
      expect(await request('POST', '/hook-events', { body })).toEqual({
        status: 400,
        answer: { ok: false, message: 'Invalid hook event.' },
      })
    }
    expect(
      await request('POST', '/hook-events', {
        session: 'closed',
        body: JSON.stringify(report('Stop')),
      }),
    ).toEqual({ status: 404, answer: { ok: false, message: 'No such session.' } })
    // A chat's session has no project, but its hooks still reach Hoot.
    hoot.sessions.set('chat-session', '/chats/claude-code')
    expect(
      await request('POST', '/hook-events', {
        session: 'chat-session',
        body: JSON.stringify(report('SessionStart', false, null)),
      }),
    ).toEqual({ status: 200, answer: { ok: true } })
    expect(await request('GET', '/hook-events')).toEqual({
      status: 404,
      answer: { ok: false, message: 'Hoot does not know this request.' },
    })
    expect(hoot.hookEvents).toEqual([
      { sessionId: 'gamma-session', ...report('PermissionRequest') },
      { sessionId: 'gamma-session', ...report('Elicitation') },
      { sessionId: 'gamma-session', ...report('UserPromptSubmit') },
      { sessionId: 'gamma-session', ...report('Stop') },
      { sessionId: 'gamma-session', ...report('StopFailure') },
      { sessionId: 'hotel-session', ...report('PermissionRequest', true) },
      { sessionId: 'gamma-session', ...report('StopFailure', false, null) },
      { sessionId: 'gamma-session', ...message },
      { sessionId: 'chat-session', ...report('SessionStart', false, null) },
    ])
  })

  it("gives the agent each issue's pictures and videos, and refers to them again in what it writes", async () => {
    const picture = 'hoot-media:0123456789abcdef01234567.png'
    hoot.setMedia({
      given: async (sessionId, description) =>
        description.replaceAll('hoot-media:', `/${sessionId}/.hoot/tmp/media/`),
      written: async (description) =>
        description.replaceAll('/gamma-session/.hoot/tmp/media/', 'hoot-media:'),
    })
    const saved = hoot.issues.create({
      projectId: hoot.gamma.id,
      ...issue,
      title: 'Shot',
      description: `![shot](${picture})`,
    })!
    const given = `![shot](/gamma-session/.hoot/tmp/media/${picture.slice('hoot-media:'.length)})`
    const listed = await request('GET', '/issues')
    expect((listed.answer.issues as Issue[]).map((entry) => entry.description)).toEqual([given])
    const shown = await request('GET', `/issues/${saved.id}`)
    expect((shown.answer.issue as Issue).description).toBe(given)
    const created = await request('POST', '/issues', {
      body: JSON.stringify({ ...issue, title: 'Again', description: `Like ${given}` }),
    })
    expect((created.answer.issue as Issue).description).toBe(`Like ${given}`)
    expect(hoot.issues.list().map((entry) => entry.description)).toEqual([
      `![shot](${picture})`,
      `Like ![shot](${picture})`,
    ])
  })

  // On Windows Hoot listens on a named pipe, which is no file: it has no permissions, and
  // it goes with the server.
  it.skipIf(process.platform === 'win32')(
    'listens on a socket only the user can connect to, and removes it when it stops',
    async () => {
      expect(fs.statSync(hoot.socket).mode & 0o777).toBe(0o600)
      expect(fs.statSync(hoot.socket).isSocket()).toBe(true)
      await hoot.server.stop()
      expect(fs.existsSync(hoot.socket)).toBe(false)
    },
  )

  // Nothing is left on Windows: a named pipe goes with the process that listened on it.
  it.skipIf(process.platform === 'win32')(
    'takes the place of a socket left by a Hoot that stopped without quitting',
    async () => {
      const socket = path.join(hoot.directory, 'left.sock')
      await leaveSocket(socket)
      expect(fs.statSync(socket).isSocket()).toBe(true)
      const server = new HootServer({
        address: socket,
        hasSession: () => true,
        sessionProject: () => ({ ok: true, project: hoot.gamma }),
        issues: hoot.issues,
        startBlockers: () => [],
        startSession: async () => ({ ok: false, message: 'none' }),
        hookEvent: () => {},
      })
      await server.start()
      const answer = await new Promise<string>((resolve, reject) => {
        http
          .get(
            { socketPath: socket, path: '/issues', headers: { [SESSION_HEADER]: 'any' } },
            (r) => {
              let text = ''
              r.on('data', (chunk) => (text += chunk))
              r.on('end', () => resolve(text))
            },
          )
          .on('error', reject)
      })
      expect(JSON.parse(answer)).toMatchObject({ ok: true, project: { name: 'gamma' } })
      await server.stop()
    },
  )

  it('stops also when it is asked to before it listens', async () => {
    const socket = socketIn(hoot.directory, 'early.sock')
    const server = new HootServer({
      address: socket,
      hasSession: () => false,
      sessionProject: () => ({ ok: false, message: 'none' }),
      issues: hoot.issues,
      startBlockers: () => [],
      startSession: async () => ({ ok: false, message: 'none' }),
      hookEvent: () => {},
    })
    await server.stop()
    const started = server.start()
    const stopped = server.stop()
    await started
    await stopped
    expect(fs.existsSync(socket)).toBe(false)
  })
})

describe('HootServer, for the page beside a session', () => {
  it("asks for the session's page, and passes on its answer", async () => {
    expect(await request('GET', '/browser')).toEqual({
      status: 200,
      answer: { ok: true, page: TEST_PAGE },
    })
    expect(await request('POST', '/browser/reload')).toEqual({
      status: 200,
      answer: { ok: true, page: TEST_PAGE },
    })
    expect(await request('POST', '/browser/screenshot', { session: 'hotel-session' })).toEqual({
      status: 200,
      answer: { ok: true, path: '/work/hotel-session/.hoot/tmp/media/browser-1.png' },
    })
    expect(await request('GET', '/browser/console?all=true')).toEqual({
      status: 200,
      answer: { ok: true, messages: [], earlier: 0 },
    })
    await request('GET', '/browser/console')
    expect(hoot.browserCalls).toEqual([
      { call: 'page', sessionId: 'gamma-session', args: [] },
      { call: 'reload', sessionId: 'gamma-session', args: [] },
      { call: 'screenshot', sessionId: 'hotel-session', args: [] },
      { call: 'console', sessionId: 'gamma-session', args: [true] },
      { call: 'console', sessionId: 'gamma-session', args: [false] },
    ])
  })

  it('opens only pages and HTML files of this computer, at the address a URL gives', async () => {
    for (const [given, url] of [
      ['http://LOCALHOST:5173', 'http://localhost:5173/'],
      ['file:///work/My Page.html', 'file:///work/My%20Page.html'],
    ]) {
      expect(
        await request('POST', '/browser/open', { body: JSON.stringify({ url: given }) }),
      ).toEqual({ status: 200, answer: { ok: true, page: { ...TEST_PAGE, url } } })
    }
    for (const body of [
      '',
      '{"url":"file:///etc/hosts"}',
      '{"url":"https://example.com/"}',
      '{"url":"http://192.168.1.20:5173/"}',
      '{"url":"javascript:alert(1)"}',
      '{"url":"localhost:5173"}',
      '{"url":"http://localhost:5173/","extra":true}',
      `{"url":"http://localhost/${'a'.repeat(100_000)}"}`,
    ]) {
      expect((await request('POST', '/browser/open', { body })).status).toBe(400)
    }
    expect(hoot.browserCalls).toEqual([
      { call: 'open', sessionId: 'gamma-session', args: ['http://localhost:5173/'] },
      { call: 'open', sessionId: 'gamma-session', args: ['file:///work/My%20Page.html'] },
    ])
  })

  it('does nothing with it while the user does not let agents, and says so', async () => {
    hoot.setAgentsMayBrowse(false)
    for (const [method, url] of [
      ['GET', '/browser'],
      ['POST', '/browser/open'],
      ['POST', '/browser/reload'],
      ['POST', '/browser/screenshot'],
      ['GET', '/browser/console'],
    ] as const) {
      expect(await request(method, url)).toEqual({
        status: 403,
        answer: {
          ok: false,
          message:
            "The user does not let agents use Hoot's browser: it is turned off in Hoot, in Settings › Browser.",
        },
      })
    }
    expect(hoot.browserCalls).toEqual([])
    expect((await request('GET', '/issues')).status).toBe(200)
    hoot.setAgentsMayBrowse(true)
    expect((await request('GET', '/browser')).status).toBe(200)
  })

  it('answers that what cannot be done now cannot', async () => {
    hoot.setBrowser({ page: async () => ({ ok: false, message: 'No page.' }) })
    expect(await request('GET', '/browser')).toEqual({
      status: 409,
      answer: { ok: false, message: 'No page.' },
    })
  })

  it('answers only for a session it knows, and only what it knows', async () => {
    expect(await request('GET', '/browser', { session: 'closed-session' })).toEqual({
      status: 404,
      answer: {
        ok: false,
        message:
          'This session is not open in Hoot: it has been closed, or Hoot has started again since.',
      },
    })
    expect((await request('GET', '/browser', { session: null })).status).toBe(400)
    for (const [method, url] of [
      ['POST', '/browser'],
      ['GET', '/browser/open'],
      ['GET', '/browser/screenshot'],
      ['GET', '/browser/tabs'],
      ['DELETE', '/browser/reload'],
    ] as const) {
      expect(await request(method, url)).toEqual({
        status: 404,
        answer: { ok: false, message: 'Hoot does not know this request.' },
      })
    }
    expect(hoot.browserCalls).toEqual([])
  })
})

/** Sends what the plugin of a session's chat view, or its hook, sends. */
const post = (url: string, body: unknown, session?: string) =>
  request('POST', `/chat-view/${url}`, { body: JSON.stringify(body), session })

describe('HootServer for the chat views of the sessions', () => {
  const idle = { type: 'state', status: 'idle', waitingFor: null, turn: null }

  it('connects the plugin of one, and takes what it tells', async () => {
    const { status, answer } = await post('next', { connection: null, view: null })
    expect({ status, answer }).toEqual({
      status: 200,
      answer: { ok: true, connection: expect.any(Number), view: null },
    })
    const { connection } = answer as { connection: number }
    const events = [{ ...idle, status: 'busy', turn: 't1' }]
    expect(await post('events', { connection, view: null, events })).toEqual({
      status: 200,
      answer: { ok: true },
    })
    expect(hoot.chatViews.list()).toEqual({
      'gamma-session': {
        tool: 'claude',
        status: 'busy',
        // A plugin of an earlier Hoot, which a session goes on with, does not tell.
        since: null,
        waitingFor: null,
        turn: 't1',
        asks: [],
      },
    })
    // Not one that is not connected.
    const late = await post('events', { connection: connection + 1, view: null, events: [idle] })
    expect(late.status).toBe(409)
    expect(hoot.chatViews.list()).toMatchObject({ 'gamma-session': { status: 'busy' } })
  })

  it('takes back what it asked the user as the one who asked goes', async () => {
    await post('next', { connection: null, view: null })
    const asks = () => hoot.chatViews.list()['gamma-session']!.asks
    const sent = http.request({
      socketPath: hoot.socket,
      method: 'POST',
      path: '/chat-view/asks',
      agent: false,
      headers: { [SESSION_HEADER]: 'gamma-session' },
    })
    sent.on('error', () => {})
    sent.end(JSON.stringify({ skips: false, input: { tool_name: 'Bash' } }))
    await expect.poll(() => asks().length).toBe(1)
    sent.destroy()
    await expect.poll(() => asks().length).toBe(0)
  })

  it('answers only for a session it knows, and only what it knows', async () => {
    const next = { connection: null, view: null }
    expect((await post('next', next, 'closed-session')).status).toBe(404)
    expect((await post('next', { view: null })).status).toBe(400)
    expect((await post('events', { connection: 1, view: null, events: [{}] })).status).toBe(400)
    expect((await post('asks', { skips: false, input: {} })).status).toBe(400)
    expect((await post('rows', {})).status).toBe(404)
    expect((await request('GET', '/chat-view/next')).status).toBe(404)
    expect(hoot.chatViews.list()).toEqual({})
  })
})
