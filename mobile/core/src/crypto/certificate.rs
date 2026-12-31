//! Self-signed X.509 DER certificates of a P-256 key, strictly as RFC 5280 has
//! them so that desktop BoringSSL accepts them. Port of `certificate.ts`.

use chrono::{DateTime, Duration, Utc};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum CertificateError {
    #[error("Not an uncompressed P-256 point.")]
    NotAPoint,
    #[error("A serial number takes 16 random bytes.")]
    BadRandom,
}

fn element(tag: u8, contents: &[u8]) -> Vec<u8> {
    let length = contents.len();
    let mut out = Vec::with_capacity(length + 8);
    out.push(tag);
    if length < 0x80 {
        out.push(length as u8);
    } else {
        let mut bytes = Vec::new();
        let mut rest = length;
        while rest > 0 {
            bytes.insert(0, (rest % 256) as u8);
            rest /= 256;
        }
        out.push(0x80 | bytes.len() as u8);
        out.extend_from_slice(&bytes);
    }
    out.extend_from_slice(contents);
    out
}

fn concat(items: &[Vec<u8>]) -> Vec<u8> {
    items.iter().flat_map(|item| item.iter().copied()).collect()
}

fn sequence(items: &[Vec<u8>]) -> Vec<u8> {
    element(0x30, &concat(items))
}

fn set(items: &[Vec<u8>]) -> Vec<u8> {
    element(0x31, &concat(items))
}

/// A positive INTEGER of these big-endian bytes, in its shortest form.
fn integer(value: &[u8]) -> Vec<u8> {
    let mut start = 0;
    while start < value.len().saturating_sub(1) && value[start] == 0 {
        start += 1;
    }
    let bytes = &value[start..];
    if bytes.first().is_some_and(|b| b & 0x80 != 0) {
        let mut sign = vec![0u8];
        sign.extend_from_slice(bytes);
        element(0x02, &sign)
    } else {
        element(0x02, bytes)
    }
}

fn object_identifier(dotted: &str) -> Vec<u8> {
    let arcs: Vec<u64> = dotted.split('.').filter_map(|part| part.parse().ok()).collect();
    let mut bytes = Vec::new();
    if arcs.len() >= 2 {
        bytes.push((arcs[0] * 40 + arcs[1]) as u8);
        for &arc in &arcs[2..] {
            let mut groups = Vec::new();
            let mut value = arc;
            loop {
                groups.insert(0, (value % 128) as u8);
                if value < 128 {
                    break;
                }
                value /= 128;
            }
            let count = groups.len();
            for (index, group) in groups.into_iter().enumerate() {
                bytes.push(if index + 1 < count { group | 0x80 } else { group });
            }
        }
    }
    element(0x06, &bytes)
}

fn bit_string(bytes: &[u8]) -> Vec<u8> {
    let mut contents = vec![0u8];
    contents.extend_from_slice(bytes);
    element(0x03, &contents)
}

/// A time as RFC 5280 has it: UTCTime through 2049, GeneralizedTime from 2050.
fn time(date: DateTime<Utc>) -> Vec<u8> {
    let digits = date.format("%Y%m%d%H%M%S").to_string();
    if date.format("%Y").to_string().parse::<i32>().unwrap_or(0) < 2050 {
        element(0x17, format!("{}Z", &digits[2..]).as_bytes())
    } else {
        element(0x18, format!("{digits}Z").as_bytes())
    }
}

fn name(common_name: &str) -> Vec<u8> {
    sequence(&[set(&[sequence(&[
        object_identifier("2.5.4.3"),
        element(0x0c, common_name.as_bytes()),
    ])])])
}

fn ecdsa_with_sha256() -> Vec<u8> {
    sequence(&[object_identifier("1.2.840.10045.4.3.2")])
}

fn p256_public_key() -> Vec<u8> {
    sequence(&[
        object_identifier("1.2.840.10045.2.1"),
        object_identifier("1.2.840.10045.3.1.7"),
    ])
}

const POINT_LENGTH: usize = 65;

/// A P-256 public key as a certificate holds it (SubjectPublicKeyInfo).
pub fn public_key_info(point: &[u8]) -> Result<Vec<u8>, CertificateError> {
    if point.len() != POINT_LENGTH || point[0] != 0x04 {
        return Err(CertificateError::NotAPoint);
    }
    Ok(sequence(&[p256_public_key(), bit_string(point)]))
}

fn serial_number(random: &[u8]) -> Result<Vec<u8>, CertificateError> {
    if random.len() != 16 {
        return Err(CertificateError::BadRandom);
    }
    let mut bytes = random.to_vec();
    bytes[0] = (bytes[0] & 0x7f) | 0x01;
    Ok(integer(&bytes))
}

/// Builds the self-signed certificate, signed by `sign` over its tbs DER.
pub fn make_certificate<F>(
    public_key: &[u8],
    random: &[u8],
    sign: F,
    common_name: &str,
    now: DateTime<Utc>,
) -> Result<Vec<u8>, String>
where
    F: FnOnce(&[u8]) -> Result<Vec<u8>, String>,
{
    let subject = name(common_name);
    let spki = public_key_info(public_key).map_err(|e| e.to_string())?;
    let serial = serial_number(random).map_err(|e| e.to_string())?;
    let algorithm = ecdsa_with_sha256();
    let not_before = time(now - Duration::seconds(86_400));
    let not_after = DateTime::<Utc>::from_timestamp(253402300799, 0)
        .map(time)
        .ok_or_else(|| "Invalid expiration time".to_string())?;
    let version = element(0xa0, &integer(&[2]));
    let extensions = element(
        0xa3,
        &sequence(&[sequence(&[
            object_identifier("2.5.29.19"),
            element(0x04, &sequence(&[])),
        ])]),
    );
    let tbs = sequence(&[
        version,
        serial,
        algorithm.clone(),
        subject.clone(),
        sequence(&[not_before, not_after]),
        subject,
        spki,
        extensions,
    ]);
    let signature = sign(&tbs)?;
    Ok(sequence(&[tbs, algorithm, bit_string(&signature)]))
}
