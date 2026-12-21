/**
 * What the phone speaks of the protocol between Hoots (see the desktop's
 * `src/main/remote/remote-protocol.ts` and `pairing.ts`). The phone pairs
 * and connects as one more computer does, and takes from the host what its
 * screens show. These values are its own: a test checks them against the
 * desktop's, so that a change there is made here too, not taken without
 * the code to speak it.
 */

/** The version of the protocol the phone speaks. */
export const PROTOCOL_VERSION = 1

/** The ALPN protocol of a connection over which the phone works with a computer. */
export const SESSION_PROTOCOL = 'hoot'

/** The ALPN protocol of a connection that pairs. */
export const PAIRING_PROTOCOL = 'hoot-pair'

/** The longest line of a session connection: a snapshot of a session's terminal, at most. */
export const MAX_SESSION_LINE = 64 * 1024 * 1024

/** The longest line before the two ends greeted each other. */
export const MAX_GREETING_LINE = 4_096

/** The longest line of a pairing exchange. */
export const MAX_PAIRING_LINE = 4_096

/** How long a connection waits for the host's welcome. */
export const GREETING_TIMEOUT_MS = 15_000

/** How long each step of pairing waits for the computer. */
export const PAIRING_STEP_TIMEOUT_MS = 15_000

/** How long a call waits for its answer. */
export const CALL_TIMEOUT_MS = 30_000

/** How often the phone checks that the host is still there. */
export const PING_INTERVAL_MS = 15_000

/** How long a connection may be silent before it is taken for dead. */
export const IDLE_TIMEOUT_MS = 45_000

/** The longest name the phone gives itself, in code points. */
export const MAX_NAME_LENGTH = 100

/**
 * The host's functions that answer nothing, which the phone sends as
 * events: the desktop's `HOST_EVENTS`.
 */
export const HOST_EVENTS = [
  'writeSession',
  'resizeSession',
  'leaveSession',
  'leaveSessions',
  'renameSession',
  'renameSavedSession',
  'setSavedSessionTitle',
  'renameChat',
  'setChatTitle',
  'watchFiles',
  'windowFocused',
  'stopIssueChat',
  'forgetIssueChat',
] as const

/**
 * The host's functions whose answer a call waits for as long as the
 * connection stays up, rather than `CALL_TIMEOUT_MS`: the desktop's
 * `UNTIMED_HOST_CALLS`, such as sending an issue to an agent, which makes a
 * worktree, and a turn of the agent that writes issues.
 */
export const UNTIMED_HOST_CALLS = [
  'newWorktreeOptions',
  'worktreeSubmodules',
  'createWorktree',
  'removeWorktree',
  'startMergeAndDeletion',
  'worktreeLosses',
  'deleteWorktree',
  'sendIssueToAgent',
  'runRoutine',
  'addIssueMedia',
  'sendIssueChat',
] as const

/** Which of two Hoots that speak different versions is the older, and so the one to update. */
export type OlderHoot = 'update-here' | 'update-there'

/** Which is the older, of the phone and a computer that speaks protocol version `theirs`. */
export function olderHoot(theirs: number): OlderHoot {
  return theirs > PROTOCOL_VERSION ? 'update-here' : 'update-there'
}

/**
 * A name as the phone shows and sends it: without control characters, or
 * those that turn text around, and cut to so many code points, as the
 * desktop's `cleanName` makes it. Cleaning a clean name leaves it as it is.
 */
export function cleanName(name: string): string {
  const clean = name
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, '')
    .trim()
  return [...clean].slice(0, MAX_NAME_LENGTH).join('').trim() || 'Computer'
}
