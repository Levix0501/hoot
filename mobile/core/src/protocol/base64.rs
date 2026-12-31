//! Base64 as the phone's lines carry it: padded like Node's Buffer, decoded
//! with the same tolerance as `fromBase64` in `mobile/src/remote/bytes.ts`.

const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Bytes in base64, padded.
pub fn to_base64(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let a = chunk[0];
        let b = chunk.get(1).copied();
        let c = chunk.get(2).copied();
        out.push(ALPHABET[(a >> 2) as usize] as char);
        out.push(ALPHABET[(((a & 0x03) << 4) | ((b.unwrap_or(0)) >> 4)) as usize] as char);
        out.push(match b {
            Some(b) => ALPHABET[(((b & 0x0f) << 2) | ((c.unwrap_or(0)) >> 6)) as usize] as char,
            None => '=',
        });
        out.push(match c {
            Some(c) => ALPHABET[(c & 0x3f) as usize] as char,
            None => '=',
        });
    }
    out
}

fn value_of(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

/// The bytes of base64, padded or not; `None` for text that is not base64.
pub fn from_base64(text: &str) -> Option<Vec<u8>> {
    let trimmed = {
        let mut unpadded = text;
        if let Some(stripped) = unpadded.strip_suffix("==") {
            unpadded = stripped;
        } else if let Some(stripped) = unpadded.strip_suffix('=') {
            unpadded = stripped;
        }
        unpadded
    };
    if trimmed.len() % 4 == 1 {
        return None;
    }
    if text.len() != trimmed.len() && !text.len().is_multiple_of(4) {
        return None;
    }
    let mut bytes = Vec::with_capacity(trimmed.len() * 3 / 4);
    let mut bits: u32 = 0;
    let mut count: u32 = 0;
    for byte in trimmed.bytes() {
        let value = value_of(byte)? as u32;
        bits = ((bits << 6) | value) & 0x3fff;
        count += 6;
        if count >= 8 {
            count -= 8;
            bytes.push(((bits >> count) & 0xff) as u8);
        }
    }
    Some(bytes)
}
