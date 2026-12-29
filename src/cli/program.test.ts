import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Issue, IssuePriority, IssueStatus } from '../shared/issues'
import { leaveSocket, startTestHoot, TEST_PAGE, type TestHoot } from '../main/hoot-cli/test-support'
import { hookEventOf, runHoot } from './program'

let hoot: TestHoot

beforeEach(async () => {
  hoot = await startTestHoot()
})

afterEach(async () => {
  await hoot.stop()
})

/** When hoot started, as the tests run it. */
const STARTED_AT = Date.UTC(2026, 9, 19, 9, 0)

/** Runs hoot as it runs in a session of the test Hoot, by default one of gamma. */
async function run(
  args: string[],
  options: { session?: string; stdin?: Uint8Array | string; env?: Record<string, string> } = {},
) {
  let stdout = ''
  let stderr = ''
  const code = await runHoot(args, {
    env: {
      HOOT_SOCKET: hoot.socket,
      HOOT_SESSION_ID: options.session ?? 'gamma-session',
      ...options.env,
    },
    write: (text) => (stdout += text),
    writeError: (text) => (stderr += text),
    readStdin: async () => Buffer.from(options.stdin ?? ''),
    readFile: (file) => fs.promises.readFile(file),
    startedAt: STARTED_AT,
  })
  return { code, stdout, stderr }
}

/** Creates an issue in gamma as the new issue dialog does, at a time of its own. */
function addIssue(
  title: string,
  status: IssueStatus = 'todo',
  priority: IssuePriority = 0,
  description = '',
): Issue {
  hoot.setClock(
    Date.UTC(2026, 9, 12, 6, 3) + hoot.issues.listInProject(hoot.gamma.id).length * 60_000,
  )
  const issue = hoot.issues.create({
    projectId: hoot.gamma.id,
    title,
    description,
    status,
    priority,
  })!
  // Made by the test, not by hoot: the window hears only of what hoot makes from here on.
  hoot.created.length = 0
  return issue
}

/** A moment in local time, to the minute, as Sweden writes it: "2026-10-12 14:03". */
const localMinute = (time: number) =>
  new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(time)

const STEPS = '  Steps: open "Settings".\n\nThen click `Save`.'

/** The identifiers that start the lines `hoot issue list` prints. */
const identifiers = (stdout: string) =>
  stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split(' ')[0])

/** The issues of gamma, as saved. */
const saved = () => hoot.issues.listInProject(hoot.gamma.id)

/** The event of the input Codex gives its hook for a message of the user's, with `fields`. */
function codexPrompt(fields: Record<string, unknown>) {
  return hookEventOf(
    Buffer.from(
      JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 't1', ...fields }),
    ),
  )
}

