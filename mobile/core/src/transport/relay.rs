//! Which names ask a relay for a computer, matching `src/shared/relay.ts`.

use std::sync::OnceLock;

use regex::Regex;

/// The part of a server name that asks a relay for a computer: half the fingerprint.
pub fn computer_name(fingerprint: &str) -> &str {
    let end = fingerprint
        .char_indices()
        .nth(32)
        .map(|(index, _)| index)
        .unwrap_or(fingerprint.len());
    &fingerprint[..end]
}

/// A host that can be in a server name (RFC 6066), 1..=220 characters.
fn valid_host_name(host: &str) -> bool {
    static HOST_NAME: OnceLock<Regex> = OnceLock::new();
    let pattern = HOST_NAME.get_or_init(|| {
        Regex::new(r"^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z](?:[a-z0-9-]*[a-z0-9])?$")
            .expect("valid regex")
    });
    !host.is_empty() && host.chars().count() <= 220 && pattern.is_match(host)
}

/// The server name that asks the relay at `host` for the computer called `name`.
pub fn relay_server_name(name: &str, host: &str) -> String {
    let own = host.to_lowercase();
    let suffix = if valid_host_name(&own) {
        own
    } else {
        "hoot".to_string()
    };
    format!("{name}.{suffix}")
}
