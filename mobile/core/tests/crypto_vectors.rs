//! CPace key agreement and strict RFC 5280 DER certificate assembly.

use chrono::{TimeZone, Utc};
use hoot_mobile_core::crypto::certificate::{make_certificate, public_key_info};
use hoot_mobile_core::crypto::cpace::{cpace_key, cpace_start, lv_cat, random_bytes};
use hoot_mobile_core::crypto::fingerprint::fingerprint_of;

fn seeded(seed: u8) -> impl FnMut(usize) -> Result<Vec<u8>, String> {
    let mut calls = 0u8;
    move |length| {
        calls = calls.wrapping_add(1);
        Ok(vec![seed.wrapping_add(calls); length])
    }
}

fn key_for(code: &str, binding: &[u8]) -> ([u8; 64], [u8; 32], [u8; 32]) {
    let alice = cpace_start(code.as_bytes(), binding, seeded(1), b"").unwrap();
    let bob = cpace_start(code.as_bytes(), binding, seeded(7), b"").unwrap();
    let alice_secret = alice.secret_with(&bob.share).unwrap();
    let bob_secret = bob.secret_with(&alice.share).unwrap();
    assert_eq!(alice_secret, bob_secret);
    let key = cpace_key(
        &alice_secret,
        &alice.share,
        b"alice",
        &bob.share,
        b"bob",
        b"",
    );
    (key, alice.share, bob.share)
}

#[test]
fn parties_with_the_same_code_agree() {
    let (key, _, _) = key_for("482913", &[9u8; 32]);
    let (again, _, _) = key_for("482913", &[9u8; 32]);
    assert_eq!(key, again);
    assert_ne!(key, [0u8; 64]);
}

#[test]
fn different_codes_or_bindings_do_not_agree() {
    let alice = cpace_start(b"482913", &[9u8; 32], seeded(1), b"").unwrap();
    let bob = cpace_start(b"482914", &[9u8; 32], seeded(7), b"").unwrap();
    let a = cpace_key(
        &alice.secret_with(&bob.share).unwrap(),
        &alice.share,
        b"alice",
        &bob.share,
        b"bob",
        b"",
    );
    let b = cpace_key(
        &bob.secret_with(&alice.share).unwrap(),
        &alice.share,
        b"alice",
        &bob.share,
        b"bob",
        b"",
    );
    assert_ne!(a, b);

    let other = cpace_start(b"482913", &[8u8; 32], seeded(3), b"").unwrap();
    let third = cpace_start(b"482913", &[8u8; 32], seeded(5), b"").unwrap();
    let x = cpace_key(
        &other.secret_with(&third.share).unwrap(),
        &other.share,
        b"alice",
        &third.share,
        b"bob",
        b"",
    );
    let (base, _, _) = key_for("482913", &[9u8; 32]);
    assert_ne!(x, base);
}

#[test]
fn invalid_and_identity_shares_are_rejected() {
    let party = cpace_start(b"482913", &[9u8; 32], seeded(1), b"").unwrap();
    assert_eq!(
        party.secret_with(&[0u8; 32]).unwrap_err(),
        "The share is the identity."
    );
    assert_eq!(
        party.secret_with(&[0xffu8; 32]).unwrap_err(),
        "The share is not an element."
    );
    assert_eq!(
        party.secret_with(&[0u8; 31]).unwrap_err(),
        "The share is not an element."
    );
}

#[test]
fn lv_cat_uses_leb128_lengths() {
    let small = lv_cat(&[b"abc"]);
    assert_eq!(small, vec![3, b'a', b'b', b'c']);
    let long = vec![1u8; 128];
    let encoded = lv_cat(&[&long]);
    assert_eq!(&encoded[..2], &[0x80, 0x01]);
    assert_eq!(encoded.len(), 130);
}

fn read_tlv(data: &[u8]) -> (u8, usize, usize) {
    let tag = data[0];
    let first = data[1];
    if first < 0x80 {
        (tag, 2, first as usize)
    } else {
        let count = (first & 0x7f) as usize;
        let mut length = 0usize;
        for byte in &data[2..2 + count] {
            length = (length << 8) | *byte as usize;
        }
        (tag, 2 + count, length)
    }
}

