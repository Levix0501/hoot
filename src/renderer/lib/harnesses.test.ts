import { describe, expect, it, vi } from 'vitest'
import type { AgentState } from '../../shared/agents'
import type { ToolsState } from '../../shared/ipc'

vi.mock('../store/app-store', () => ({ useAppStore: () => undefined }))

const { harnessInstalled } = await import('./harnesses')

/** What the detection that runs as Hoot starts found of Codex; nothing before it has ended. */
const found = (available: boolean | null): ToolsState => ({
  detecting: available === null,
  tools: available === null ? [] : [{ id: 'codex', available, path: null, version: null }],
  error: null,
})

/** Codex as its page last found it. */
const codex = (state: Pick<AgentState, 'detected' | 'installation'>) =>
  ({ id: 'codex', ...state }) as AgentState

describe('harnessInstalled', () => {
  it('goes by what was found as Hoot started until its page has looked for it', () => {
    const unknown = codex({ detected: false, installation: null })
    expect(harnessInstalled(unknown, found(null))).toBe(true)
    expect(harnessInstalled(unknown, found(true))).toBe(true)
    expect(harnessInstalled(unknown, found(false))).toBe(false)
  })

  it('then goes by what its page found', () => {
    const installation = {} as AgentState['installation']
    expect(harnessInstalled(codex({ detected: true, installation }), found(false))).toBe(true)
    expect(harnessInstalled(codex({ detected: true, installation: null }), found(true))).toBe(false)
  })
})