describe('hoot issue view', () => {
  beforeEach(() => {
    addIssue('Alpha', 'todo', 2, STEPS)
    const beta = addIssue('Beta')
    hoot.setClock(Date.UTC(2026, 9, 13, 1, 2, 3, 456))
    hoot.issues.update(beta.id, { status: 'done' })
  })

  it('shows an issue by its identifier or its number: identifier and title, then its properties, then its description', async () => {
    const byIdentifier = await run(['issue', 'view', '#1'])
    const byNumber = await run(['issue', 'view', '1'])
    expect(byIdentifier).toEqual(byNumber)
    expect(byIdentifier.code).toBe(0)
    expect(byIdentifier.stderr).toBe('')
    const created = hoot.issues.get(1)!.createdAt
    expect(byIdentifier.stdout).toBe(
      `#1 Alpha\nTodo · High · Created ${localMinute(created)}\n\n${STEPS}\n`,
    )
  })

  it('ends with the second line when there is no description', async () => {
    const { code, stdout } = await run(['issue', 'view', '2'])
    expect(code).toBe(0)
    const lines = stdout.split('\n')
    expect(lines[0]).toBe('#2 Beta')
    expect(lines[1]).toContain('Done')
    expect(lines[1]).toContain('No priority')
    expect(lines.slice(2)).toEqual([''])
  })

  it('prints the issue as a JSON object with --json', async () => {
    const alpha = hoot.issues.get(1)!
    const { code, stdout } = await run(['issue', 'view', '#1', '--json'])
    expect(code).toBe(0)
    expect(JSON.parse(stdout)).toStrictEqual({
      identifier: '#1',
      number: 1,
      title: 'Alpha',
      description: STEPS,
      status: 'todo',
      priority: 'high',
      createdAt: new Date(alpha.createdAt).toISOString(),
      completedAt: null,
      branch: null,
    })
    expect(JSON.parse(stdout).createdAt).toBe('2026-10-12T06:03:00.000Z')
    const beta = JSON.parse((await run(['issue', 'view', '2', '--json'])).stdout)
    expect(beta).toMatchObject({
      status: 'done',
      priority: 'none',
      description: '',
      completedAt: '2026-10-13T01:02:03.456Z',
    })
  })

  it('says that the project has no such issue, for an issue of another project or of none, or a number no issue has', async () => {
    const other = hoot.issues.create({
      projectId: hoot.hotel.id,
      title: 'Hotel issue',
      description: '',
      status: 'todo',
      priority: 0,
    })!
    const loose = hoot.issues.create({
      projectId: null,
      title: 'Loose issue',
      description: '',
      status: 'todo',
      priority: 0,
    })!
    for (const reference of [`#${other.id}`, `${loose.id}`, '99', '#99', '0']) {
      const { code, stdout, stderr } = await run(['issue', 'view', reference])
      expect(code).toBe(1)
      expect(stdout).toBe('')
      expect(stderr).toMatch(/^error: There is no issue #\d+ in this session's project, gamma\.\n$/)
    }
    expect((await run(['issue', 'view', `${other.id}`])).stderr).toContain(`#${other.id} `)
    expect((await run(['issue', 'view', '99'])).stderr).toContain('#99')
    expect((await run(['issue', 'view', '123456789012345678901234567890'])).code).toBe(1)
  })

  it('refuses what is neither an identifier nor a number', async () => {
    for (const reference of ['abc', '#', '1.5', '#1-2', '# 1', 'ISS-1', 'iss-1', 'GAM-1', '']) {
      const { code, stdout, stderr } = await run(['issue', 'view', reference])
      expect(code).toBe(1)
      expect(stdout).toBe('')
      expect(stderr).toContain('is neither an issue')
    }
  })

  it("reads the issues of the session's own project", async () => {
    hoot.issues.create({
      projectId: hoot.hotel.id,
      title: 'Hotel issue',
      description: '',
      status: 'todo',
      priority: 0,
    })
    expect((await run(['issue', 'view', '#3'], { session: 'hotel-session' })).stdout).toMatch(
      /^#3 Hotel issue\n/,
    )
    expect((await run(['issue', 'view', '3'], { session: 'hotel-session' })).stdout).toMatch(
      /^#3 Hotel issue\n/,
    )
    expect((await run(['issue', 'view', '1'], { session: 'hotel-session' })).code).toBe(1)
    expect((await run(['issue', 'view', '1'])).stdout).toMatch(/^#1 Alpha\n/)
    // An issue that moves to another project is read in that project's sessions.
    hoot.issues.update(1, { projectId: hoot.hotel.id })
    expect((await run(['issue', 'view', '#1'], { session: 'hotel-session' })).stdout).toMatch(
      /^#1 Alpha\n/,
    )
    expect((await run(['issue', 'view', '#1'])).code).toBe(1)
  })
})

describe('hoot issue list', () => {
  beforeEach(() => {
    addIssue('One', 'todo', 2)
    addIssue('Two', 'done')
    addIssue('Three', 'in_progress', 1)
    addIssue('Four', 'todo', 0)
    addIssue('Five', 'canceled')
    addIssue('Six', 'todo', 0)
    hoot.issues.create({
      projectId: hoot.hotel.id,
      title: 'Hotel issue',
      description: '',
      status: 'todo',
      priority: 0,
    })
    hoot.issues.create({
      projectId: null,
      title: 'Loose issue',
      description: '',
      status: 'todo',
      priority: 0,
    })
  })

  it('lists the issues neither done nor canceled, by status and then priority, one line each', async () => {
    const { code, stdout, stderr } = await run(['issue', 'list'])
    expect(code).toBe(0)
    expect(stderr).toBe('')
    expect(stdout).toBe(
      [
        '#3  In Progress  Urgent       Three',
        '#1  Todo         High         One',
        '#6  Todo         No priority  Six',
        '#4  Todo         No priority  Four',
        '',
      ].join('\n'),
    )
  })

  it('lists every issue with --all', async () => {
    const { code, stdout } = await run(['issue', 'list', '--all'])
    expect(code).toBe(0)
    expect(identifiers(stdout)).toEqual(['#3', '#1', '#6', '#4', '#2', '#5'])
  })

  it('lists the issues of the statuses given, done or not, whatever --all says', async () => {
    expect(identifiers((await run(['issue', 'list', '--status', 'done'])).stdout)).toEqual(['#2'])
    expect(
      identifiers(
        (await run(['issue', 'list', '--status', 'done', '--status', 'canceled'])).stdout,
      ),
    ).toEqual(['#2', '#5'])
    expect(identifiers((await run(['issue', 'list', '--status', 'todo', '--all'])).stdout)).toEqual(
      ['#1', '#6', '#4'],
    )
  })

  it('prints a JSON array of the issues with --json', async () => {
    const all = JSON.parse((await run(['issue', 'list', '--json'])).stdout) as unknown[]
    expect(all.map((issue) => (issue as { identifier: string }).identifier)).toEqual([
      '#3',
      '#1',
      '#6',
      '#4',
    ])
    expect(all.map((issue) => (issue as { number: number }).number)).toEqual([3, 1, 6, 4])
    for (const issue of all) {
      expect(Object.keys(issue as object)).toEqual([
        'identifier',
        'number',
        'title',
        'description',
        'status',
        'priority',
        'createdAt',
        'completedAt',
        'branch',
      ])
    }
    const started = JSON.parse(
      (await run(['issue', 'list', '--status', 'in-progress', '--json'])).stdout,
    )
    expect(started).toEqual([expect.objectContaining({ identifier: '#3', status: 'in-progress' })])
  })

  it('prints an empty array when no issue is listed', async () => {
    const { code, stdout } = await run(['issue', 'list', '--status', 'done', '--json'], {
      session: 'hotel-session',
    })
    expect(code).toBe(0)
    expect(JSON.parse(stdout)).toEqual([])
    expect(await run(['issue', 'list', '--status', 'done'], { session: 'hotel-session' })).toEqual({
      code: 0,
      stdout: '',
      stderr: '',
    })
  })

  it("lists only the session's project's issues", async () => {
    const gamma = (await run(['issue', 'list', '--all'])).stdout
    expect(gamma).not.toContain('Hotel issue')
    expect(gamma).not.toContain('Loose issue')
    expect((await run(['issue', 'list'], { session: 'hotel-session' })).stdout).toBe(
      '#7  Todo  No priority  Hotel issue\n',
    )
  })

  it('refuses a status name that is not one', async () => {
    const { code, stdout, stderr } = await run(['issue', 'list', '--status', 'started'])
    expect(code).toBe(1)
    expect(stdout).toBe('')
    expect(stderr).toContain("argument 'started' is invalid")
    expect(stderr).toContain('todo, in-progress, done, canceled')
  })
})

describe('hoot issue create', () => {
  it('creates an issue as the new issue dialog does, and prints its identifier', async () => {
    addIssue('Existing')
    const now = Date.UTC(2026, 9, 14, 9, 30)
    hoot.setClock(now)
    const { code, stdout, stderr } = await run(['issue', 'create', '--title', '  Gamma  '])
    expect({ code, stdout, stderr }).toEqual({ code: 0, stdout: '#2\n', stderr: '' })
    const created = saved().at(-1)!
    expect(created).toEqual({
      id: 2,
      projectId: hoot.gamma.id,
      title: 'Gamma',
      description: '',
      status: 'todo',
      priority: 0,
      createdAt: now,
      completedAt: null,
      branch: null,
    })
    // As the window would be told of it.
    expect(hoot.created).toEqual([created])
  })

  it("creates an issue with the branch its worktree is made on, kept as an issue's branch is", async () => {
    const plain = await run(['issue', 'create', '--title', 'Fix login', '--branch', 'fix/login'])
    expect(plain).toMatchObject({ code: 0, stdout: '#1\n' })
    expect(saved().at(-1)).toMatchObject({ title: 'Fix login', branch: 'fix/login' })
    const tidied = await run([
      'issue',
      'create',
      '--title',
      'Dark mode',
      '--branch',
      'Feat/Dark Mode',
      '--json',
    ])
    expect(JSON.parse(tidied.stdout)).toMatchObject({ branch: 'feat/dark-mode' })
    // One with no English to it is said, and nothing is created.
    const refused = await run(['issue', 'create', '--title', 'Login', '--branch', 'fix/修复登录'])
    expect(refused.code).not.toBe(0)
    expect(refused.stderr).toContain('"fix/修复登录" cannot be a branch')
    expect(saved()).toHaveLength(2)
  })

  it('saves the title on one line, as the title field of the new issue dialog takes it', async () => {
    const { code, stdout } = await run(['issue', 'create', '--title', ' Fix\r\nthe\nlogin\rbug\n'])
    expect({ code, stdout }).toEqual({ code: 0, stdout: '#1\n' })
    expect(saved().map((issue) => issue.title)).toEqual(['Fix the login bug'])
    expect(hoot.created.map((issue) => issue.title)).toEqual(['Fix the login bug'])
    // So that each issue stays on a line of its own.
    expect((await run(['issue', 'list'])).stdout).toBe('#1  Todo  No priority  Fix the login bug\n')
    expect((await run(['issue', 'view', '1'])).stdout.split('\n')[0]).toBe('#1 Fix the login bug')
    const json = JSON.parse(
      (await run(['issue', 'create', '--title', 'Two\nlines', '--json'])).stdout,
    ) as { title: string }
    expect(json.title).toBe('Two lines')
  })

  it('takes the next number of all the issues, which is never given again', async () => {
    const doomed = addIssue('Doomed')
    hoot.issues.delete(doomed.id)
    hoot.issues.create({
      projectId: hoot.hotel.id,
      title: 'Hotel issue',
      description: '',
      status: 'todo',
      priority: 0,
    })
    expect((await run(['issue', 'create', '--title', 'After'])).stdout).toBe('#3\n')
  })

  it('takes the description, status and priority given', async () => {
    const delta = await run(
      [
        'issue',
        'create',
        '--title',
        'Delta',
        '--description-file',
        '-',
        '--status',
        'in-progress',
        '--priority',
        'urgent',
      ],
      { stdin: STEPS },
    )
    expect(delta.code).toBe(0)
    expect(saved().at(-1)).toMatchObject({
      title: 'Delta',
      description: STEPS,
      status: 'in_progress',
      priority: 1,
    })
    await run(['issue', 'create', '--title', 'Epsilon', '--description', 'One line'])
    expect(saved().at(-1)).toMatchObject({ title: 'Epsilon', description: 'One line' })
    const file = path.join(hoot.directory, 'zeta.md')
    // Kept as it is, byte order mark and line endings included.
    const text = '\uFEFF# Zeta\r\n\n- one\n- two  \n\n中文 ✓\n'
    fs.writeFileSync(file, text)
    await run(['issue', 'create', '--title', 'Zeta', '--description-file', file])
    expect(saved().at(-1)).toMatchObject({ title: 'Zeta', description: text })
  })

  it('records when an issue created done or canceled was completed, and prints it as JSON with --json', async () => {
    const now = Date.UTC(2026, 9, 14, 9, 30, 1, 2)
    hoot.setClock(now)
    const { code, stdout } = await run([
      'issue',
      'create',
      '--title',
      'Eta',
      '--status',
      'done',
      '--json',
    ])
    expect(code).toBe(0)
    expect(JSON.parse(stdout)).toStrictEqual({
      identifier: '#1',
      number: 1,
      title: 'Eta',
      description: '',
      status: 'done',
      priority: 'none',
      createdAt: '2026-10-14T09:30:01.002Z',
      completedAt: '2026-10-14T09:30:01.002Z',
      branch: null,
    })
    expect(saved().at(-1)).toMatchObject({ status: 'done', createdAt: now, completedAt: now })
    await run(['issue', 'create', '--title', 'Theta', '--status', 'canceled'])
    expect(saved().at(-1)).toMatchObject({ status: 'canceled', completedAt: now })
  })

  it('creates titles and descriptions as long as Hoot saves', async () => {
    const title = 'T'.repeat(10_000)
    const description = 'D'.repeat(1_000_000)
    const { code } = await run(['issue', 'create', '--title', title, '--description', description])
    expect(code).toBe(0)
    expect(saved().at(-1)).toMatchObject({ title, description })
  })

  it('refuses what Hoot would not save, and creates nothing then', async () => {
    const file = path.join(hoot.directory, 'binary')
    fs.writeFileSync(file, Buffer.from([0x66, 0xff, 0xfe, 0x00]))
    const refused: Array<[string[], string]> = [
      [['issue', 'create'], "required option '--title <title>' not specified"],
      [['issue', 'create', '--title', '   '], 'The title is empty'],
      [['issue', 'create', '--title', 'T'.repeat(10_001)], 'The title is 10,001 characters long'],
      [
        ['issue', 'create', '--title', 'T', '--description', 'D'.repeat(1_000_001)],
        'The description is 1,000,001 characters long',
      ],
      [['issue', 'create', '--title', 'T', '--status', 'started'], "argument 'started' is invalid"],
      [['issue', 'create', '--title', 'T', '--priority', 'p1'], "argument 'p1' is invalid"],
      [
        ['issue', 'create', '--title', 'T', '--description', 'a', '--description-file', file],
        'cannot be used with',
      ],
      [
        [
          'issue',
          'create',
          '--title',
          'T',
          '--description-file',
          path.join(hoot.directory, 'gone'),
        ],
        'Could not read the description from',
      ],
      [['issue', 'create', '--title', 'T', '--description-file', file], 'is not UTF-8 text'],
    ]
    for (const [args, message] of refused) {
      const { code, stdout, stderr } = await run(args)
      expect(code).toBe(1)
      expect(stdout).toBe('')
      expect(stderr).toContain(message)
    }
    expect(saved()).toEqual([])
    expect(hoot.created).toEqual([])
  })

  it("creates the issue in the session's own project", async () => {
    const { stdout } = await run(['issue', 'create', '--title', 'Third'], {
      session: 'hotel-session',
    })
    expect(stdout).toBe('#1\n')
    expect(hoot.issues.listInProject(hoot.hotel.id).map((issue) => issue.title)).toEqual(['Third'])
    expect(saved()).toEqual([])
  })
})

/** Creates an issue in hotel, or in no project for `null`. */
function addElsewhere(
  projectId: number | null,
  title: string,
  status: IssueStatus = 'todo',
): Issue {
  return hoot.issues.create({ projectId, title, description: '', status, priority: 0 })!
}

/** An issue's identifier, such as "#12". */
const id = (issue: Issue) => `#${issue.id}`

/** Expects hoot to refuse, saying so on standard error, and to change no issue. */
async function expectRefused(args: string[], message: string, stdin?: string) {
  const before = hoot.issues.list()
  const { code, stdout, stderr } = await run(args, { stdin })
  expect({ args, code }).toEqual({ args, code: 1 })
  expect(stdout).toBe('')
  expect(stderr).toMatch(/^error: /)
  expect(stderr).toContain(message)
  expect(hoot.issues.list()).toEqual(before)
  return stderr
}

describe('hoot session start', () => {
  it('asks Hoot for a session for an issue of the project, and prints the worktree it runs in', async () => {
    const a = addIssue('A')
    expect(await run(['session', 'start', id(a)])).toEqual({
      code: 0,
      stdout: `/worktrees/gamma/iss-${a.id}\n`,
      stderr: '',
    })
    expect(hoot.startedSessions).toEqual([{ issueId: a.id, prompt: null }])
  })

  it('gives the session the first message of a file', async () => {
    const a = addIssue('A')
    const file = path.join(hoot.directory, 'p.txt')
    fs.writeFileSync(file, 'Do this first.\n')
    expect((await run(['session', 'start', `${a.id}`, '--prompt-file', file])).code).toBe(0)
    expect(hoot.startedSessions).toEqual([{ issueId: a.id, prompt: 'Do this first.\n' }])
    await expectRefused(
      ['session', 'start', id(a), '--prompt-file', path.join(hoot.directory, 'missing.txt')],
      'Could not read the first message from',
    )
    expect(hoot.startedSessions).toHaveLength(1)
  })

  it('refuses an issue that cannot be started now, saying why, and starts nothing', async () => {
    const a = addIssue('A')
    hoot.setTools({ detecting: true, tools: [], error: null })
    await expectRefused(
      ['session', 'start', id(a)],
      `Work on ${id(a)} cannot be started now:\n- Hoot is still checking whether Claude Code is installed.`,
    )
    const none = addElsewhere(null, 'C')
    await expectRefused(
      ['session', 'start', id(none)],
      `There is no issue ${id(none)} in this session's project, gamma.`,
    )
    expect(hoot.startedSessions).toEqual([])
  })

  it('says why the session did not start', async () => {
    const a = addIssue('A')
    hoot.setStartSession(async () => ({ ok: false, message: 'Claude Code exited.' }))
    const stderr = await expectRefused(['session', 'start', id(a)], 'Claude Code exited.')
    expect(stderr).toBe('error: Claude Code exited.\n')
  })
})

/** The id Claude Code gives the turn of the hooks in these tests. */
const TURN = '1586a9b7-c200-4274-9799-b0abf09a7d2c'

const SESSION = 'b2b7c1f0-0000-4000-8000-000000000000'

/**
 * The input Claude Code gives a hook on standard input, for an event in the
 * turn `turn` (none if `null`), met by a subagent if `agent` names one.
 */
const hookInput = (event: string, agent?: string, turn: string | null = TURN) =>
  JSON.stringify({
    session_id: SESSION,
    transcript_path: '/tmp/transcript.jsonl',
    cwd: '/work/gamma',
    ...(turn === null ? {} : { prompt_id: turn }),
    ...(agent === undefined ? {} : { agent_id: agent, agent_type: 'general-purpose' }),
    hook_event_name: event,
  })

/** What the test Hoot was told of an event of a hook of a session, as hoot ran in the tests. */
const reported = (
  sessionId: string,
  event: string,
  subagent = false,
  turn: string | null = TURN,
) => ({
  sessionId,
  event,
  startedAt: STARTED_AT,
  subagent,
  turn,
  conversationId: SESSION,
  source: null,
  reason: null,
  folder: '/work/gamma',
})

/** The input Antigravity CLI 1.5.18 gives the hooks in the folder of Hoot's hooks. */
const antigravityInput = (event: string, conversationId: string, lastUserInput: string) =>
  JSON.stringify({
    artifactDirectoryPath: `/home/.gemini/antigravity-cli/brain/${conversationId}`,
    conversationId,
    cwd: '/Applications/Hoot.app/Contents/Resources/antigravity-hooks',
    hookEventName: event,
    lastUserInput,
    modelName: 'gemini-4-neon-high',
    transcriptPath: `/home/.gemini/antigravity-cli/brain/${conversationId}/.system_generated/logs/transcript_full.jsonl`,
    workspacePaths: [
      '/Applications/Hoot.app/Contents/Resources/antigravity-hooks',
      '/home/.hoot/chats/antigravity-a1b2c3',
    ],
    ...(event === 'Stop' ? { fullyIdle: true, terminationReason: 'NO_TOOL_CALL' } : {}),
  })

/** The input Claude Code gives its Stop hook as a turn ends with `tasks` running. */
const stopInput = (tasks: unknown[]) =>
  JSON.stringify({
    ...(JSON.parse(hookInput('Stop')) as object),
    stop_hook_active: false,
    last_assistant_message: 'Started it in the background.',
    background_tasks: tasks,
    session_crons: [],
  })

/** The event of the input a hook gives for `name`, with `tasks` as its background tasks. */
const withTasks = (name: string, tasks: unknown) =>
  hookEventOf(Buffer.from(JSON.stringify({ hook_event_name: name, background_tasks: tasks })))

/** What the session's chat view asks the user now. */
const asks = () => hoot.chatViews.list()['gamma-session']?.asks ?? []

/** Connects the plugin of the session's chat view, as it does itself. */
const connect = () =>
  hoot.chatViews.next(
    'gamma-session',
    { tool: 'claude', connection: null, view: null },
    new AbortController().signal,
  )

describe('hoot ask', () => {
  const stdin = JSON.stringify({
    hook_event_name: 'PermissionRequest',
    tool_name: 'Bash',
    tool_input: { command: 'ls' },
  })
  it("prints the decision the user gives in the session's chat view", async () => {
    await connect()
    const asked = run(['ask', '--skips'], { stdin })
    await expect.poll(() => asks().length).toBe(1)
    expect(asks()[0]).toMatchObject({ tool: 'Bash', input: { command: 'ls' } })
    hoot.chatViews.answer('gamma-session', asks()[0]!.id, { allow: true })
    const { code, stdout, stderr } = await asked
    expect({ code, stderr }).toEqual({ code: 0, stderr: '' })
    expect(JSON.parse(stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'allow' },
      },
    })
  })

  it('prints nothing where the terminal is to ask alone', async () => {
    const nothing = { code: 0, stdout: '', stderr: '' }
    // A session without a chat view.
    expect(await run(['ask'], { stdin })).toEqual(nothing)
    expect(await run(['ask'], { stdin: 'not JSON' })).toEqual(nothing)
    // Answered in the terminal.
    await connect()
    const asked = run(['ask'], { stdin })
    await expect.poll(() => asks().length).toBe(1)
    hoot.chatViews.forget('gamma-session')
    expect(await asked).toEqual(nothing)
    await hoot.server.stop()
    expect(await run(['ask'], { stdin })).toEqual(nothing)
  })
})

