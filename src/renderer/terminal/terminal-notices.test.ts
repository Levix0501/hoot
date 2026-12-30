import { Terminal } from '@xterm/xterm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatViewNotice, ChatViewTool, PlanMode } from '../../shared/chat-view'
import { watchNotices, type TerminalNotices } from './terminal-notices'

const COLUMNS = 80
const ROWS = 24

/** How what comes after `{name}` is drawn; the agents' dark themes have these colors. */
const STYLES: Record<string, string> = {
  plain: '0',
  grey: '0;38;2;168;168;168',
  dim: '0;2',
  yellow: '0;38;2;255;193;7',
  red: '0;38;2;255;107;128',
  orange: '0;38;2;215;119;87',
  green: '0;38;2;78;186;101',
  blue: '0;38;2;118;153;254',
  // By number, as an agent that keeps to the terminal's own colors has them.
  yellow3: '0;33',
  red1: '0;31',
  yellow220: '0;38;5;220',
  user: '0;48;2;55;55;55',
  pill: '0;48;2;58;58;58',
}

/** A row as an agent writes it; what the user wrote is on a background that goes to the end of it. */
function drawn(row: string): string {
  const styled = row.replaceAll(/\{(\w+)\}/g, (_, name: string) => `\x1b[${STYLES[name]}m`)
  return `\x1b[0m${styled}${row.startsWith('{user}') ? '\x1b[K' : ''}`
}

/** A screen with `top` at its top, and `bottom` at its end. */
const screen = (top: string[], bottom: string[] = []): string[] => [
  ...top,
  ...Array<string>(ROWS - top.length - bottom.length).fill(''),
  ...bottom,
]

/** A notice, as `yellow` or `red` shows it. */
const notice = (level: ChatViewNotice['level'], text: string, detail = ''): ChatViewNotice => ({
  level,
  text,
  detail,
})

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

