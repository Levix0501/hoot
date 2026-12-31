package dev.hootcode.mobile.tls

import android.content.Context
import android.os.Build
import android.provider.Settings
import dev.hootcode.mobile.uniffi.IdentitySnapshot
import dev.hootcode.mobile.uniffi.NativePlatform
import dev.hootcode.mobile.uniffi.NativeTlsChannel
import dev.hootcode.mobile.uniffi.PlatformException
import dev.hootcode.mobile.uniffi.TlsChannelListener
import dev.hootcode.mobile.uniffi.TlsOpenError
import dev.hootcode.mobile.uniffi.TlsOpenOutcome
import dev.hootcode.mobile.uniffi.TlsOpenRequest
import java.util.Locale
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * The native side of the Rust core's contract: the Keystore identity, the
 * native TLS 1.3 connections and the host's storage and locale details.
 */
class NativePlatformBridge(context: Context) : NativePlatform {
    private val app = context.applicationContext
    private val identity = Identity(app)
    private val counter = AtomicLong(0)

    override fun identitySnapshot(): IdentitySnapshot = IdentitySnapshot(
        publicKey = identity.publicPoint(),
        certificateDer = identity.certificateBytes(),
    )

    override fun signIdentity(tbsDer: ByteArray): ByteArray = try {
        identity.sign(tbsDer)
    } catch (error: Exception) {
        throw PlatformException.Failed(error.message ?: "Could not sign.")
    }

    override fun storeCertificate(der: ByteArray) {
        try {
            identity.setCertificate(der)
        } catch (error: Exception) {
            throw PlatformException.Failed(error.message ?: "Could not store the certificate.")
        }
    }

    override fun resetIdentity() {
        identity.reset()
    }

    override suspend fun openTls(request: TlsOpenRequest, listener: TlsChannelListener): TlsOpenOutcome =
        withContext(Dispatchers.IO) {
            val key = identity.privateKey()
            val certificate = identity.certificate()
            if (key == null || certificate == null) {
                return@withContext TlsOpenOutcome.Failed(TlsOpenError.NOT_HOOT)
            }
            val events = object : ConnectionEvents {
                override fun line(id: String, line: String) {
                    listener.onLine(line)
                }

                override fun closed(id: String) {
                    listener.onClosed()
                }
            }
            val id = "c${counter.incrementAndGet()}"
            val opened = Connection.open(
                id = id,
                host = request.host,
                port = request.port.toInt(),
                alpn = request.alpn,
                expected = request.expectedFingerprint,
                serverName = request.serverName,
                key = key,
                certificate = certificate,
                events = events,
            )
            when (opened) {
                is Opened.Success -> TlsOpenOutcome.Opened(
                    channel = BridgeChannel(opened.connection),
                    fingerprint = opened.fingerprint,
                    binding = opened.binding,
                )
                is Opened.Failure -> TlsOpenOutcome.Failed(errorOf(opened.error))
            }
        }

    override fun storageDir(): String = app.filesDir.absolutePath

    override fun deviceName(): String {
        val global = Settings.Global.getString(app.contentResolver, Settings.Global.DEVICE_NAME)
        return global?.takeIf { it.isNotBlank() } ?: Build.MODEL
    }

    override fun preferredLocales(): List<String> {
        val locales = app.resources.configuration.locales
        val tags = (0 until locales.size()).map { index -> locales[index].toLanguageTag() }
            .filter { it.isNotBlank() && it != Locale.ROOT.toLanguageTag() }
        return tags.ifEmpty { listOf(Locale.getDefault().toLanguageTag()) }
    }

    private fun errorOf(error: String): TlsOpenError = when (error) {
        "not-sharing" -> TlsOpenError.NOT_SHARING
        "wrong-computer" -> TlsOpenError.WRONG_COMPUTER
        "not-hoot" -> TlsOpenError.NOT_HOOT
        "local-network" -> TlsOpenError.LOCAL_NETWORK
        else -> TlsOpenError.UNREACHABLE
    }
}

/** The Rust core's view of one open connection. */
private class BridgeChannel(private val connection: Connection) : NativeTlsChannel {
    override fun startReading() {
        connection.startReading()
    }

    override fun setMaxLine(maxBytes: UInt) {
        connection.maxLine = maxBytes.toInt()
    }

    override fun sendLine(line: String) {
        connection.send(line)
    }

    override fun closeConnection() {
        connection.close()
    }
}
