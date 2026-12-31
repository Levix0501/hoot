package dev.hootcode.mobile.tls

import android.net.ssl.SSLSockets
import android.os.Build
import android.system.ErrnoException
import android.system.OsConstants
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.ConnectException
import java.net.InetSocketAddress
import java.net.Socket
import java.security.MessageDigest
import java.security.Principal
import java.security.PrivateKey
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import javax.net.ssl.SNIHostName
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLEngine
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509ExtendedKeyManager
import javax.net.ssl.X509ExtendedTrustManager

/** How long reaching the computer and the handshake each may take. */
private const val CONNECT_TIMEOUT_MS = 10_000

/** How much may wait to be sent before the computer is taken for stuck (see the desktop's `lines.ts`). */
private const val MAX_UNSENT = 128L * 1024 * 1024

/** A buffer that grew past this for a long line is let go once the line is read. */
private const val KEPT_BUFFER = 1024 * 1024

private const val ALIAS = "hoot"

/** What opening a connection gave: the connection, or why there is none. */
internal sealed interface Opened {
  class Success(val connection: Connection, val fingerprint: String, val binding: ByteArray) :
    Opened

  class Failure(val error: String) : Opened
}

/** What a connection tells: a line that came, and that it closed. */
internal interface ConnectionEvents {
  fun line(id: String, line: String)

  fun closed(id: String)
}

/**
 * A TLS connection to a computer, over which lines go both ways: read on a
 * thread of its own once `startReading` is called, written on another.
 */
internal class Connection(
  val id: String,
  private val socket: SSLSocket,
  private val events: ConnectionEvents,
) {
  /** The longest line, in bytes, that may come. */
  @Volatile var maxLine: Int = 4096

  private val closed = AtomicBoolean(false)
  private val reading = AtomicBoolean(false)
  private val unsent = AtomicLong(0)
  private val writer: ExecutorService = Executors.newSingleThreadExecutor()

  fun startReading() {
    if (closed.get() || !reading.compareAndSet(false, true)) return
    Thread({ read() }, "hoot-tls-read").start()
  }

  private fun read() {
    val chunk = ByteArray(64 * 1024)
    var line = ByteArrayOutputStream()
    try {
      val input = socket.inputStream
      while (!closed.get()) {
        val count = input.read(chunk)
        if (count < 0) break
        var start = 0
        for (index in 0 until count) {
          if (chunk[index] != NEWLINE) continue
          line.write(chunk, start, index - start)
          start = index + 1
          if (line.size() > maxLine) break
          val text = line.toString("UTF-8")
          line = if (line.size() > KEPT_BUFFER) ByteArrayOutputStream() else line.apply { reset() }
          if (closed.get()) return
          events.line(id, text)
        }
        line.write(chunk, start, count - start)
        if (line.size() > maxLine) break
      }
    } catch (_: IOException) {
      // Closed, from either end.
    }
    close()
  }

  /** Sends a line, with a newline after it, unless the connection closed. */
  fun send(line: String) {
    if (closed.get()) return
    val bytes = (line + "\n").toByteArray(Charsets.UTF_8)
    if (unsent.addAndGet(bytes.size.toLong()) > MAX_UNSENT) {
      close()
      return
    }
    try {
      writer.execute {
        try {
          val output = socket.outputStream
          output.write(bytes)
          output.flush()
          unsent.addAndGet(-bytes.size.toLong())
        } catch (_: IOException) {
          close()
        }
      }
    } catch (_: Exception) {
      // The writer stopped: the connection closed meanwhile.
    }
  }

  fun close() {
    if (!closed.compareAndSet(false, true)) return
    try {
      socket.close()
    } catch (_: IOException) {
      // Closed already.
    }
    writer.shutdownNow()
    events.closed(id)
  }

  companion object {
    private const val NEWLINE = '\n'.code.toByte()

    /**
     * Opens a TLS 1.3 connection of the ALPN protocol `alpn` with the
     * phone's identity. With `expected`, the computer must show the
     * certificate of that fingerprint, or the handshake ends before the
     * phone shows its own. With `serverName`, that is asked for rather than
     * the host, as a relay takes the name of the computer it is to reach.
     * Blocks until it is open or failed.
     */
    fun open(
      id: String,
      host: String,
      port: Int,
      alpn: String,
      expected: String?,
      serverName: String?,
      key: PrivateKey,
      certificate: X509Certificate,
      events: ConnectionEvents,
    ): Opened {
      val trust = PinningTrustManager(expected)
      // A context of its own, whose session no later connection resumes:
      // a resumed connection shows no certificates to check.
      val context = SSLContext.getInstance("TLSv1.3")
      context.init(arrayOf(ClientKeyManager(key, certificate)), arrayOf(trust), null)
      val plain = Socket()
      try {
        plain.connect(InetSocketAddress(host, port), CONNECT_TIMEOUT_MS)
      } catch (error: IOException) {
        plain.closeQuietly()
        return Opened.Failure(if (isRefused(error)) "not-sharing" else "unreachable")
      }
      val socket: SSLSocket
      try {
        socket = context.socketFactory.createSocket(plain, host, port, true) as SSLSocket
      } catch (_: IOException) {
        plain.closeQuietly()
        return Opened.Failure("unreachable")
      }
      try {
        socket.useClientMode = true
        val parameters = socket.sslParameters
        parameters.protocols = arrayOf("TLSv1.3")
        parameters.applicationProtocols = arrayOf(alpn)
        if (serverName != null) parameters.serverNames = listOf(SNIHostName(serverName))
        socket.sslParameters = parameters
        socket.soTimeout = CONNECT_TIMEOUT_MS
        socket.startHandshake()
      } catch (_: IOException) {
        socket.closeQuietly()
        return Opened.Failure(if (trust.wrongComputer) "wrong-computer" else "not-hoot")
      }
      val fingerprint = trust.seen
      if (socket.applicationProtocol != alpn || fingerprint == null) {
        socket.closeQuietly()
        return Opened.Failure("not-hoot")
      }
      val binding =
        try {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SSLSockets.isSupportedSocket(socket)) {
            SSLSockets.exportKeyingMaterial(socket, "EXPORTER-Channel-Binding", null, 32)
          } else {
            null
          }
        } catch (_: Exception) {
          null
        }
      if (binding == null || binding.size != 32) {
        socket.closeQuietly()
        return Opened.Failure("not-hoot")
      }
      try {
        // Lines may be long apart: the protocol's pings tell a computer that went.
        socket.soTimeout = 0
      } catch (_: IOException) {
        socket.closeQuietly()
        return Opened.Failure("unreachable")
      }
      return Opened.Success(Connection(id, socket, events), fingerprint, binding)
    }

    private fun isRefused(error: IOException): Boolean {
      if (error !is ConnectException) return false
      val errno = (error.cause as? ErrnoException)?.errno
      return errno == OsConstants.ECONNREFUSED ||
        (errno == null && error.message?.contains("ECONNREFUSED") == true)
    }

    private fun Socket.closeQuietly() {
      try {
        close()
      } catch (_: IOException) {
        // Closed already.
      }
    }
  }
}

