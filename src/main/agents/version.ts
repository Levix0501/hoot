import { parseVersion, shownCommand } from '../../shared/agents'
import { messages } from '../../shared/i18n/messages'
import type { CodingToolId } from '../../shared/tools'
import type { Env } from '../env/env'
import { commandProgram, type CommandProgram } from '../tools/command-program'
import { withoutAntigravityUpdates } from './antigravity'
import { withoutGrokUpdates } from './grok'
import { runCommand } from './processes'
import { terminalText } from './terminal-text'

/** How long an agent may take to say its version. */
const VERSION_TIMEOUT_MS = 20_000

/** What running an agent's command with `--version` showed. */
export interface VersionReading {
  /** The version it reported; `null` when it does not run. */
  version: string | null
  /** What it wrote, and how it ended, kept when it does not run. */
  output: string
  /** The command that ran, as the Harnesses page shows it. */
  command: string
  /** Its exit code when it exited, otherwise `null`. */
  exitCode: number | null
}

/**
 * Runs an agent's command with `--version` and reads the version it reports.
 * It does not run when it cannot start, does not exit with 0, or reports no
 * version; what it wrote is kept then, followed by how it ended. On Windows,
 * where the command npm or pnpm made is a batch file, what that points to
 * runs instead (see `commandProgram`).
 */
export async function readVersion(
  command: string,
  env: Env,
  cwd: string,
  platform: NodeJS.Platform = process.platform,
  timeoutMs = VERSION_TIMEOUT_MS,
): Promise<VersionReading> {
  let program: CommandProgram
  try {
    program = await commandProgram(command, env, platform)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return {
      version: null,
      output: messages().agents.version.couldNotStart(reason),
      command: shownCommand([command, '--version']),
      exitCode: null,
    }
  }
  const shown = shownCommand([program.file, ...program.args, '--version'])
  const result = await runCommand(
    { file: program.file, args: [...program.args, '--version'], env, cwd },
    timeoutMs,
  )
  const output = await terminalText(result.output)
  const version = parseVersion(output)
  if (result.code === 0 && version !== null) {
    return { version, output: '', command: shown, exitCode: 0 }
  }
  let ending: string
  if (result.error) ending = messages().agents.version.couldNotStart(result.error.message)
  else if (result.timedOut) ending = messages().agents.version.timedOut(timeoutMs / 1000)
  else if (result.signal) ending = messages().agents.version.endedBy(result.signal)
  else if (result.code !== 0) ending = messages().agents.version.exited(result.code)
  else ending = messages().agents.version.none
  return {
    version: null,
    output: output === '' ? ending : `${output}\n${ending}`,
    command: shown,
    // Ended for taking too long, it exited with no code of its own, though on
    // Windows, where taskkill ends it, with 1 (see `runCommand`).
    exitCode: result.timedOut ? null : result.code,
  }
}

/**
 * Reads the version an agent's command reports (see `readVersion`), with the
 * login shell environment `env`, but for Antigravity CLI and Grok Build,
 * which would otherwise update themselves even on a run that only says its
 * version.
 */
export function readAgentVersion(
  tool: CodingToolId,
  command: string,
  env: Env,
  cwd: string,
  platform: NodeJS.Platform = process.platform,
  timeoutMs = VERSION_TIMEOUT_MS,
): Promise<VersionReading> {
  const runEnv =
    tool === 'antigravity'
      ? withoutAntigravityUpdates(env)
      : tool === 'grok'
        ? withoutGrokUpdates(env)
        : env
  return readVersion(command, runEnv, cwd, platform, timeoutMs)
}
