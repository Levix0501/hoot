//! CPace over Ristretto255 with SHA-512, draft-irtf-cfrg-cpace, in its
//! initiator-responder form, as the desktop's `cpace.ts` runs it.

use curve25519_dalek::ristretto::{CompressedRistretto, RistrettoPoint};
use curve25519_dalek::scalar::Scalar;
use curve25519_dalek::traits::Identity;
use sha2::{Digest, Sha512};
use subtle::ConstantTimeEq;

const DSI: &[u8] = b"CPaceRistretto255";
/// The block size of SHA-512, which the generator string pads to.
const S_IN_BYTES: usize = 128;

pub fn prepend_length(data: &[u8]) -> Vec<u8> {
    let mut bytes = Vec::new();
    let mut length = data.len();
    loop {
        let mut byte = (length & 0x7f) as u8;
        length /= 128;
        if length > 0 {
            byte |= 0x80;
        }
        bytes.push(byte);
        if length == 0 {
            break;
        }
    }
    bytes.extend_from_slice(data);
    bytes
}

/// Byte strings, each after its length in LEB128.
pub fn lv_cat(items: &[&[u8]]) -> Vec<u8> {
    let mut out = Vec::new();
    for item in items {
        out.extend_from_slice(&prepend_length(item));
    }
    out
}

fn generator_string(prs: &[u8], ci: &[u8], sid: &[u8]) -> Vec<u8> {
    let used = 1 + prepend_length(prs).len() + prepend_length(DSI).len();
    let padding = S_IN_BYTES.saturating_sub(used);
    let zeros = vec![0u8; padding];
    lv_cat(&[DSI, prs, &zeros, ci, sid])
}

fn generator(prs: &[u8], ci: &[u8], sid: &[u8]) -> RistrettoPoint {
    let hash: [u8; 64] = Sha512::digest(generator_string(prs, ci, sid)).into();
    RistrettoPoint::from_uniform_bytes(&hash)
}

fn random_scalar<F>(mut random: F) -> Result<Scalar, String>
where
    F: FnMut(usize) -> Result<Vec<u8>, String>,
{
    loop {
        let bytes = random(64)?;
        if bytes.len() != 64 {
            return Err("Not 64 random bytes.".to_string());
        }
        let mut wide = [0u8; 64];
        wide.copy_from_slice(&bytes);
        let scalar = Scalar::from_bytes_mod_order_wide(&wide);
        if scalar != Scalar::ZERO {
            return Ok(scalar);
        }
    }
}

/// One party's side of a run: its share, and the secret it makes of the other's.
pub struct CpaceParty {
    pub share: [u8; 32],
    scalar: Scalar,
}

impl CpaceParty {
    pub fn secret_with(&self, other_share: &[u8]) -> Result<[u8; 32], String> {
        let other = if other_share.len() == 32 {
            let mut bytes = [0u8; 32];
            bytes.copy_from_slice(other_share);
            CompressedRistretto(bytes)
                .decompress()
                .ok_or_else(|| "The share is not an element.".to_string())?
        } else {
            return Err("The share is not an element.".to_string());
        };
        let secret = other * self.scalar;
        let identity = bool::from(secret.ct_eq(&RistrettoPoint::identity()));
        if identity {
            return Err("The share is the identity.".to_string());
        }
        Ok(secret.compress().to_bytes())
    }
}

/// Starts a run with the shared secret `prs`, channel identifier `ci` and session id `sid`.
pub fn cpace_start<F>(
    prs: &[u8],
    ci: &[u8],
    mut random: F,
    sid: &[u8],
) -> Result<CpaceParty, String>
where
    F: FnMut(usize) -> Result<Vec<u8>, String>,
{
    let scalar = random_scalar(&mut random)?;
    let share = (generator(prs, ci, sid) * scalar).compress().to_bytes();
    Ok(CpaceParty {
        share,
        scalar,
    })
}

/// The intermediate session key: of the secret, and of each party's share and
/// associated data, the initiator's first.
pub fn cpace_key(
    secret: &[u8],
    initiator_share: &[u8],
    initiator_ad: &[u8],
    responder_share: &[u8],
    responder_ad: &[u8],
    sid: &[u8],
) -> [u8; 64] {
    let isk: Vec<u8> = b"CPaceRistretto255_ISK".to_vec();
    let mut input = lv_cat(&[&isk, sid, secret]);
    input.extend_from_slice(&lv_cat(&[initiator_share, initiator_ad]));
    input.extend_from_slice(&lv_cat(&[responder_share, responder_ad]));
    Sha512::digest(input).into()
}

/// OS random bytes, as the phone's random source provides.
pub fn random_bytes(length: usize) -> Result<Vec<u8>, String> {
    let mut bytes = vec![0u8; length];
    getrandom::getrandom(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes)
}