describe('hoot hook', () => {
  it("reports to Hoot each event Hoot takes, from the hook's input, with when hoot started, and prints nothing", async () => {
    for (const event of [
      'PermissionRequest',
      'Elicitation',
      'UserPromptSubmit',
      'Stop',
      'StopFailure',
    ]) {
      expect(await run(['hook'], { stdin: hookInput(event) })).toEqual({
        code: 0,
        stdout: '',
        stderr: '',
      })
    }
    expect(await run(['hook'], { session: 'hotel-session', stdin: hookInput('Stop') })).toEqual({
      code: 0,
      stdout: '',
      stderr: '',
    })
    // A subagent's, such as a background agent asking to run a command.
    expect(
      await run(['hook'], { stdin: hookInput('PermissionRequest', 'a8d85a123a0a052c3') }),
    ).toEqual({ code: 0, stdout: '', stderr: '' })
    // Without the id of its turn.
    expect(await run(['hook'], { stdin: hookInput('StopFailure', undefined, null) })).toEqual({
      code: 0,
      stdout: '',
      stderr: '',
    })
    expect(hoot.hookEvents).toEqual([
      reported('gamma-session', 'PermissionRequest'),
      reported('gamma-session', 'Elicitation'),
      reported('gamma-session', 'UserPromptSubmit'),
      reported('gamma-session', 'Stop'),
      reported('gamma-session', 'StopFailure'),
      reported('hotel-session', 'Stop'),
      reported('gamma-session', 'PermissionRequest', true),
      reported('gamma-session', 'StopFailure', false, null),
    ])
  })

  it('reports the conversation of each message Codex tells its hook of, and its model', async () => {
    const stdin = JSON.stringify({
      session_id: '01a18187-0974-7a80-8bbb-1dbed37c649a',
      turn_id: '01a18187-0aa7-7351-866b-c0cd61e2a78e',
      transcript_path: '/home/.codex/sessions/2026/10/28/rollout-2026-10-28T16-01-13.jsonl',
      cwd: '/work/gamma',
      hook_event_name: 'UserPromptSubmit',
      model: 'gpt-5',
      permission_mode: 'default',
      prompt: 'one',
    })
    expect(await run(['hook'], { stdin })).toEqual({ code: 0, stdout: '', stderr: '' })
    expect(hoot.hookEvents).toEqual([
      {
        sessionId: 'gamma-session',
        event: 'UserPromptSubmit',
        startedAt: STARTED_AT,
        subagent: false,
        turn: null,
        conversationId: '01a18187-0974-7a80-8bbb-1dbed37c649a',
        source: null,
        reason: null,
        folder: '/work/gamma',
        model: 'gpt-5',
      },
    ])
  })

  it("reports the conversation of each message Hoot's OpenCode plugin tells of, with its folder", async () => {
    const stdin = JSON.stringify({
      hook_event_name: 'UserPromptSubmit',
      session_id: 'ses_e787565c5ffeQnbr6YzPcEKIem',
      cwd: '/work/gamma/sub',
    })
    expect(await run(['hook'], { stdin })).toEqual({ code: 0, stdout: '', stderr: '' })
    expect(hoot.hookEvents).toEqual([
      {
        sessionId: 'gamma-session',
        event: 'UserPromptSubmit',
        startedAt: STARTED_AT,
        subagent: false,
        turn: null,
        conversationId: 'ses_e787565c5ffeQnbr6YzPcEKIem',
        source: null,
        reason: null,
        folder: '/work/gamma/sub',
      },
    ])
  })

  it("reports the conversation Antigravity CLI starts, and each in which a turn ends, but no subagent's", async () => {
    const main = 'e7ee69e1-321a-4054-978a-8aa5edf7eb48'
    const subagent = 'b32d1f04-6d8b-4d6f-8018-5b5a22580abc'
    for (const stdin of [
      antigravityInput('SessionStart', main, 'What is 21+21?'),
      // A subagent's conversation, which no message of the user's went to.
      antigravityInput('SessionStart', subagent, ''),
      antigravityInput('PreInvocation', main, 'What is 21+21?'),
      antigravityInput('Stop', subagent, ''),
      antigravityInput('Stop', main, 'What is 21+21?'),
    ]) {
      expect(await run(['hook'], { stdin })).toEqual({ code: 0, stdout: '', stderr: '' })
    }
    const message = {
      sessionId: 'gamma-session',
      event: 'UserPromptSubmit',
      startedAt: STARTED_AT,
      subagent: false,
      turn: null,
      conversationId: main,
      source: null,
      reason: null,
      folder: null,
    }
    expect(hoot.hookEvents).toEqual([message, message])
  })

  it('reports nothing for any other input, and still succeeds without a word', async () => {
    for (const stdin of [hookInput('Notification'), '', 'not JSON', '[]', 'null', '{}']) {
      expect(await run(['hook'], { stdin })).toEqual({ code: 0, stdout: '', stderr: '' })
    }
    expect(hoot.hookEvents).toEqual([])
    expect(hookEventOf(Buffer.from(hookInput('StopFailure')))).toEqual({
      event: 'StopFailure',
      subagent: false,
      turn: TURN,
      conversationId: SESSION,
      source: null,
      reason: null,
      folder: '/work/gamma',
    })
    expect(hookEventOf(Buffer.from(hookInput('Elicitation', 'a1')))).toEqual({
      event: 'Elicitation',
      subagent: true,
      turn: TURN,
      conversationId: SESSION,
      source: null,
      reason: null,
      folder: '/work/gamma',
    })
    expect(hookEventOf(Buffer.from(hookInput('Stop', '', '')))).toEqual({
      event: 'Stop',
      subagent: false,
      turn: null,
      conversationId: SESSION,
      source: null,
      reason: null,
      folder: '/work/gamma',
    })
    expect(
      hookEventOf(Buffer.from(JSON.stringify({ hook_event_name: 'Stop', prompt_id: 7, cwd: 7 }))),
    ).toEqual({
      event: 'Stop',
      subagent: false,
      turn: null,
      conversationId: null,
      source: null,
      reason: null,
      folder: null,
    })
    expect(hookEventOf(Buffer.from(JSON.stringify({ hook_event_name: 7 })))).toBeNull()
  })

  it('reads the model a session picked, with /model in Claude Code or /models in OpenCode', () => {
    const none = { subagent: false, turn: null, source: null, reason: null, folder: null }
    expect(
      hookEventOf(
        Buffer.from(
          JSON.stringify({
            hook_event_name: 'PostModelSwitch',
            session_id: 'c1',
            from_model: 'deepseek-flash',
            to_model: 'claude-sonnet-5-5',
            requested_model: 'sonnet',
          }),
        ),
      ),
    ).toEqual({ ...none, event: 'PostModelSwitch', conversationId: 'c1', model: 'sonnet' })
    // Hoot adds no hook before `/model`.
    expect(
      hookEventOf(
        Buffer.from(JSON.stringify({ hook_event_name: 'PreModelSwitch', session_id: 'c1' })),
      ),
    ).toBeNull()
    expect(
      hookEventOf(
        Buffer.from(
          JSON.stringify({
            hook_event_name: 'ModelSelected',
            session_id: 'ses_1',
            provider_id: 'hoot-p1',
            model_id: 'kimi-k3.1-pro',
          }),
        ),
      ),
    ).toEqual({
      ...none,
      event: 'ModelSelected',
      conversationId: 'ses_1',
      provider: 'hoot-p1',
      model: 'kimi-k3.1-pro',
    })
  })

  it('reports the kinds of the background tasks Claude Code still runs as a turn ends', async () => {
    const shell = {
      id: 'bybgoe2wu',
      type: 'shell',
      status: 'running',
      description: 'Sleep in the background',
      command: 'sleep 600',
    }
    const monitor = { id: 'b1qsa7m6r', type: 'monitor', status: 'running', description: 'Logs' }
    for (const stdin of [stopInput([shell, monitor, { ...shell, id: 'b2' }]), stopInput([])]) {
      expect(await run(['hook'], { stdin })).toEqual({ code: 0, stdout: '', stderr: '' })
    }
    expect(hoot.hookEvents).toEqual([
      { ...reported('gamma-session', 'Stop'), backgroundTasks: ['shell', 'monitor'] },
      reported('gamma-session', 'Stop'),
    ])
  })

  it('names background tasks only for a Stop whose input lists tasks that each name their kind', () => {
    expect(
      withTasks('Stop', [{ id: 'a1', type: 'subagent', agent_type: 'Explore' }]),
    ).toMatchObject({
      backgroundTasks: ['subagent'],
    })
    for (const tasks of [
      undefined,
      null,
      'shell',
      {},
      [{ id: 'b1' }],
      [{ type: '' }],
      [{ type: 7 }],
      [null],
      [{ type: 'shell' }, 'shell'],
      [{ type: 'x'.repeat(101) }],
      Array.from({ length: 101 }, (_, n) => ({ type: `kind-${n}` })),
    ]) {
      expect(withTasks('Stop', tasks)).not.toHaveProperty('backgroundTasks')
    }
    expect(withTasks('UserPromptSubmit', [{ type: 'shell' }])).not.toHaveProperty('backgroundTasks')
  })

  it('reads the model each message of Codex goes to, which Claude Code does not tell', () => {
    const none = { turn: null, source: null, reason: null, folder: null }
    expect(codexPrompt({ model: 'deepseek-v4-flash' })).toEqual({
      ...none,
      event: 'UserPromptSubmit',
      subagent: false,
      conversationId: 't1',
      model: 'deepseek-v4-flash',
    })
    // A subagent's, which runs a model of its own, says so.
    expect(codexPrompt({ model: 'deepseek-v4-flash', agent_id: 'a1' })).toMatchObject({
      subagent: true,
      model: 'deepseek-v4-flash',
    })
    expect(codexPrompt({})).not.toHaveProperty('model')
    expect(codexPrompt({ model: '' })).not.toHaveProperty('model')
  })

  it('succeeds without a word when it cannot report, so that Claude Code goes on as it would', async () => {
    expect(await run(['hook'], { session: 'closed-session', stdin: hookInput('Stop') })).toEqual({
      code: 0,
      stdout: '',
      stderr: '',
    })
    let output = ''
    const code = await runHoot(['hook'], {
      env: {},
      write: (text) => (output += text),
      writeError: (text) => (output += text),
      readStdin: async () => Buffer.from(hookInput('Stop')),
      readFile: async () => new Uint8Array(),
      startedAt: STARTED_AT,
    })
    expect({ code, output }).toEqual({ code: 0, output: '' })
    await hoot.server.stop()
    expect(await run(['hook'], { stdin: hookInput('Stop') })).toEqual({
      code: 0,
      stdout: '',
      stderr: '',
    })
    expect(hoot.hookEvents).toEqual([])
  })

  it('is left out of the help', async () => {
    const { stdout } = await run(['--help'])
    expect(stdout).not.toMatch(/\bhook\b/)
  })
})

