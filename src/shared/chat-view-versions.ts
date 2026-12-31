import { lt, valid } from 'semver'

/**
 * The oldest Claude Code Hoot gives the plugin of the chat view, as one that
 * lacks an event the plugin hooks says so in the session. Sessions of an
 * older one have no chat view.
 */
const CHAT_VIEW_CLAUDE_VERSION = '2.1.339'

/**
 * The oldest Codex that Hoot starts with an app server of its session's own:
 * the first whose terminal can go on with another conversation in it while
 * the session skips permissions. Sessions of an older one have no chat view.
 */
const CHAT_VIEW_CODEX_VERSION = '0.178.0'

/** Whether `version` is `oldest` or a later one; not one that could not be read. */
function isAtLeast(version: string | null, oldest: string): boolean {
  return version !== null && valid(version) !== null && !lt(version, oldest)
}

/** Whether a Claude Code of this version has a chat view; not one whose version could not be read. */
export function claudeHasChatView(version: string | null): boolean {
  return isAtLeast(version, CHAT_VIEW_CLAUDE_VERSION)
}

/** Whether a Codex of this version has a chat view; not one whose version could not be read. */
export function codexHasChatView(version: string | null): boolean {
  return isAtLeast(version, CHAT_VIEW_CODEX_VERSION)
}
