import { Duplex } from 'node:stream'
import tls from 'node:tls'

/** The ClientHello that Node sends for a server name. */
export function clientHello(servername: string | undefined): Promise<Buffer> {
  return new Promise((resolve) => {
    const socket = new Duplex({
      read() {},
      write(chunk: Buffer, _encoding, done) {
        resolve(chunk)
        done()
      },
    })
    tls.connect({ socket, servername }).on('error', () => {})
  })
}