describe('hoot --help and hoot issue --help', () => {
  it('together name the commands, their arguments and options, the names of statuses and priorities, and the defaults', async () => {
    const top = await run(['--help'])
    const issue = await run(['issue', '--help'])
    expect(top.code).toBe(0)
    expect(issue.code).toBe(0)
    // As one line: the help wraps to the width of the terminal.
    const help = `${top.stdout}${issue.stdout}`.replace(/\s+/g, ' ')
    for (const text of [
      'view',
      'list',
      'create',
      '<issue>',
      '#12',
      '--all',
      '--status <name>',
      '--title <title>',
      '--description <text>',
      '--description-file <file>',
      '--priority <name>',
      '--json',
      '"todo", "in-progress", "done", "canceled"',
      '"none", "urgent", "high", "medium", "low"',
      'default: "todo"',
      'default: "none"',
    ]) {
      expect(help).toContain(text)
    }
    expect(`${top.stdout}${issue.stdout}`).not.toMatch(/step|label|parent|sub-issue|block/i)
  })

  it('shows the help of a command', async () => {
    const { code, stdout } = await run(['issue', 'create', '--help'])
    expect(code).toBe(0)
    expect(stdout).toContain('Usage: hoot issue create [options]')
  })

  it('names the session command, and no label or step command', async () => {
    const top = await run(['--help'])
    const session = await run(['session', '--help'])
    expect(session.code).toBe(0)
    const all = `${top.stdout}${session.stdout}`
    const help = all.replace(/\s+/g, ' ')
    for (const text of [
      'hoot session --help',
      'Usage: hoot session start [options] <issue>',
      '--prompt-file <file>',
    ]) {
      expect(help).toContain(text)
    }
    expect(all).not.toMatch(/label|step|workflow/i)
  })
})

