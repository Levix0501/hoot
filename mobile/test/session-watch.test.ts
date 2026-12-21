import { describe, expect, it } from 'vitest'
import type { HookEventReport } from '../../src/shared/hoot-cli'
import { SessionWatch, type KeptSignals, type SessionSignals } from '../src/state/session-watch'

/** A watch of a running Claude Code session the phone does not show, and what its signals change to. */
function watched(kept: KeptSignals | null = null) {
  const changes: SessionSignals[] = []
  const watch = new SessionWatch(
    {
      toolId: 'claude',
      status: () => 'running',
      viewed: () => false,
      changed: (signals) => changes.push(signals),
    },
    kept,
  )
  return { watch, changes }
}

/** The Stop of a turn after which a command runs on in the background, as hoot reports it. */
const atRest = (startedAt: number): HookEventReport => ({
  event: 'Stop',
  startedAt,
  subagent: false,
  turn: 'turn-1',
  backgroundTasks: ['shell'],
})

const working = '\x1b]7501;state=working:app=claude-code\x1b\\'

describe('SessionWatch', () => {
  it('shows Claude Code done once a turn ends at rest, while it still reports that it works', () => {
    const { watch } = watched()
    watch.write(working)
    watch.write('\x1b]7501;state=working:app=claude-code:id=bybgoe2wu\x1b\\')
    watch.write(working)
    expect(watch.signals.programStatus).toBe('working')
    watch.hookEvent(atRest(Date.now()))
    expect(watch.signals).toMatchObject({ programStatus: 'done', unread: true })
    // Its next turn works again.
    watch.write(working)
    expect(watch.signals.programStatus).toBe('working')
  })

  it('goes on from what the computer kept, which a stop from before then does not change', () => {
    const { watch } = watched({
      title: '',
      programStatus: { records: [{ id: null, state: 'working' }], shell: null },
      hookEvents: [atRest(Date.now() - 60_000)],
    })
    expect(watch.signals.programStatus).toBe('working')
  })
})
