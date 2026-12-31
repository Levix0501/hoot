//! `hoot://pair?...` pairing links, matching `pairingLink`, `readPairingLink`
//! and `pairingTarget` in `src/shared/remote.ts`.

use std::collections::HashMap;
use std::sync::OnceLock;

use regex::Regex;

use super::address::{
    decode_uri_component, encode_uri_component, format_address, format_relay_address,
    is_bare_host, is_pairing_code, parse_relay_address, RelayAddress,
};
use crate::protocol::constants::{DEFAULT_REMOTE_PORT, MAX_PAIRING_LINK_HOSTS};

pub const PAIRING_LINK_START: &str = "hoot://pair?";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RelaySecret {
    pub host: String,
    pub port: u16,
    pub secret: String,
}

impl RelaySecret {
    pub fn address(&self) -> RelayAddress {
        RelayAddress {
            host: self.host.clone(),
            port: self.port,
        }
    }
}

/// What a pairing link holds.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PairingTarget {
    pub hosts: Vec<String>,
    pub port: u16,
    pub code: String,
    pub fingerprint: String,
    pub relay: Option<RelaySecret>,
}

fn fingerprint_valid(text: &str) -> bool {
    static FINGERPRINT: OnceLock<Regex> = OnceLock::new();
    let pattern = FINGERPRINT.get_or_init(|| Regex::new(r"^[0-9a-f]{64}$").expect("valid regex"));
    pattern.is_match(text)
}

fn secret_valid(text: &str) -> bool {
    static SECRET: OnceLock<Regex> = OnceLock::new();
    let pattern = SECRET.get_or_init(|| Regex::new(r"^[\w-]{16,64}$").expect("valid regex"));
    pattern.is_match(text)
}

/// The link that pairs with a computer, as its QR code holds it.
pub fn pairing_link(target: &PairingTarget) -> String {
    let mut query: Vec<String> = target
        .hosts
        .iter()
        .take(MAX_PAIRING_LINK_HOSTS)
        .map(|host| format!("h={}", encode_uri_component(host)))
        .collect();
    if target.port != DEFAULT_REMOTE_PORT {
        query.push(format!("p={}", target.port));
    }
    query.push(format!("c={}", target.code));
    query.push(format!("f={}", target.fingerprint));
    if let Some(relay) = &target.relay {
        let address = RelayAddress {
            host: relay.host.clone(),
            port: relay.port,
        };
        query.push(format!("r={}", encode_uri_component(&format_relay_address(&address))));
        query.push(format!("s={}", relay.secret));
    }
    format!("{PAIRING_LINK_START}{}", query.join("&"))
}

/// Reads the values of a query, as a router gives them too.
pub fn pairing_target(query: &HashMap<String, Vec<String>>) -> Option<PairingTarget> {
    let only = |key: &str| -> Option<&String> {
        query
            .get(key)
            .filter(|values| values.len() == 1)
            .and_then(|values| values.first())
    };
    let mut hosts: Vec<String> = Vec::new();
    for host in query.get("h").into_iter().flatten() {
        if !hosts.contains(host) {
            hosts.push(host.clone());
        }
    }
    if hosts.is_empty() || hosts.len() > MAX_PAIRING_LINK_HOSTS || !hosts.iter().all(|h| is_bare_host(h))
    {
        return None;
    }
    let port: u16 = if query.contains_key("p") {
        match only("p") {
            Some(text) if !text.is_empty() && text.len() <= 5 && text.bytes().all(|b| b.is_ascii_digit()) => {
                let value: u32 = text.parse().ok()?;
                if (1..=65_535).contains(&value) {
                    value as u16
                } else {
                    return None;
                }
            }
            _ => return None,
        }
    } else {
        DEFAULT_REMOTE_PORT
    };
    let code = only("c")?.clone();
    if !is_pairing_code(&code) {
        return None;
    }
    let fingerprint = only("f")?.clone();
    if !fingerprint_valid(&fingerprint) {
        return None;
    }
    let relay_address = parse_relay_address(only("r").map(String::as_str).unwrap_or(""));
    let secret = only("s").cloned();
    let relay = match (relay_address, secret) {
        (Some(address), Some(secret)) if secret_valid(&secret) => Some(RelaySecret {
            host: address.host,
            port: address.port,
            secret,
        }),
        _ => None,
    };
    Some(PairingTarget {
        hosts,
        port,
        code,
        fingerprint,
        relay,
    })
}

/// The first address of a pairing link, as the user knows the computer by it.
pub fn pairing_address(target: &PairingTarget) -> String {
    format_address(
        &RelayAddress {
            host: target.hosts.first().cloned().unwrap_or_default(),
            port: target.port,
        },
        DEFAULT_REMOTE_PORT,
    )
}

/// Reads a pairing link: `None` for any other text, as other QR codes hold.
pub fn read_pairing_link(text: &str) -> Option<PairingTarget> {
    let rest = text.strip_prefix(PAIRING_LINK_START)?;
    let mut query: HashMap<String, Vec<String>> = HashMap::new();
    for part in rest.split('&') {
        let (key, value) = part.split_once('=')?;
        let key = decode_uri_component(key)?;
        let value = decode_uri_component(value)?;
        query.entry(key).or_default().push(value);
    }
    pairing_target(&query)
}