describe('hoot browser', () => {
  it("prints the page's address and title, asking for the session's page", async () => {
    expect(await run(['browser', 'url'])).toEqual({
      code: 0,
      stdout: 'http://localhost:5173/\nGamma\n',
      stderr: '',
    })
    await run(['browser', 'url'], { session: 'hotel-session' })
    expect(hoot.browserCalls).toEqual([
      { call: 'page', sessionId: 'gamma-session', args: [] },
      { call: 'page', sessionId: 'hotel-session', args: [] },
    ])
  })

  it('says why a page could not be opened, which error status it has, and that it loads', async () => {
    const answers: Array<[Partial<typeof TEST_PAGE>, string]> = [
      [{ title: '' }, 'http://localhost:5173/\n'],
      [
        { failure: 'ERR_CONNECTION_REFUSED', title: '' },
        'http://localhost:5173/\nIt could not be opened: ERR_CONNECTION_REFUSED\n',
      ],
      [
        { status: '404 Not Found' },
        'http://localhost:5173/\nGamma\nThe server answered 404 Not Found.\n',
      ],
      [{ loading: true }, 'http://localhost:5173/\nGamma\nIt is still loading.\n'],
    ]
    for (const [changes, printed] of answers) {
      hoot.setBrowser({ page: async () => ({ ok: true, page: { ...TEST_PAGE, ...changes } }) })
      expect(await run(['browser', 'url'])).toEqual({ code: 0, stdout: printed, stderr: '' })
    }
  })

  it('opens a page at the address given, as the address bar takes it', async () => {
    for (const [given, url] of [
      ['http://localhost:5173/settings', 'http://localhost:5173/settings'],
      ['localhost:3000', 'http://localhost:3000/'],
      ['127.0.0.1:8080/admin', 'http://127.0.0.1:8080/admin'],
      ['https://app.localhost:8443', 'https://app.localhost:8443/'],
    ]) {
      expect(await run(['browser', 'open', given!])).toEqual({
        code: 0,
        stdout: `${url}\nGamma\n`,
        stderr: '',
      })
    }
    expect(hoot.browserCalls.map(({ call, args }) => [call, ...args])).toEqual([
      ['open', 'http://localhost:5173/settings'],
      ['open', 'http://localhost:3000/'],
      ['open', 'http://127.0.0.1:8080/admin'],
      ['open', 'https://app.localhost:8443/'],
    ])
  })

  it('opens an HTML file, by its path from the folder it runs in or by its address', async () => {
    const report = pathToFileURL(path.resolve('report.html')).href
    for (const [given, url] of [
      ['report.html', report],
      ['./report.html', report],
      [path.resolve('report.html'), report],
      [`${report}?tab=1`, `${report}?tab=1`],
      ['docs/My Page.HTM', pathToFileURL(path.resolve('docs', 'My Page.HTM')).href],
    ]) {
      expect(await run(['browser', 'open', given!])).toEqual({
        code: 0,
        stdout: `${url}\nGamma\n`,
        stderr: '',
      })
    }
  })

  it('opens nothing at what is neither a web address nor an HTML file', async () => {
    for (const given of [
      'ftp://example.com',
      'two words',
      'file:///etc/hosts',
      './notes.txt',
      'ftp://example.com/a.html',
      '',
    ]) {
      const { code, stderr } = await run(['browser', 'open', given])
      expect(code).toBe(1)
      expect(stderr).toBe(
        `error: "${given}" is neither a web address, such as http://localhost:5173, nor an HTML ` +
          'file.\n',
      )
    }
    expect(hoot.browserCalls).toEqual([])
  })

  it('opens no page of another computer', async () => {
    for (const [given, url] of [
      ['https://example.com', 'https://example.com/'],
      ['https://example.com/a.html', 'https://example.com/a.html'],
      ['192.168.1.20:5173', 'http://192.168.1.20:5173/'],
    ]) {
      const { code, stderr } = await run(['browser', 'open', given!])
      expect(code).toBe(1)
      expect(stderr).toBe(
        `error: ${url} is not on this computer: hoot opens only pages served on it, such as ` +
          'http://localhost:5173, and HTML files.\n',
      )
    }
    expect(hoot.browserCalls).toEqual([])
  })

  it('fails when the page it opens or reloads could not be opened', async () => {
    const failed = { ...TEST_PAGE, title: '', failure: 'ERR_CONNECTION_REFUSED' }
    hoot.setBrowser({
      open: async () => ({ ok: true, page: failed }),
      reload: async () => ({ ok: true, page: failed }),
    })
    for (const args of [['open', 'localhost:5173'], ['reload']]) {
      expect(await run(['browser', ...args])).toEqual({
        code: 1,
        stdout: '',
        stderr: 'error: http://localhost:5173/ could not be opened: ERR_CONNECTION_REFUSED\n',
      })
    }
  })

  it('reloads the page, and prints it once it has loaded', async () => {
    expect(await run(['browser', 'reload'])).toEqual({
      code: 0,
      stdout: 'http://localhost:5173/\nGamma\n',
      stderr: '',
    })
    expect(hoot.browserCalls).toEqual([{ call: 'reload', sessionId: 'gamma-session', args: [] }])
  })

  it("prints the path of the page's picture", async () => {
    expect(await run(['browser', 'screenshot'])).toEqual({
      code: 0,
      stdout: '/work/gamma-session/.hoot/tmp/media/browser-1.png\n',
      stderr: '',
    })
  })

  it('prints what the page logged: level, times, where, then the message, indented', async () => {
    hoot.setBrowser({
      console: async () => ({
        ok: true,
        earlier: 3,
        messages: [
          {
            level: 'error',
            text: "Uncaught TypeError: Cannot read properties of undefined (reading 'map')",
            source: 'http://localhost:5173/src/App.tsx:12',
            count: 1,
          },
          {
            level: 'warning',
            text: 'Each child in a list should have a unique "key" prop.\n\nCheck `List`.',
            source: 'http://localhost:5173/node_modules/.vite/deps/react-dom.js:2112',
            count: 4,
          },
          {
            level: 'error',
            text: 'Failed to load resource: the server responded with a status of 404 (Not Found)',
            source: 'http://localhost:5173/logo.svg',
            count: 1,
          },
          { level: 'info', text: 'ready', source: null, count: 1 },
        ],
      }),
    })
    expect(await run(['browser', 'console'])).toEqual({
      code: 0,
      stdout: [
        '3 earlier messages are left out.',
        'error  http://localhost:5173/src/App.tsx:12',
        "  Uncaught TypeError: Cannot read properties of undefined (reading 'map')",
        'warning (4 times)  http://localhost:5173/node_modules/.vite/deps/react-dom.js:2112',
        '  Each child in a list should have a unique "key" prop.',
        '',
        '  Check `List`.',
        'error  http://localhost:5173/logo.svg',
        '  Failed to load resource: the server responded with a status of 404 (Not Found)',
        'info',
        '  ready',
        '',
      ].join('\n'),
      stderr: '',
    })
  })

  it('says when the page logged nothing, and asks for every level with --all', async () => {
    expect((await run(['browser', 'console'])).stdout).toBe(
      'The page logged no errors or warnings since it loaded.\n',
    )
    expect((await run(['browser', 'console', '--all'])).stdout).toBe(
      'The page logged nothing since it loaded.\n',
    )
    expect(hoot.browserCalls.map(({ call, args }) => [call, ...args])).toEqual([
      ['console', false],
      ['console', true],
    ])
  })

  it("prints the page's text safe for a terminal", async () => {
    hoot.setBrowser({
      page: async () => ({
        ok: true,
        page: { ...TEST_PAGE, title: 'Evil\u001b]0;owned\u0007\r\nTitle' },
      }),
      console: async () => ({
        ok: true,
        earlier: 0,
        messages: [{ level: 'error', text: 'a\u001b[2Jb\r\nc\u0000', source: 'x\ny', count: 1 }],
      }),
    })
    expect((await run(['browser', 'url'])).stdout).toBe(
      'http://localhost:5173/\nEvil\u241b]0;owned Title\n',
    )
    expect((await run(['browser', 'console'])).stdout).toBe('error  x y\n  a\u241b[2Jb\n  c\n')
  })

  it("passes on why Hoot could not find the session's page", async () => {
    hoot.setBrowser({
      screenshot: async () => ({ ok: false, message: 'No page is open beside this session.' }),
    })
    expect(await run(['browser', 'screenshot'])).toEqual({
      code: 1,
      stdout: '',
      stderr: 'error: No page is open beside this session.\n',
    })
  })

  it('works only for a session Hoot runs', async () => {
    const { code, stderr } = await run(['browser', 'url'], { session: 'closed-session' })
    expect(code).toBe(1)
    expect(stderr).toBe(
      'error: This session is not open in Hoot: it has been closed, or Hoot has started again since.\n',
    )
    expect(hoot.browserCalls).toEqual([])
  })

  it('names its commands in its help, and in hoot --help', async () => {
    const top = await run(['--help'])
    const browser = await run(['browser', '--help'])
    expect(browser.code).toBe(0)
    const help = `${top.stdout}${browser.stdout}`.replace(/\s+/g, ' ')
    for (const text of [
      'hoot browser --help',
      'Usage: hoot browser open [options] <url>',
      'Usage: hoot browser url [options]',
      'Usage: hoot browser reload [options]',
      'Usage: hoot browser screenshot [options]',
      'Usage: hoot browser console [options]',
      '--all',
    ]) {
      expect(help).toContain(text)
    }
  })
})

