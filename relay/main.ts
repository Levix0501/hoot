// Starts a relay (see README.md):
//
//   node relay/main.ts [port]
import { DEFAULT_RELAY_PORT } from '../src/shared/relay.ts'
import { startRelay } from './relay.ts'

const port = Number(process.argv[2] ?? DEFAULT_RELAY_PORT)
if (!Number.isInteger(port) || port < 0 || port > 65_535) {
  console.error(`Not a port: ${process.argv[2]}`)
  process.exit(1)
}

try {
  const relay = await startRelay({ port })
  console.log(`Hoot relay is listening on port ${relay.port}`)
  // The first process of a container is not ended by these unless it handles them.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => void relay.close().then(() => process.exit()))
  }
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}
