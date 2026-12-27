package dev.hootcode.tls

import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class ConnectOptions : Record {
  @Field val host: String = ""

  @Field val port: Int = 0

  @Field val alpn: String = ""

  @Field val fingerprint: String? = null

  @Field val serverName: String? = null
}

/** The phone's TLS for the protocol between Hoots; see `index.ts`. */
class HootTlsModule : Module() {
  private val connections = ConcurrentHashMap<String, Connection>()

  /** Where connections are opened, each on a thread while it blocks. */
  private val opener = Executors.newCachedThreadPool()

  private val identity by lazy {
    Identity(appContext.reactContext ?: throw Exceptions.ReactContextLost())
  }

  private val events =
    object : ConnectionEvents {
      override fun line(id: String, line: String) {
        sendEvent("onLine", mapOf("id" to id, "line" to line))
      }

      override fun closed(id: String) {
        connections.remove(id)
        sendEvent("onClose", mapOf("id" to id))
      }
    }

  override fun definition() = ModuleDefinition {
    Name("HootTls")

    Events("onLine", "onClose")

    AsyncFunction("identity") {
      val publicKey = identity.publicPoint()
      mapOf("publicKey" to encode(publicKey), "certificate" to identity.certificateBytes()?.let(::encode))
    }

    AsyncFunction("sign") { data: String -> encode(identity.sign(decode(data))) }

    AsyncFunction("setCertificate") { der: String -> identity.setCertificate(decode(der)) }

    AsyncFunction("resetIdentity") { identity.reset() }

    AsyncFunction("connect") { options: ConnectOptions, promise: Promise ->
      opener.execute {
        try {
          val key = identity.privateKey() ?: throw IllegalStateException("The phone has no key.")
          val certificate =
            identity.certificate() ?: throw IllegalStateException("The phone has no certificate.")
          val id = UUID.randomUUID().toString()
          when (
            val opened =
              Connection.open(
                id,
                options.host,
                options.port,
                options.alpn,
                options.fingerprint,
                options.serverName,
                key,
                certificate,
                events,
              )
          ) {
            is Opened.Success -> {
              connections[id] = opened.connection
              promise.resolve(
                mapOf(
                  "ok" to true,
                  "id" to id,
                  "fingerprint" to opened.fingerprint,
                  "binding" to encode(opened.binding),
                ),
              )
            }
            is Opened.Failure -> promise.resolve(mapOf("ok" to false, "error" to opened.error))
          }
        } catch (error: Exception) {
          promise.reject("ERR_HOOT_TLS", error.message, error)
        }
      }
    }

    Function("startReading") { id: String -> connections[id]?.startReading() }

    Function("send") { id: String, line: String -> connections[id]?.send(line) }

    Function("setMaxLine") { id: String, bytes: Int -> connections[id]?.maxLine = bytes }

    Function("close") { id: String -> connections[id]?.close() }

    OnDestroy {
      for (connection in connections.values) connection.close()
      opener.shutdownNow()
    }
  }

  private fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)

  private fun decode(text: String): ByteArray = Base64.decode(text, Base64.DEFAULT)
}