fn children(data: &[u8]) -> Vec<&[u8]> {
    let mut out = Vec::new();
    let mut index = 0;
    while index < data.len() {
        let (_, header, length) = read_tlv(&data[index..]);
        out.push(&data[index..index + header + length]);
        index += header + length;
    }
    out
}

#[test]
fn certificate_is_strict_rfc5280_der() {
    let mut point = vec![0u8; 65];
    point[0] = 0x04;
    for (index, byte) in point.iter_mut().enumerate().skip(1) {
        *byte = index as u8;
    }
    assert!(public_key_info(&[0u8; 64]).is_err());
    let now = Utc.with_ymd_and_hms(2026, 12, 31, 23, 59, 59).unwrap();
    let mut random = [0u8; 16];
    random[0] = 0x80; // high bit set; must be masked and forced nonzero
    random[1] = 0x00;
    let mut signed_tbs = Vec::new();
    let cert = make_certificate(
        &point,
        &random,
        |tbs| {
            signed_tbs = tbs.to_vec();
            Ok(vec![0x30, 0x00])
        },
        "Hoot",
        now,
    )
    .unwrap();

    let (tag, header, length) = read_tlv(&cert);
    assert_eq!(tag, 0x30);
    assert_eq!(header + length, cert.len());
    let top = children(&cert[header..]);
    assert_eq!(top.len(), 3);
    assert_eq!(top[0], signed_tbs.as_slice());

    let tbs = children(&top[0][read_tlv(top[0]).1..]);
    // version, serial, algorithm, issuer, validity, subject, spki, extensions
    assert_eq!(tbs.len(), 8);
    assert_eq!(tbs[0][0], 0xa0);
    // serial: INTEGER, positive, first byte not zero, two's complement positive
    let (serial_tag, serial_header, serial_len) = read_tlv(tbs[1]);
    assert_eq!(serial_tag, 0x02);
    let serial = &tbs[1][serial_header..serial_header + serial_len];
    assert!(serial[0] & 0x80 == 0);
    assert_ne!(serial[0], 0);
    assert!(serial_len == 16 || serial_len == 17);
    // validity: UTCTime for 2026 (a day before: 2026-12-30) and GeneralizedTime for 9999
    let validity = children(&tbs[4][read_tlv(tbs[4]).1..]);
    assert_eq!(validity[0][0], 0x17);
    assert_eq!(&validity[0][2..], b"261230235959Z");
    assert_eq!(validity[1][0], 0x18);
    assert_eq!(&validity[1][2..], b"99991231235959Z");
    // subject common name UTF8String "Hoot"
    assert!(tbs[5].windows(4).any(|w| w == b"Hoot"));
    // SPKI holds the uncompressed point in a BIT STRING with zero unused bits.
    let spki = children(&tbs[6][read_tlv(tbs[6]).1..]);
    assert_eq!(spki.len(), 2);
    let bit = spki[1];
    let (bit_tag, bit_header, bit_len) = read_tlv(bit);
    assert_eq!(bit_tag, 0x03);
    assert_eq!(bit_len, 66);
    assert_eq!(bit[bit_header], 0x00);
    assert_eq!(&bit[bit_header + 1..bit_header + 66], point.as_slice());
    // signature algorithm and BIT STRING of the signature
    assert_eq!(top[1][0], 0x30);
    assert_eq!(top[2][0], 0x03);

    let fingerprint = fingerprint_of(&cert);
    assert_eq!(fingerprint.len(), 64);
    assert!(fingerprint.chars().all(|ch| ch.is_ascii_hexdigit() && !ch.is_ascii_uppercase()));
}

#[test]
fn random_bytes_vary() {
    let a = random_bytes(32).unwrap();
    let b = random_bytes(32).unwrap();
    assert_eq!(a.len(), 32);
    assert_ne!(a, b);
}
