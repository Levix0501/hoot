import crypto from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'
import tls from 'node:tls'
import { fingerprintOf, makeCertificate } from '../src/remote/certificate'
import type { Channel, Opened, Transport } from '../src/remote/channel'

/**
 * The phone's TLS, played by Node's for tests: the phone's protocol code
 * runs over it against the desktop's own host code. What the phone's native
 * module does, it does: TLS 1.3 only, the phone's certificate, no session
 * resumption, the computer's certificate checked by its fingerprint, the
 * channel binding of the exporter, and lines of JSON.
 */

/** A phone's identity: its key, and the certificate `makeCertificate` makes of it. */
export interface PhoneIdentity {
  key: crypto.KeyObject
  /** The certificate, in DER. */
  certificate: Uint8Array
  fingerprint: string
}

/** A phone's identity as the phone makes it: its keystore's key signs the certificate. */
export async function phoneIdentity(): Promise<PhoneIdentity> {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = publicKey.export({ format: 'jwk' })
  const point = Buffer.concat([
    Buffer.from([4]),
    Buffer.from(jwk.x!, 'base64url'),
    Buffer.from(jwk.y!, 'base64url'),
  ])
  const certificate = await makeCertificate({
    publicKey: point,
    sign: async (data) => crypto.sign('sha256', data, privateKey),
    random: crypto.randomBytes(16),
  })
  return { key: privateKey, certificate, fingerprint: fingerprintOf(certificate) }
}

function pem(der: Uint8Array): string {
  const lines =
    Buffer.from(der)
      .toString('base64')
      .match(/.{1,64}/g) ?? []
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`
}

/** A connection's lines of JSON, as the native module splits them. */
function channelOf(socket: tls.TLSSocket, fingerprint: string): Channel {
  let listener: ((message: unknown) => void) | null = null
  const waiting: unknown[] = []
  let maxLine = Number.POSITIVE_INFINITY
  const decoder = new StringDecoder('utf8')
  let buffer = ''
  const deliver = (message: unknown) => {
    if (listener === null) waiting.push(message)
    else listener(message)
  }
  socket.on('data', (chunk: Buffer) => {
    buffer += decoder.write(chunk)
    let newline = buffer.indexOf('\n')
    while (newline !== -1) {
      const line = buffer.slice(0, newline)
      buffer = buffer.slice(newline + 1)
      if (line.trim() !== '') {
        let message: unknown
        try {
          message = JSON.parse(line)
        } catch {
          socket.destroy()
          return
        }
        deliver(message)
        if (socket.destroyed) return
      }
      newline = buffer.indexOf('\n')
    }
    if (buffer.length > maxLine) socket.destroy()
  })
  socket.on('error', () => {})
  return {
    fingerprint,
    binding: socket.exportKeyingMaterial(32, 'EXPORTER-Channel-Binding', Buffer.alloc(0)),
    get closed() {
      return socket.destroyed
    },
    send(message) {
      if (!socket.destroyed && socket.writable) socket.write(`${JSON.stringify(message)}\n`)
    },
    listen(next) {
      listener = next
      while (waiting.length > 0) {
        if (listener === null) return
        listener(waiting.shift())
      }
    },
    onClose(onClosed) {
      if (socket.destroyed) {
        onClosed()
        return () => {}
      }
      socket.once('close', onClosed)
      return () => socket.off('close', onClosed)
    },
    setMaxLine(length) {
      maxLine = length
    },
    close() {
      socket.destroy()
    },
  }
}

/** Opens connections as the phone with `identity` does. */
export function nodeTransport(identity: PhoneIdentity): Transport {
  const cert = pem(identity.certificate)
  const key = identity.key.export({ type: 'pkcs8', format: 'pem' })
  return {
    open({ host, port, protocol, fingerprint, serverName }) {
      return new Promise<Opened>((resolve) => {
        const socket = tls.connect({
          host,
          port,
          servername: serverName,
          key,
          cert,
          minVersion: 'TLSv1.3',
          maxVersion: 'TLSv1.3',
          ALPNProtocols: [protocol],
          rejectUnauthorized: false,
        })
        let settled = false
        const finish = (opened: Opened) => {
          if (settled) return
          settled = true
          if (!opened.ok) socket.destroy()
          resolve(opened)
        }
        socket.on('error', (error: NodeJS.ErrnoException) => {
          if (error.code === 'ECONNREFUSED') finish({ ok: false, error: 'not-sharing' })
          else if (error.code === 'ETIMEDOUT' || error.code === 'EHOSTUNREACH') {
            finish({ ok: false, error: 'unreachable' })
          } else finish({ ok: false, error: 'not-hoot' })
        })
        socket.once('secureConnect', () => {
          const raw = (socket.getPeerCertificate(true) as { raw?: Buffer } | null)?.raw
          if (socket.alpnProtocol !== protocol || !raw) {
            finish({ ok: false, error: 'not-hoot' })
            return
          }
          const shown = fingerprintOf(raw)
          if (fingerprint !== undefined && shown !== fingerprint) {
            finish({ ok: false, error: 'wrong-computer' })
            return
          }
          finish({ ok: true, channel: channelOf(socket, shown) })
        })
      })
    },
  }
}
