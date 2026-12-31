import Foundation
import Security

enum IdentityError: Error, CustomStringConvertible {
  case noKey
  case noCertificate
  case notOfTheKey
  case invalidCertificate
  case keychain(OSStatus)

  var description: String {
    switch self {
    case .noKey: return "The phone has no key."
    case .noCertificate: return "The phone has no certificate."
    case .notOfTheKey: return "The certificate is not of the key."
    case .invalidCertificate: return "The certificate cannot be read."
    case .keychain(let status): return "The keychain answered \(status)."
    }
  }
}

/**
 * The phone's identity: a P-256 key in the keychain, and the self-signed
 * certificate of it, which the JavaScript side builds and has the key
 * sign. Together in the keychain they make the identity TLS shows.
 * Computers know the phone by the certificate's fingerprint.
 */
enum Identity {
  private static let tag = Data("dev.hootcode.mobile.identity".utf8)
  private static let label = "Hoot identity"
  private static let lock = NSLock()

  private static func privateKey() throws -> SecKey? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassKey,
      kSecAttrApplicationTag as String: tag,
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecReturnRef as String: true,
    ]
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let item else { throw IdentityError.keychain(status) }
    return (item as! SecKey)
  }

  private static func makeKey() throws -> SecKey {
    deleteCertificate()
    let attributes: [String: Any] = [
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecAttrKeySizeInBits as String: 256,
      kSecPrivateKeyAttrs as String: [
        kSecAttrIsPermanent as String: true,
        kSecAttrApplicationTag as String: tag,
        kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
      ] as [String: Any],
    ]
    var error: Unmanaged<CFError>?
    guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, &error) else {
      throw error!.takeRetainedValue() as Error
    }
    return key
  }

  private static func point(of key: SecKey) throws -> Data {
    var error: Unmanaged<CFError>?
    guard let data = SecKeyCopyExternalRepresentation(key, &error) as Data? else {
      throw error!.takeRetainedValue() as Error
    }
    return data
  }

  /** The key's public point, uncompressed: the key is made first if there is none. */
  static func publicPoint() throws -> Data {
    lock.lock()
    defer { lock.unlock() }
    let key = try privateKey() ?? makeKey()
    guard let publicKey = SecKeyCopyPublicKey(key) else { throw IdentityError.noKey }
    return try point(of: publicKey)
  }

  /** An ECDSA signature by the key over the SHA-256 of `data`, in DER. */
  static func sign(_ data: Data) throws -> Data {
    guard let key = try privateKey() else { throw IdentityError.noKey }
    var error: Unmanaged<CFError>?
    guard
      let signature = SecKeyCreateSignature(
        key, .ecdsaSignatureMessageX962SHA256, data as CFData, &error) as Data?
    else {
      throw error!.takeRetainedValue() as Error
    }
    return signature
  }

  private static func certificateItem() throws -> SecCertificate? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassCertificate,
      kSecAttrLabel as String: label,
      kSecReturnRef as String: true,
    ]
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let item else { throw IdentityError.keychain(status) }
    return (item as! SecCertificate)
  }

  /** The certificate, in DER, once one is set. */
  static func certificate() throws -> Data? {
    guard let certificate = try certificateItem() else { return nil }
    return SecCertificateCopyData(certificate) as Data
  }

  /** Keeps a certificate, which must be of the key. */
  static func setCertificate(_ der: Data) throws {
    lock.lock()
    defer { lock.unlock() }
    guard let certificate = SecCertificateCreateWithData(nil, der as CFData) else {
      throw IdentityError.invalidCertificate
    }
    guard let key = try privateKey(), let publicKey = SecKeyCopyPublicKey(key) else {
      throw IdentityError.noKey
    }
    guard let certificateKey = SecCertificateCopyKey(certificate),
      try point(of: certificateKey) == point(of: publicKey)
    else {
      throw IdentityError.notOfTheKey
    }
    deleteCertificate()
    let attributes: [String: Any] = [
      kSecClass as String: kSecClassCertificate,
      kSecValueRef as String: certificate,
      kSecAttrLabel as String: label,
      kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
    ]
    let status = SecItemAdd(attributes as CFDictionary, nil)
    guard status == errSecSuccess else { throw IdentityError.keychain(status) }
  }

  /**
   * The identity TLS shows: the keychain pairs the certificate with the key
   * whose public key it holds.
   */
  static func secIdentity() throws -> SecIdentity {
    guard let der = try certificate() else { throw IdentityError.noCertificate }
    let query: [String: Any] = [
      kSecClass as String: kSecClassIdentity,
      kSecReturnRef as String: true,
      kSecMatchLimit as String: kSecMatchLimitAll,
    ]
    var items: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &items)
    if status == errSecItemNotFound { throw IdentityError.noCertificate }
    guard status == errSecSuccess, let found = items as? [Any] else {
      throw IdentityError.keychain(status)
    }
    for item in found {
      let identity = item as! SecIdentity
      var certificate: SecCertificate?
      if SecIdentityCopyCertificate(identity, &certificate) == errSecSuccess, let certificate,
        SecCertificateCopyData(certificate) as Data == der
      {
        return identity
      }
    }
    throw IdentityError.noCertificate
  }

  private static func deleteCertificate() {
    SecItemDelete(
      [kSecClass as String: kSecClassCertificate, kSecAttrLabel as String: label] as CFDictionary)
  }

  static func reset() {
    lock.lock()
    defer { lock.unlock() }
    deleteCertificate()
    SecItemDelete(
      [kSecClass as String: kSecClassKey, kSecAttrApplicationTag as String: tag] as CFDictionary)
  }
}
