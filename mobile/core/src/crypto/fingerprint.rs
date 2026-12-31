//! SHA-256 fingerprints of certificates, in lowercase hex.

use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

pub fn fingerprint_of(der: &[u8]) -> String {
    hex::encode(Sha256::digest(der))
}

/// Constant-time equality of two byte strings.
pub fn same_bytes(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && bool::from(a.ct_eq(b))
}

/// Constant-time equality of two hex fingerprints, compared as text.
pub fn same_fingerprint(a: &str, b: &str) -> bool {
    same_bytes(a.as_bytes(), b.as_bytes())
}