/** A terminal in which an agent of `tool` runs, and what its chat is told. */
function startTerminal(tool: ChatViewTool) {
  const terminal = new Terminal({ allowProposedApi: true, cols: COLUMNS, rows: ROWS })
  const told: TerminalNotices[] = []
  const written: number[] = []
  const offered: PlanMode[][] = []
  const watch = watchNotices(
    terminal,
    (notices) => told.push(notices),
    (tokens) => written.push(tokens),
    (modes) => offered.push(modes),
  )
  const write = async (data: string) => {
    terminal.write(data)
    await vi.advanceTimersByTimeAsync(1_000)
  }
  watch.follow(tool)
  return {
    told,
    written,
    offered,
    watch,
    write,
    /** Draws all of the screen, as an agent does that has it to itself. */
    draw: (rows: string[]) =>
      write(
        `\x1b[?1049h${rows.map((row, y) => `\x1b[${y + 1};1H\x1b[0m\x1b[2K${drawn(row)}`).join('')}`,
      ),
    /** Writes rows after those there are, which scroll out at the top. */
    print: (rows: string[]) => write(rows.map((row) => `${drawn(row)}\r\n`).join('')),
  }
}

/** A message of the user's, in Claude Code. */
const message = (text: string) => `{user}❯ ${text}`

describe('of Claude Code', () => {
  const LOGO = [
    '',
    '{orange} ▐▛███▛█   {plain}Claude Code {grey}v2.1.357',
    '{orange}▝▜██████▀  {grey}Opus 5.6 · Claude subscription',
    '{orange} ▝▝   ▝▝   {grey}/work/project',
    '',
  ]
  const LINE = `{grey}${'─'.repeat(COLUMNS)}`
  const HINTS = '  {grey}? for shortcuts'
  const BOX = [LINE, '❯ ', LINE, HINTS]
  /** What it asks as it is to go by its plan, with these ways to answer. */
  const asks = (...ways: string[]) => [
    ' {blue}Ready to code?',
    '',
    ' {dim}1. Yes, as the plan says',
    LINE,
    ' Would you like to proceed?',
    '',
    ...ways.map((way, at) => `${at === 0 ? ' {blue}❯ ' : '   '}{dim}${at + 1}. {plain}${way}`),
  ]

  it('has what it warned of as it started, each as one text', async () => {
    const { draw, told } = startTerminal('claude')
    const both = [
      '{yellow}⚠ Both ANTHROPIC_AUTH_TOKEN and ANTHROPIC_API_KEY set',
      '  {grey}· to use the token: unset the key',
      '  {grey}· to use the key: unset the token',
    ]
    await draw(
      screen(
        [
          ...LOGO,
          '{yellow}⚠ Agent descriptions are over the 15.0k-token limit (~19.1k tokens) {grey}· ask',
          '  Claude to trim agent descriptions in .claude/agents/',
          '',
          ...both,
          '{green}⏺ {plain}⚠ is what the agent wrote.',
        ],
        BOX,
      ),
    )
    const began = [
      notice(
        'warning',
        'Agent descriptions are over the 15.0k-token limit (~19.1k tokens)',
        ' · ask Claude to trim agent descriptions in .claude/agents/',
      ),
      notice(
        'warning',
        'Both ANTHROPIC_AUTH_TOKEN and ANTHROPIC_API_KEY set',
        '\n· to use the token: unset the key\n· to use the key: unset the token',
      ),
    ]
    expect(told).toEqual([{ began, now: [], said: null }])
    // Its start scrolls out of a screen that it has to itself.
    await draw(screen(['  Claude to trim agent descriptions', '', ...both, message('Go')], BOX))
    expect(told).toHaveLength(1)
  })

  it('tells what is yellow or red by its color, in whichever shade', async () => {
    const { draw, told } = startTerminal('claude')
    const rows = ['yellow', 'red', 'orange', 'green', 'blue', 'grey', 'yellow3', 'red1']
    const lines = [...rows, 'yellow220', 'plain'].map((name) => `{${name}}∷ It is ${name}`)
    await draw(screen([message('hello'), ...lines], BOX))
    expect(told[0]!.said).toEqual([
      notice('warning', 'It is yellow'),
      notice('error', 'It is red'),
      notice('warning', 'It is yellow3'),
      notice('error', 'It is red1'),
      notice('warning', 'It is yellow220'),
    ])
  })

  it('has what it warns of in the conversation, once for each message of the user', async () => {
    const { draw, told } = startTerminal('claude')
    const failed = ['  {grey}⎿  {red}Stop hook failed', '     {grey}exit code 1']
    const turn = [
      message('Go'),
      '',
      '{red}∷ {plain}API Error: The API is at capacity, which is usually only temporary. Try',
      '  again in a moment.',
      '{grey}∷ Ran 1 stop hook',
      ...failed,
      '{grey}  ⎿  You are asked to look at this hook',
    ]
    const stop = notice('error', 'Stop hook failed', '\nexit code 1')
    const error =
      'API Error: The API is at capacity, which is usually only temporary. Try again in a moment.'
    await draw(screen([...LOGO, ...turn], BOX))
    expect(told).toEqual([{ began: [], now: [], said: [notice('error', error), stop] }])

    // Those stay in sight above what the user writes next, in which the same goes wrong again.
    await draw(screen([...turn, message('Again')], BOX))
    expect(told.at(-1)!.said).toEqual([])
    await draw(screen([...turn, message('Again'), ...failed], BOX))
    expect(told.at(-1)!.said).toEqual([stop])
    expect(told).toHaveLength(3)

    // What comes before a message the user sent meanwhile is news all the same.
    const other = ['  {grey}⎿  {red}PreToolUse:Bash hook failed']
    await draw(screen([message('Again'), ...failed, ...other, message('And this')], BOX))
    expect(told.at(-1)!.said).toEqual([notice('error', 'PreToolUse:Bash hook failed')])
  })

  it('has the same again of the next turn, whose message is out of sight as it ends', async () => {
    const { draw, told } = startTerminal('claude')
    const failed = '  {grey}⎿  {red}Stop hook failed'
    const said = [notice('error', 'Stop hook failed')]
    await draw(screen([message('Go'), '⏺ A short answer.', failed], BOX))
    expect(told.map((all) => all.said)).toEqual([said])
    const long = [...Array<string>(16).fill('  text'), '  The end of a long one.', failed]
    await draw(screen(long, BOX))
    expect(told.map((all) => all.said)).toEqual([said, said])

    // The same is still there in a smaller part of it, also where it is the first in sight.
    await draw(screen([...long.slice(8), '⏺ More of it'], BOX))
    await draw(screen([failed, '⏺ More of it'], BOX))
    expect(told).toHaveLength(2)
  })

  it('leaves what is said in the conversation as it was while it is scrolled up', async () => {
    const { draw, told } = startTerminal('claude')
    const failed = '  {grey}⎿  {red}Stop hook failed'
    await draw(screen([message('One'), failed, message('Two')], BOX))
    expect(told).toEqual([])
    const pill = `${' '.repeat(28)}{pill} Jump to bottom (click) ↓ `
    await draw(screen([message('One'), failed, 'More of it'], [pill, ...BOX]))
    expect(told).toEqual([])
  })

  it('has what holds beside its input box, for as long as it does', async () => {
    const { draw, told } = startTerminal('claude')
    const low = 'Context low (1% remaining)'
    await draw(
      screen(
        [message('Go')],
        [
          `${' '.repeat(COLUMNS - 2 - low.length)}{red}${low}`,
          LINE,
          '❯ ',
          LINE,
          '  {yellow}⚠ Transcript writes are failing {grey}· recent messages may not be saved for',
          '    {grey}resume',
          // The mode, in red as well.
          '  {red}⏵⏵ bypass permissions on {grey}(shift+tab to cycle)',
        ],
      ),
    )
    const writes = notice(
      'warning',
      'Transcript writes are failing',
      ' · recent messages may not be saved for resume',
    )
    expect(told).toEqual([{ began: [], now: [notice('error', low), writes], said: null }])
    await draw(screen([message('Go')], BOX))
    expect(told.at(-1)).toEqual({ began: [], now: [], said: null })
  })

  it('says what is wrong while it tries a request again, not that nothing came for long', async () => {
    const { draw, told } = startTerminal('claude')
    await draw(
      screen([message('Go'), '{red}✻ API error {grey}· retrying in 1s · attempt 1/10'], BOX),
    )
    const now = [notice('error', 'API error', ' · retrying in 1s · attempt 1/10')]
    expect(told).toEqual([{ began: [], now, said: null }])
    await draw(screen([message('Go'), '{red}✽ Churning… {grey}(2m 10s · ↓ 12 tokens)'], BOX))
    expect(told.at(-1)!.now).toEqual([])
  })

  it('has how much the model wrote from its spinner, each time that is another number', async () => {
    const { draw, told, written } = startTerminal('claude')
    const says = (spinner: string) =>
      draw(screen([message('Go'), '{green}⏺ {plain}I wrote ↓ 9 tokens', spinner], BOX))
    await says('{orange}✻ Baking… {grey}(0s · thinking)')
    expect(written).toEqual([])
    await says('{orange}✶ Baking… {grey}(4s · ↓ 650 tokens · thinking)')
    await says('{orange}✳ Baking… {grey}(9s · ↓ 1.0k tokens)')
    await says('{orange}✳ Baking… {grey}(1m 3s · ↓ 3.1k tokens)')
    await says('{orange}✢ Baking… {grey}(1m 4s · ↑ 3.1k tokens · thought for 9s)')
    await says('')
    await says('{red}✻ Baking… {grey}(2s · ↓ 12 tokens · thinking)')
    // From a thousand on it rounds them: that is the least they can be.
    expect(written).toEqual([650, 1_000, 3_050, 12])
    expect(told).toEqual([])
  })

  it('has the modes it has the user pick from to go by its plan in, for as long as it asks', async () => {
    const { draw, offered } = startTerminal('claude')
    const manually = 'Yes, manually approve edits'
    const change = 'Tell Claude what to change'
    await draw(screen(asks('Yes, and use auto mode', manually, change)))
    await draw(screen(asks('Yes, and use auto mode', manually, 'Smaller steps')))
    expect(offered).toEqual([['auto', 'default']])
    await draw(screen([...LOGO, message('Go')], BOX))
    await draw(screen(asks('Yes, and bypass permissions', 'Yes, auto-accept edits', manually)))
    expect(offered.slice(1)).toEqual([[], ['bypassPermissions', 'acceptEdits', 'default']])
  })

  it('takes nothing of what it asks for a warning', async () => {
    const { draw, told } = startTerminal('claude')
    const asked = [LINE, '  {red}Delete everything?', '  {yellow}1. Yes', '  2. No', LINE]
    await draw(screen([message('Go')], [...asked, '  {yellow}⚠ It cannot be undone']))
    expect(told).toEqual([])
  })

  it('goes on from what it read in a terminal that keeps what scrolled out', async () => {
    const { print, told, watch } = startTerminal('claude')
    // Of the shell it was started in.
    await print(['{yellow}⚠ npm is out of date', ...LOGO, '{yellow}⚠ Prompt caching off'])
    const began = [notice('warning', 'Prompt caching off')]
    expect(told).toEqual([{ began, now: [], said: null }])
    await print([message('Go'), '{red}∷ {plain}It failed', ...Array<string>(60).fill('text')])
    expect(told.at(-1)).toEqual({ began, now: [], said: [notice('error', 'It failed')] })
    await print([...Array<string>(60).fill('text'), message('Go on')])
    expect(told.at(-1)).toEqual({ began, now: [], said: [] })

    // Another begins in the same terminal.
    watch.follow(null)
    watch.follow('claude')
    await print([...LOGO, '{yellow}⚠ Safe mode'])
    expect(told.at(-1)).toEqual({ began: [notice('warning', 'Safe mode')], now: [], said: null })
    watch.stop()
    await print(['{red}∷ {plain}It failed'])
    expect(told).toHaveLength(4)
  })
})

describe('of Pi', () => {
  const HEAD = [
    '',
    ' {red}▀▀█  {dim}v1.12.0',
    ' {blue}█▀ {yellow}█ {dim}escape interrupt · / commands',
    '',
    '{yellow3}[Extensions]',
    '{dim}  hoot.ts',
    '',
  ]
  const LINE = `{dim}${'─'.repeat(COLUMNS)}`
  const BOX = [LINE, '', LINE, '{dim}/work/project (main)']

  it('has what it lists as wrong with what it loaded, and what it warns of besides', async () => {
    const { draw, told } = startTerminal('pi')
    await draw(
      screen(
        [
          ...HEAD,
          '{yellow3}[Skill warnings]',
          '{yellow3}  "same" collision:',
          '{dim}    ~/agent/skills/two/SKILL.md (skipped)',
          '',
          ' {yellow3}Warning: An extension has a warning for you, which is a long one that does',
          ' {yellow3}not fit on one line.',
          '',
          ' {red1}Error: An extension failed',
          ' {dim}An extension has news',
        ],
        BOX,
      ),
    )
    expect(told).toEqual([
      {
        began: [
          notice(
            'warning',
            'Skill warnings\n  "same" collision:',
            '\n    ~/agent/skills/two/SKILL.md (skipped)',
          ),
          notice(
            'warning',
            'An extension has a warning for you, which is a long one that does not fit on one line.',
          ),
          notice('error', 'An extension failed'),
        ],
        now: [],
        said: null,
      },
    ])
  })

  it('has what it warns of since the last message, not what a tool or the model wrote', async () => {
    const { draw, told } = startTerminal('pi')
    await draw(
      screen(
        [
          ...HEAD,
          '{user} Go',
          ' {dim}Warning: from a command',
          ' Warning: the model says so.',
          ' {yellow3}Warning: The disk is almost full',
        ],
        BOX,
      ),
    )
    expect(told).toEqual([
      { began: [], now: [], said: [notice('warning', 'The disk is almost full')] },
    ])
  })
})

/** A box of so many columns at the right with these lines, over what is there. */
const box = (color: string, columns: number, lines: string[]) =>
  ['', ...lines, ''].map((line) => {
    const words = line.replaceAll(/\{\w+\}/g, '')
    const inside = `${line}{plain}${' '.repeat(columns - 6 - words.length)}`
    const left = '{blue}┃{plain} text'.padEnd(COLUMNS - columns - 2 + '{blue}{plain}'.length)
    return `${left}{${color}}┃  ${inside}  {${color}}┃`
  })

describe('of OpenCode', () => {
  it('has what its boxes say, for as long as they show', async () => {
    const { draw, told } = startTerminal('opencode')
    const failed = box('red', 44, [
      'MCP server failed: gone  {grey}› Open MCPs',
      '',
      'Run /mcps to view details, or see the',
      'log.',
      '',
      '{grey}+2 more',
    ])
    await draw(screen(['', ...failed]))
    const now = [
      notice('error', 'MCP server failed: gone', '\nRun /mcps to view details, or see the log.'),
    ]
    expect(told).toEqual([{ began: [], now, said: null }])
    await draw(screen(['', ...box('yellow', 30, ['Theme not found'])]))
    expect(told.at(-1)!.now).toEqual([notice('warning', 'Theme not found')])
    // One that tells something went well.
    await draw(screen(['', ...box('green', 30, ['Copied'])]))
    expect(told.at(-1)!.now).toEqual([])
  })
})

it('has nothing of an agent that tells what it warns of by itself', async () => {
  const { draw, told } = startTerminal('codex')
  await draw(screen(['{yellow}⚠ 6 warnings · f2 to view', '{red}∷ {plain}It failed']))
  expect(told).toEqual([])
})