describe('what hoot cannot do', () => {
  it('refuses commands and options it does not know', async () => {
    for (const args of [
      ['issue', 'frobnicate'],
      ['issue', 'list', '--bogus'],
      ['frobnicate'],
      ['issue', 'list', 'extra'],
      ['issue', 'view'],
      ['issue', 'edit', '#1', '--parent', '#2'],
      ['issue', 'create-batch', '#1', '--file', 'issues.json'],
      ['issue', 'create', '--title', 'A', '--label', 'bug'],
      ['label', 'list'],
      ['step', 'report', 'done', '--summary', 'x'],
    ]) {
      const { code, stdout, stderr } = await run(args)
      expect(code).toBe(1)
      expect(stdout).toBe('')
      expect(stderr).toMatch(/^error: /)
    }
  })

  it('says that it works only in the sessions Hoot starts', async () => {
    let stderr = ''
    const code = await runHoot(['issue', 'list'], {
      env: {},
      write: () => {},
      writeError: (text) => (stderr += text),
      readStdin: async () => new Uint8Array(),
      readFile: async () => new Uint8Array(),
      startedAt: STARTED_AT,
    })
    expect(code).toBe(1)
    expect(stderr).toContain('works only in the sessions that Hoot starts')
  })

  it('says that Hoot is not running once it has quit', async () => {
    await hoot.server.stop()
    expect(fs.existsSync(hoot.socket)).toBe(false)
    const { code, stderr } = await run(['issue', 'list'])
    expect(code).toBe(1)
    expect(stderr).toBe(
      'error: Hoot is not running: the Hoot that started this session has quit.\n',
    )
  })

  // Nothing is left on Windows: a named pipe goes with the process that listened on it.
  it.skipIf(process.platform === 'win32')(
    'says that Hoot is not running when nothing listens on the socket it left',
    async () => {
      await hoot.server.stop()
      await leaveSocket(hoot.socket)
      expect(fs.statSync(hoot.socket).isSocket()).toBe(true)
      const { code, stderr } = await run(['issue', 'list'])
      expect(code).toBe(1)
      expect(stderr).toBe(
        'error: Hoot is not running: the Hoot that started this session has quit.\n',
      )
    },
  )

  // The named pipe that Hoot listens on on Windows has no permissions to take away.
  it.skipIf(process.platform === 'win32')(
    'says that a sandbox may have blocked the connection when the system refuses it',
    async () => {
      // As a sandbox does; here the socket's permissions refuse it.
      fs.chmodSync(hoot.socket, 0o000)
      const { code, stderr } = await run(['issue', 'list'])
      fs.chmodSync(hoot.socket, 0o600)
      expect(code).toBe(1)
      expect(stderr).toContain('which a sandbox may have blocked')
      expect(stderr).toContain('Run hoot outside the sandbox.')
    },
  )

  it('passes on why Hoot could not do it', async () => {
    const { code, stderr } = await run(['issue', 'list'], { session: 'closed-session' })
    expect(code).toBe(1)
    expect(stderr).toBe('error: No such session.\n')
  })
})
