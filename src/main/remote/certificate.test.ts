import crypto from 'node:crypto'
import tls from 'node:tls'
import { describe, expect, it } from 'vitest'
import { certificateDer, fingerprintOf, makeCertificate } from './certificate'

describe('makeCertificate', () => {
  it('makes a certificate signed by its own key, which never expires', () => {
    const { key, cert } = makeCertificate()
    const x509 = new crypto.X509Certificate(cert)
    const publicKey = crypto.createPublicKey(key)
    expect(x509.verify(publicKey)).toBe(true)
    expect(x509.checkPrivateKey(crypto.createPrivateKey(key))).toBe(true)
    expect(x509.subject).toBe('CN=Hoot')
    expect(x509.issuer).toBe('CN=Hoot')
    expect(x509.ca).toBe(false)
    expect(new Date(x509.validTo).getUTCFullYear()).toBe(9999)
    expect(new Date(x509.validFrom).getTime()).toBeLessThan(Date.now())
    expect(publicKey.asymmetricKeyDetails?.namedCurve).toBe('prime256v1')
  })

  it('makes a key and a serial number of its own each time', () => {
    const first = new crypto.X509Certificate(makeCertificate().cert)
    const second = new crypto.X509Certificate(makeCertificate().cert)
    expect(first.serialNumber).not.toBe(second.serialNumber)
    expect(first.fingerprint256).not.toBe(second.fingerprint256)
  })

  it('writes the start date as a UTCTime and the end as a GeneralizedTime', () => {
    const der = certificateDer(makeCertificate('Hoot', new Date('2026-12-14T10:20:30Z')).cert)
    expect(der.includes(Buffer.from('261213102030Z'))).toBe(true)
    expect(der.includes(Buffer.from('99991231235959Z'))).toBe(true)
  })

  it('has the fingerprint that TLS shows of it', () => {
    const { cert } = makeCertificate()
    const x509 = new crypto.X509Certificate(cert)
    expect(fingerprintOf(certificateDer(cert))).toBe(
      x509.fingerprint256.replaceAll(':', '').toLowerCase(),
    )
  })

  it('serves TLS 1.3 to a client that shows a certificate of its own', async () => {
    const server = makeCertificate()
    const client = makeCertificate()
    const listener = tls.createServer({
      ...server,
      minVersion: 'TLSv1.3',
      requestCert: true,
      rejectUnauthorized: false,
    })
    const seen = new Promise<string | undefined>((resolve) => {
      listener.on('secureConnection', (socket) => {
        resolve(socket.getPeerX509Certificate()?.fingerprint256)
        socket.end()
      })
    })
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve))
    const { port } = listener.address() as { port: number }
    const socket = tls.connect({
      host: '127.0.0.1',
      port,
      ...client,
      minVersion: 'TLSv1.3',
      rejectUnauthorized: false,
    })
    const serverSeen = await new Promise<string | undefined>((resolve, reject) => {
      socket.once('secureConnect', () => resolve(socket.getPeerX509Certificate()?.fingerprint256))
      socket.once('error', reject)
    })
    expect(serverSeen).toBe(new crypto.X509Certificate(server.cert).fingerprint256)
    expect(await seen).toBe(new crypto.X509Certificate(client.cert).fingerprint256)
    socket.destroy()
    await new Promise((resolve) => listener.close(resolve))
  })
})
