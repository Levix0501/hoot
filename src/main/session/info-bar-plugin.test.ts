// The plugin Hoot gives Claude Code (resources/claude-code-plugin), with
// stand-ins for Claude Code's side of it.
import { describe, expect, it, vi } from 'vitest'
import {
  contextFill,
  INFO_BAR_EFFORT,
  INFO_BAR_FILE,
  type register as Register,
} from '../../../resources/claude-code-plugin/hooks/info-bar'
import { HOOT_ENV } from '../../shared/hoot-cli'
import { parseInfoBarReport, type InfoBarReport } from '../../shared/info-bar'

describe('contextFill', () => {
  it('counts against the window the breakdown measures against, else against the whole window', () => {
    const context = { tokens: 135_700, percent: 14, window: 1_000_000 }
    const breakdown = { percentage: 34, maxTokens: 400_000 }
    expect(contextFill({ context: { ...context, breakdown } })).toEqual({
      percent: 34,
      tokens: 135_700,
      window: 400_000,
    })
    expect(contextFill({ context })).toEqual(context)
    expect(contextFill({ context: { tokens: 135_700, percent: 14 } })?.window).toBeNull()
  })

  it('tells nothing before the live window’s first answer', () => {
    expect(contextFill({ context: { breakdown: { percentage: 5 } } })).toBeNull()
    expect(contextFill({})).toBeNull()
  })
})

it('reads the variables Hoot names the file and the effort level in', () => {
  expect(INFO_BAR_FILE).toBe(HOOT_ENV.infoBarFile)
  expect(INFO_BAR_EFFORT).toBe(HOOT_ENV.infoBarEffort)
})

/** A stand-in for Claude Code running the plugin in a session, with the plugin freshly loaded. */
async function session(env: Record<string, string>) {
  vi.resetModules()
  const plugin = await import('../../../resources/claude-code-plugin/hooks/info-bar')
  const hooks = new Map<string, (...args: unknown[]) => unknown>()
  const register: typeof Register = plugin.register
  register(((event: string, hook: (...args: unknown[]) => unknown) => {
    hooks.set(event, hook)
  }) as Parameters<typeof Register>[0])
  const writes: Array<{ path: string; report: InfoBarReport }> = []
  let usage: unknown = {
    context: {
      tokens: 1_000,
      percent: 10,
      breakdown: { percentage: 26, maxTokens: 4_000, modelLabel: 'Opus 5.5' },
    },
  }
  const $ = {
    env: { get: async (name: string) => env[name] },
    fs: {
      write: async (path: string, text: string) => {
        writes.push({ path, report: JSON.parse(text) as InfoBarReport })
      },
    },
    session: { model: async () => 'claude-opus-5-5', usage: async () => usage },
  }
  const hook = (event: string) => {
    const found = hooks.get(event)
    if (found === undefined) throw new Error(`No hook for ${event}`)
    return found
  }
  return {
    hooks,
    writes,
    last: () => writes.at(-1)?.report,
    setUsage: (next: unknown) => {
      usage = next
    },
    start: () => hook('session.start')($, {}, async () => 'started'),
    measure: () => hook('session.measure')($, {}, async () => 'measured'),
    async step(event: Record<string, unknown>) {
      const stream = hook('turn.step')($, event, async function* () {
        yield 'chunk'
        return 'stepped'
      }) as AsyncGenerator<unknown, unknown>
      const chunks: unknown[] = []
      let next = await stream.next()
      while (next.done !== true) {
        chunks.push(next.value)
        next = await stream.next()
      }
      return { chunks, result: next.value }
    },
  }
}

