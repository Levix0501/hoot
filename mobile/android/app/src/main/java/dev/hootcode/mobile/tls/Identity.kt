package dev.hootcode.mobile.tls

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.ByteArrayInputStream
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.PublicKey
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec

/**
 * The phone's identity: a P-256 key in the Android Keystore, which never
 * leaves it, and the self-signed certificate of it, which the JavaScript
 * side builds and has the key sign. Computers know the phone by the
 * certificate's fingerprint.
 */
internal class Identity(context: Context) {
  private val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

  private fun keyStore(): KeyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

  /** The key's public point, uncompressed: the key is made first if there is none. */
  @Synchronized
  fun publicPoint(): ByteArray {
    val publicKey = keyStore().getCertificate(ALIAS)?.publicKey ?: generate()
    return uncompressed(publicKey as ECPublicKey)
  }

  private fun generate(): PublicKey {
    preferences.edit().remove(CERTIFICATE).commit()
    val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KEYSTORE)
    generator.initialize(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
        // SHA-256 for the certificate; none for TLS, which signs what it hashed itself.
        .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256)
        .build(),
    )
    return generator.generateKeyPair().public
  }

  fun privateKey(): PrivateKey? = keyStore().getKey(ALIAS, null) as? PrivateKey

  /** An ECDSA signature by the key over the SHA-256 of `data`, in DER. */
  fun sign(data: ByteArray): ByteArray {
    val key = privateKey() ?: throw IllegalStateException("The phone has no key.")
    return Signature.getInstance("SHA256withECDSA").run {
      initSign(key)
      update(data)
      sign()
    }
  }

  /** The certificate, in DER, once one is set. */
  fun certificateBytes(): ByteArray? =
    preferences.getString(CERTIFICATE, null)?.let { Base64.decode(it, Base64.DEFAULT) }

  fun certificate(): X509Certificate? = certificateBytes()?.let(::parse)

  /** Keeps a certificate, which must be of the key. */
  @Synchronized
  fun setCertificate(der: ByteArray) {
    val certificate = parse(der)
    val publicKey =
      keyStore().getCertificate(ALIAS)?.publicKey
        ?: throw IllegalStateException("The phone has no key.")
    val ours = uncompressed(publicKey as ECPublicKey)
    val theirs = (certificate.publicKey as? ECPublicKey)?.let(::uncompressed)
    require(theirs != null && ours.contentEquals(theirs)) { "The certificate is not of the key." }
    preferences.edit().putString(CERTIFICATE, Base64.encodeToString(der, Base64.NO_WRAP)).commit()
  }

  @Synchronized
  fun reset() {
    preferences.edit().remove(CERTIFICATE).commit()
    keyStore().deleteEntry(ALIAS)
  }

  companion object {
    private const val KEYSTORE = "AndroidKeyStore"
    private const val ALIAS = "hoot-identity"
    private const val PREFERENCES = "hoot-tls"
    private const val CERTIFICATE = "certificate"

    private fun parse(der: ByteArray): X509Certificate =
      CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(der))
        as X509Certificate

    /** A public point as 65 bytes: 4, then its coordinates. */
    fun uncompressed(key: ECPublicKey): ByteArray {
      val point = ByteArray(65)
      point[0] = 4
      coordinate(key.w.affineX).copyInto(point, 1)
      coordinate(key.w.affineY).copyInto(point, 33)
      return point
    }

    /** A coordinate as 32 bytes, big-endian. */
    private fun coordinate(value: BigInteger): ByteArray {
      val bytes = value.toByteArray()
      return when {
        bytes.size == 32 -> bytes
        bytes.size > 32 -> bytes.copyOfRange(bytes.size - 32, bytes.size)
        else -> ByteArray(32 - bytes.size) + bytes
      }
    }
  }
}
