import { minimumVersionText } from './agents'
import { en } from './i18n/en'
import type { ToolsState } from './ipc'
import type { Issue } from './issues'
import { toolStatus } from './tool-status'
import { getTool } from './tools'

/**
 * A reason work on an issue cannot be started now by `hoot session start`:
 * Claude Code is still being checked for, it is not installed, it is older
 * than the oldest version Hoot works with, or it has no agent turned on; or
 * the issue belongs to no project, in which its worktree would be.
 */
export type StartBlocker =
  | { kind: 'checking' }
  | { kind: 'not-installed' }
  | { kind: 'outdated' }
  | { kind: 'no-agent' }
  | { kind: 'no-project' }

/**
 * Every reason work on an issue cannot be started now, given what Hoot knows
 * of Claude Code and whether it has an agent that can start (see
 * `issueAgent`); none when it can be.
 */
export function startBlockers(
  tools: ToolsState,
  issue: Pick<Issue, 'projectId'>,
  hasAgent = true,
): StartBlocker[] {
  const status = toolStatus(tools, getTool('claude'))
  const blockers: StartBlocker[] =
    status !== 'available' ? [{ kind: status }] : hasAgent ? [] : [{ kind: 'no-agent' }]
  if (issue.projectId === null) blockers.push({ kind: 'no-project' })
  return blockers
}

/** A reason work on an issue cannot be started, as a sentence of `hoot`'s, which speaks English. */
export function startBlockerText(blocker: StartBlocker): string {
  switch (blocker.kind) {
    case 'checking':
      return 'Hoot is still checking whether Claude Code is installed.'
    case 'not-installed':
      return 'Claude Code is not installed: install it in the Harnesses page.'
    case 'outdated':
      return `${minimumVersionText('claude', en)}: update it in the Harnesses page.`
    case 'no-agent':
      return 'Claude Code has no agent turned on: set one up in the Agents page.'
    case 'no-project':
      return "It has no project, in which its worktree would be: set the issue's Project first."
  }
}