describe("the plugin's hooks", () => {
  it('hooks only events every Claude Code Hoot runs has', async () => {
    const claude = await session({})
    expect([...claude.hooks.keys()].toSorted()).toEqual([
      'session.measure',
      'session.start',
      'turn.step',
    ])
  })

  it('does nothing in a session Hoot did not start', async () => {
    const claude = await session({})
    expect(await claude.start()).toBe('started')
    expect(await claude.step({ model: 'x', effort: 'high' })).toEqual({
      chunks: ['chunk'],
      result: 'stepped',
    })
    expect(await claude.measure()).toBe('measured')
    expect(claude.writes).toEqual([])
  })

  it('writes the model, the effort level and the context as they change', async () => {
    const claude = await session({ HOOT_INFO_BAR_FILE: '/hoot/s.info-bar.json' })
    await claude.start()
    expect(claude.writes.map((write) => write.path)).toEqual(['/hoot/s.info-bar.json'])
    expect(claude.last()).toEqual({
      model: 'claude-opus-5-5',
      modelLabel: 'Opus 5.5',
      effort: null,
      context: { percent: 26, tokens: 1_000, window: 4_000 },
    })
    // Each request reads the context as far as the conversation went.
    claude.setUsage({
      context: {
        tokens: 2_000,
        percent: 20,
        breakdown: { percentage: 31, maxTokens: 6_500, modelLabel: 'Opus 5.5' },
      },
    })
    expect(await claude.step({ model: 'claude-opus-5-5', effort: 'xhigh' })).toEqual({
      chunks: ['chunk'],
      result: 'stepped',
    })
    expect(claude.last()).toMatchObject({
      effort: 'xhigh',
      context: { percent: 31, tokens: 2_000, window: 6_500 },
    })
    // A subagent's request changes nothing.
    const writes = claude.writes.length
    await claude.step({ model: 'claude-haiku-5-5', effort: 'low', agentId: 'a1' })
    expect(claude.writes).toHaveLength(writes)
    // Nor does a measurement that finds nothing new.
    await claude.measure()
    expect(claude.writes).toHaveLength(writes)
  })

  it('tells the effort level Hoot started the session at until a request tells the one sent', async () => {
    const claude = await session({
      HOOT_INFO_BAR_FILE: '/hoot/s.json',
      HOOT_INFO_BAR_EFFORT: 'max',
    })
    await claude.start()
    // In the first report already, with the model.
    expect(claude.writes).toHaveLength(1)
    expect(claude.last()).toMatchObject({ model: 'claude-opus-5-5', effort: 'max' })
    await claude.step({ model: 'claude-opus-5-5', effort: 'high' })
    expect(claude.last()?.effort).toBe('high')
    // Once a request told it, a session that starts over keeps it.
    await claude.start()
    expect(claude.last()?.effort).toBe('high')
    // A model that takes no effort level is sent none.
    await claude.step({ model: 'claude-haiku-4-5' })
    expect(claude.last()?.effort).toBeNull()
  })

  it('takes the effort level Hoot started the session at whichever hook reports first', async () => {
    const claude = await session({
      HOOT_INFO_BAR_FILE: '/hoot/s.json',
      HOOT_INFO_BAR_EFFORT: 'xhigh',
    })
    await claude.measure()
    expect(claude.writes.map((write) => write.report.effort)).toEqual(['xhigh'])
  })

  it('tells no effort level before the first request where Hoot picked none, or Claude Code takes another', async () => {
    const none = await session({ HOOT_INFO_BAR_FILE: '/hoot/s.json' })
    await none.start()
    expect(none.last()?.effort).toBeNull()
    const forced = await session({
      HOOT_INFO_BAR_FILE: '/hoot/s.json',
      HOOT_INFO_BAR_EFFORT: 'max',
      CLAUDE_CODE_EFFORT_LEVEL: 'low',
    })
    await forced.start()
    expect(forced.last()?.effort).toBeNull()
  })

  it('tells no context once the conversation starts over, until its first answer', async () => {
    const claude = await session({ HOOT_INFO_BAR_FILE: '/hoot/s.json' })
    claude.setUsage({ context: { tokens: 500, percent: 10, window: 5_000 } })
    await claude.start()
    expect(claude.last()).toMatchObject({
      modelLabel: null,
      context: { percent: 10, tokens: 500, window: 5_000 },
    })
    claude.setUsage({ context: { percent: 0 } })
    await claude.measure()
    expect(claude.last()?.context).toBeNull()
  })

  it('writes a report Hoot takes as it is', async () => {
    const claude = await session({ HOOT_INFO_BAR_FILE: '/hoot/s.json' })
    await claude.step({ effort: 'high' })
    const report = claude.last()
    expect(report).toBeDefined()
    expect(parseInfoBarReport(JSON.parse(JSON.stringify(report)))).toEqual(report)
  })
})
