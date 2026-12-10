import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PTY_PROTOCOL_VERSION } from '../../shared/pty-protocol'
import { removeTestFolder } from '../test-support'
import {
  otherProtocolHostRuns,
  ptyHostSocketPath,
  ptyHostStatePath,
  readPtyHostState,
} from './address'

let root: string

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-pty-address-'))
})

afterEach(async () => {
  await removeTestFolder(root)
})

describe('ptyHostSocketPath', () => {
  it('uses a named pipe on Windows and a socket in userData on Unix, by protocol', () => {
    expect(ptyHostSocketPath('C:\\Users\\me\\AppData\\Roaming\\Hoot', 'win32', '', 3)).toMatch(
      /^\\\\\.\\pipe\\hoot-pty-v3-[0-9a-f]{16}$/,
    )
    expect(ptyHostSocketPath('/tmp/hoot', 'darwin', '/tmp', 3)).toBe('/tmp/hoot/pty-host-v3.sock')
    expect(ptyHostSocketPath('/tmp/hoot', 'darwin', '/tmp')).toBe(
      `/tmp/hoot/pty-host-v${PTY_PROTOCOL_VERSION}.sock`,
    )
  })

  it('falls back to the temp folder when a Unix socket path exceeds 103 bytes', () => {
    const longUserData = `/Users/example/${'very-long-folder-name/'.repeat(6)}Hoot`
    const result = ptyHostSocketPath(longUserData, 'darwin', '/tmp', 3)
    expect(result).toMatch(/^\/tmp\/hoot-pty-v3-[0-9a-f]{16}\.sock$/)
    expect(Buffer.byteLength(result)).toBeLessThanOrEqual(103)
  })
})

describe('readPtyHostState', () => {
  it('reads what the daemon noted, and nothing from a file without a pid or a secret', () => {
    const file = ptyHostStatePath(root, 3)
    expect(path.basename(file)).toBe('pty-host-v3.json')
    expect(readPtyHostState(file)).toBeNull()

    fs.writeFileSync(file, JSON.stringify({ pid: 12, protocolVersion: 3, token: 'secret' }))
    expect(readPtyHostState(file)).toEqual({
      pid: 12,
      protocolVersion: 3,
      runtimeKey: null,
      token: 'secret',
    })
    fs.writeFileSync(file, JSON.stringify({ pid: 12, protocolVersion: 3 }))
    expect(readPtyHostState(file)).toBeNull()
    fs.writeFileSync(file, '{')
    expect(readPtyHostState(file)).toBeNull()
  })
})

describe('otherProtocolHostRuns', () => {
  /** A pid no process has, as one that exited long ago. */
  const gone = 2 ** 22 + 1

  it('tells whether a daemon of another protocol still runs', () => {
    expect(otherProtocolHostRuns(path.join(root, 'missing'), 3)).toBe(false)
    // This protocol's own daemon does not count.
    fs.writeFileSync(ptyHostStatePath(root, 3), JSON.stringify({ pid: process.pid }))
    expect(otherProtocolHostRuns(root, 3)).toBe(false)

    fs.writeFileSync(ptyHostStatePath(root, 2), JSON.stringify({ pid: gone }))
    expect(otherProtocolHostRuns(root, 3)).toBe(false)
    // Whatever else another protocol notes.
    fs.writeFileSync(ptyHostStatePath(root, 2), JSON.stringify({ pid: process.pid }))
    expect(otherProtocolHostRuns(root, 3)).toBe(true)
  })
})
