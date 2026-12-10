import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PTY_PROTOCOL_VERSION } from '../../shared/pty-protocol'
import { MAX_SOCKET_PATH_BYTES } from '../hoot-cli/address'

/** A stable short hash for a user data directory. */
function directoryHash(userData: string): string {
  return createHash('sha256').update(userData).digest('hex').slice(0, 16)
}

/**
 * Where the detached pty host daemon of protocol `version` for `userData`
 * listens: a named pipe on Windows, or a Unix domain socket in `userData`
 * (falling back to the temp folder when that path would exceed macOS's
 * 103-byte limit). Daemons of other protocols listen elsewhere, so a Hoot
 * never reaches one it cannot talk to.
 */
export function ptyHostSocketPath(
  userData: string,
  platform: NodeJS.Platform = process.platform,
  temporaryFolder: string = os.tmpdir(),
  version: number = PTY_PROTOCOL_VERSION,
): string {
  const hash = directoryHash(userData)
  if (platform === 'win32') return `\\\\.\\pipe\\hoot-pty-v${version}-${hash}`
  const inUserData = path.posix.join(userData, `pty-host-v${version}.sock`)
  if (Buffer.byteLength(inUserData) <= MAX_SOCKET_PATH_BYTES) return inUserData
  return path.posix.join(temporaryFolder, `hoot-pty-v${version}-${hash}.sock`)
}

/**
 * Where the detached pty host daemon of protocol `version` notes its pid,
 * version and secret, in a file only the user can read.
 */
export function ptyHostStatePath(userData: string, version: number = PTY_PROTOCOL_VERSION): string {
  return path.join(userData, `pty-host-v${version}.json`)
}

/** What a daemon notes in its state file. */
export interface PtyHostState {
  pid: number
  protocolVersion: number
  runtimeKey: string | null
  token: string
}

/** The daemon's state file, or `null` when there is none that can be read. */
export function readPtyHostState(statePath: string): PtyHostState | null {
  try {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8')) as Partial<PtyHostState>
    if (typeof state.pid !== 'number' || typeof state.token !== 'string') return null
    return {
      pid: state.pid,
      protocolVersion: typeof state.protocolVersion === 'number' ? state.protocolVersion : 0,
      runtimeKey: typeof state.runtimeKey === 'string' ? state.runtimeKey : null,
      token: state.token,
    }
  } catch {
    return null
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: it runs, as another user's process.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Whether a daemon of another protocol version, which this Hoot cannot talk
 * to, still runs for `userData`, as one an older Hoot left with its sessions.
 */
export function otherProtocolHostRuns(
  userData: string,
  version: number = PTY_PROTOCOL_VERSION,
): boolean {
  let names: string[]
  try {
    names = fs.readdirSync(userData)
  } catch {
    return false
  }
  return names.some((name) => {
    const match = /^pty-host-v(\d+)\.json$/.exec(name)
    if (match === null || Number(match[1]) === version) return false
    // Only its pid: what else it notes is of its own protocol.
    let pid: unknown
    try {
      pid = (JSON.parse(fs.readFileSync(path.join(userData, name), 'utf8')) as { pid?: unknown })
        .pid
    } catch {
      return false
    }
    return typeof pid === 'number' && isProcessAlive(pid)
  })
}
