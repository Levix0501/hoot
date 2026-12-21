import { describe, expect, it } from 'vitest'
import { stopsAtRest, type HookEventReport } from './hoot-cli'

/** A Stop of Claude Code's main agent, with `fields`. */
const stop = (fields: Partial<HookEventReport> = {}): HookEventReport => ({
  event: 'Stop',
  startedAt: 1_000,
  subagent: false,
  turn: 'turn-1',
  ...fields,
})

describe('stopsAtRest', () => {
  it('tells of a turn after which only commands or monitors run on in the background', () => {
    expect(stopsAtRest(stop({ backgroundTasks: ['shell'] }))).toBe(true)
    expect(stopsAtRest(stop({ backgroundTasks: ['monitor'] }))).toBe(true)
    expect(stopsAtRest(stop({ backgroundTasks: ['shell', 'monitor'] }))).toBe(true)
  })

  it('tells of none after which an agent works on, or a task of a kind it does not know runs', () => {
    expect(stopsAtRest(stop({ backgroundTasks: ['shell', 'subagent'] }))).toBe(false)
    expect(stopsAtRest(stop({ backgroundTasks: ['workflow'] }))).toBe(false)
    expect(stopsAtRest(stop({ backgroundTasks: ['teammate'] }))).toBe(false)
    expect(stopsAtRest(stop({ backgroundTasks: ['cloud session'] }))).toBe(false)
  })

  it('tells of none after which nothing runs, as Claude Code reports that it is done then, nor where the input does not tell', () => {
    expect(stopsAtRest(stop())).toBe(false)
    expect(stopsAtRest(stop({ backgroundTasks: [] }))).toBe(false)
    expect(stopsAtRest(stop({ backgroundTasks: null }))).toBe(false)
  })

  it("tells nothing of other events, nor of a subagent's", () => {
    expect(stopsAtRest(stop({ event: 'UserPromptSubmit', backgroundTasks: ['shell'] }))).toBe(false)
    expect(stopsAtRest(stop({ event: 'StopFailure', backgroundTasks: ['shell'] }))).toBe(false)
    expect(stopsAtRest(stop({ subagent: true, backgroundTasks: ['shell'] }))).toBe(false)
  })
})
