/**
 * Detached pty host daemon entry point: owns node-pty sessions independently
 * of Hoot's main Electron process so running agents and terminals keep going
 * when Hoot closes or restarts for an update.
 *
 * Configured via environment variables set by `PtyHostClient`:
 * - `HOOT_PTY_SOCKET`: Unix domain socket path or Windows named pipe.
 * - `HOOT_PTY_STATE`: State JSON file path, where the daemon notes its secret.
 * - `HOOT_PTY_TOKEN`: The secret a client sends before any remote call.
 * - `HOOT_PTY_APP_VERSION`: Hoot version that started this daemon.
 * - `HOOT_PTY_RUNTIME_KEY`: Staged runtime key on Windows (empty elsewhere).
 */
import { createRequire } from 'node:module'
import { PtyHostDaemon, type PtyFactory } from './daemon'

const socketPath = process.env.HOOT_PTY_SOCKET
const statePath = process.env.HOOT_PTY_STATE
const token = process.env.HOOT_PTY_TOKEN
if (!socketPath || !statePath || !token) {
  console.error(
    'HOOT_PTY_SOCKET, HOOT_PTY_STATE and HOOT_PTY_TOKEN are required to start Hoot pty host.',
  )
  process.exit(1)
}

const require = createRequire(import.meta.url)
const pty = require('node-pty') as PtyFactory

const daemon = new PtyHostDaemon({
  socketPath,
  statePath,
  appVersion: process.env.HOOT_PTY_APP_VERSION || '0.0.0',
  token,
  runtimeKey: process.env.HOOT_PTY_RUNTIME_KEY || null,
  pty,
  onStopped: () => process.exit(0),
})

// Keep running on SIGHUP (e.g. parent terminal closed) and ignore broken pipes.
process.on('SIGHUP', () => {})
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void daemon.stop(true)
  })
}

daemon
  .start()
  .then((started) => {
    if (!started) process.exit(0)
  })
  .catch((error: unknown) => {
    console.error('Could not start Hoot pty host:', error)
    process.exit(1)
  })
