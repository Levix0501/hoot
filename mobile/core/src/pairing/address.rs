//! Addresses as the user types them and the app shows them, matching
//! `parseAddress`, `formatAddress` and `parseRelayAddress` in `src/shared/remote.ts`.

use std::sync::OnceLock;

use regex::Regex;

use crate::protocol::constants::{DEFAULT_RELAY_PORT, DEFAULT_REMOTE_PORT};

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct RemoteAddress {
    pub host: String,
    pub port: u16,
}

pub type RelayAddress = RemoteAddress;

fn parse_port(text: &str) -> Option<u16> {
    static PORT: OnceLock<Regex> = OnceLock::new();
    let pattern = PORT.get_or_init(|| Regex::new(r"^\d{1,5}$").expect("valid regex"));
    if !pattern.is_match(text) {
        return None;
    }
    let value: u32 = text.parse().ok()?;
    (1..=65_535).contains(&value).then_some(value as u16)
}

/// Reads an address as the user types it, with `usual_port` when none is given.
pub fn parse_address(text: &str, usual_port: u16) -> Option<RemoteAddress> {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.chars().any(|ch| ch.is_whitespace()) {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix('[') {
        let end = rest.find(']')?;
        let host = &rest[..end];
        if !host.contains(':') {
            return None;
        }
        let rest = &rest[end + 1..];
        if rest.is_empty() {
            return Some(RemoteAddress {
                host: host.to_string(),
                port: usual_port,
            });
        }
        let port_text = rest.strip_prefix(':')?;
        return Some(RemoteAddress {
            host: host.to_string(),
            port: parse_port(port_text)?,
        });
    }
    let colons = trimmed.chars().filter(|ch| *ch == ':').count();
    if colons > 1 {
        return Some(RemoteAddress {
            host: trimmed.to_string(),
            port: usual_port,
        });
    }
    if colons == 1 {
        let (host, port_text) = trimmed.split_once(':')?;
        let port = parse_port(port_text)?;
        if host.is_empty() {
            return None;
        }
        return Some(RemoteAddress {
            host: host.to_string(),
            port,
        });
    }
    Some(RemoteAddress {
        host: trimmed.to_string(),
        port: usual_port,
    })
}

/// An address as Hoot shows it: without the port when it is `usual_port`.
pub fn format_address(address: &RemoteAddress, usual_port: u16) -> String {
    let shown = if address.host.contains(':') {
        format!("[{}]", address.host)
    } else {
        address.host.clone()
    };
    if address.port == usual_port {
        shown
    } else {
        format!("{shown}:{}", address.port)
    }
}

pub fn default_remote_port() -> u16 {
    DEFAULT_REMOTE_PORT
}

/// Whether `text` is a host as a pairing link holds it: a name or an IP address without a port.
pub fn is_bare_host(text: &str) -> bool {
    static BARE_HOST: OnceLock<Regex> = OnceLock::new();
    let pattern =
        BARE_HOST.get_or_init(|| Regex::new(r"^[A-Za-z0-9_.%:-]{1,253}$").expect("valid regex"));
    pattern.is_match(text)
}

/// Reads the address of a relay; without a port it is a relay's usual one.
pub fn parse_relay_address(text: &str) -> Option<RelayAddress> {
    let address = parse_address(text, DEFAULT_RELAY_PORT)?;
    is_bare_host(&address.host).then_some(address)
}

/// The address of a relay as Hoot shows it.
pub fn format_relay_address(address: &RelayAddress) -> String {
    format_address(address, DEFAULT_RELAY_PORT)
}

pub fn default_relay_port() -> u16 {
    DEFAULT_RELAY_PORT
}

/// Whether six digits are a pairing code as typed.
pub fn is_pairing_code(text: &str) -> bool {
    text.len() == crate::protocol::constants::PAIRING_CODE_LENGTH
        && text.bytes().all(|byte| byte.is_ascii_digit())
}

/// `decodeURIComponent`: percent-decodes UTF-8, `None` on malformed input.
pub fn decode_uri_component(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'%' => {
                let hex = |b: u8| -> Option<u8> {
                    match b {
                        b'0'..=b'9' => Some(b - b'0'),
                        b'a'..=b'f' => Some(b - b'a' + 10),
                        b'A'..=b'F' => Some(b - b'A' + 10),
                        _ => None,
                    }
                };
                if index + 2 >= bytes.len() {
                    return None;
                }
                let high = hex(bytes[index + 1])?;
                let low = hex(bytes[index + 2])?;
                out.push((high << 4) | low);
                index += 3;
            }
            byte => {
                out.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8(out).ok()
}

/// JS `encodeURIComponent`.
pub fn encode_uri_component(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        let ch = byte as char;
        let plain = ch.is_ascii_alphanumeric()
            || matches!(ch, '-' | '_' | '.' | '!' | '~' | '*' | '\'' | '(' | ')');
        if plain {
            out.push(ch);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}