/** The SHA-256 of `bytes`, in lowercase hex. */
internal fun sha256Hex(bytes: ByteArray): String =
  MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

/**
 * Takes the computer's certificate whatever it is, as computers trust each
 * other by fingerprint, not by who signed: notes its fingerprint, and
 * refuses it when another was expected. The handshake still checks that
 * the computer has the certificate's key.
 */
private class PinningTrustManager(private val expected: String?) : X509ExtendedTrustManager() {
  @Volatile var seen: String? = null

  @Volatile var wrongComputer = false

  private fun check(chain: Array<out X509Certificate>?) {
    val leaf = chain?.firstOrNull() ?: throw CertificateException("No certificate.")
    val fingerprint = sha256Hex(leaf.encoded)
    seen = fingerprint
    if (expected != null && fingerprint != expected) {
      wrongComputer = true
      throw CertificateException("Another computer's certificate.")
    }
  }

  override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) =
    check(chain)

  override fun checkServerTrusted(
    chain: Array<out X509Certificate>?,
    authType: String?,
    socket: Socket?,
  ) = check(chain)

  override fun checkServerTrusted(
    chain: Array<out X509Certificate>?,
    authType: String?,
    engine: SSLEngine?,
  ) = check(chain)

  override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
    throw CertificateException("The phone takes no clients.")
  }

  override fun checkClientTrusted(
    chain: Array<out X509Certificate>?,
    authType: String?,
    socket: Socket?,
  ) {
    throw CertificateException("The phone takes no clients.")
  }

  override fun checkClientTrusted(
    chain: Array<out X509Certificate>?,
    authType: String?,
    engine: SSLEngine?,
  ) {
    throw CertificateException("The phone takes no clients.")
  }

  override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
}

/** Shows the phone's certificate, whose key the Android Keystore keeps, when the computer asks. */
private class ClientKeyManager(
  private val key: PrivateKey,
  private val certificate: X509Certificate,
) : X509ExtendedKeyManager() {
  override fun chooseClientAlias(
    keyType: Array<out String>?,
    issuers: Array<out Principal>?,
    socket: Socket?,
  ): String = ALIAS

  override fun chooseEngineClientAlias(
    keyType: Array<out String>?,
    issuers: Array<out Principal>?,
    engine: SSLEngine?,
  ): String = ALIAS

  override fun getClientAliases(keyType: String?, issuers: Array<out Principal>?) = arrayOf(ALIAS)

  override fun getCertificateChain(alias: String?): Array<X509Certificate>? =
    if (alias == ALIAS) arrayOf(certificate) else null

  override fun getPrivateKey(alias: String?): PrivateKey? = if (alias == ALIAS) key else null

  override fun chooseServerAlias(
    keyType: String?,
    issuers: Array<out Principal>?,
    socket: Socket?,
  ): String? = null

  override fun getServerAliases(keyType: String?, issuers: Array<out Principal>?): Array<String>? =
    null
}
