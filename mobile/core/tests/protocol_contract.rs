//! Protocol constants, names, base64, addresses and pairing links.

use std::collections::HashMap;

use hoot_mobile_core::pairing::address::*;
use hoot_mobile_core::pairing::link::*;
use hoot_mobile_core::protocol::base64::{from_base64, to_base64};
use hoot_mobile_core::protocol::clean_name::clean_name;
use hoot_mobile_core::protocol::constants::*;
use hoot_mobile_core::transport::relay::*;

#[test]
fn constants_match_the_desktop() {
    assert_eq!(PROTOCOL_VERSION, 1);
    assert_eq!(SESSION_PROTOCOL, "hoot");
    assert_eq!(PAIRING_PROTOCOL, "hoot-pair");
    assert_eq!(DEFAULT_REMOTE_PORT, 4668);
    assert_eq!(DEFAULT_RELAY_PORT, 4678);
    assert_eq!(MAX_SESSION_LINE, 64 * 1024 * 1024);
    assert_eq!(MAX_GREETING_LINE, 4_096);
    assert_eq!(MAX_PAIRING_LINE, 4_096);
    assert_eq!(BYTES_PER_CHARACTER, 3);
    assert_eq!(GREETING_TIMEOUT_MS, 15_000);
    assert_eq!(PAIRING_STEP_TIMEOUT_MS, 15_000);
    assert_eq!(CALL_TIMEOUT_MS, 30_000);
    assert_eq!(PING_INTERVAL_MS, 15_000);
    assert_eq!(IDLE_TIMEOUT_MS, 45_000);
    assert_eq!(RELAY_DELAY_MS, 500);
    assert_eq!(RELAY_RETRY_MS, 2_000);
    assert_eq!(RETRY_DELAYS_MS, [1_000, 2_000, 5_000, 10_000, 20_000, 30_000]);
    assert_eq!(MAX_NAME_LENGTH, 100);
    assert_eq!(MAX_LISTED, 10_000);
    assert_eq!(MAX_HOSTS, 16);
    assert_eq!(MAX_PAIRING_LINK_HOSTS, 8);
    assert_eq!(PAIRING_CODE_LENGTH, 6);
    assert_eq!(CHAT_VIEW_ROWS, 400);
    assert_eq!(MAX_CHAT_VIEW_ROWS, 4_000);
    assert_eq!(SHORT_TURN_MS, 1_000.0);
    assert_eq!(DEFAULT_SESSION_COLS, 120);
    assert_eq!(DEFAULT_SESSION_ROWS, 40);
    assert_eq!(ARRIVAL_MS_COMMAND, 1_500);
    assert_eq!(ARRIVAL_MS_MESSAGE, 15_000);
    assert_eq!(HOST_EVENTS.len(), 14);
    assert_eq!(UNTIMED_HOST_CALLS.len(), 12);
    assert_eq!(older_hoot(2), OlderHoot::UpdateHere);
    assert_eq!(older_hoot(1), OlderHoot::UpdateThere);
    assert_eq!(older_hoot(0), OlderHoot::UpdateThere);
}

#[test]
fn clean_name_strips_controls_and_clamps() {
    assert_eq!(clean_name("  Mac mini  "), "Mac mini");
    assert_eq!(clean_name("a\u{0000}b\u{202e}c"), "abc");
    assert_eq!(clean_name("\u{200f}hidden"), "hidden");
    assert_eq!(clean_name("   "), "Computer");
    assert_eq!(clean_name(""), "Computer");
    let long = "π".repeat(150);
    assert_eq!(clean_name(&long).chars().count(), 100);
    assert_eq!(clean_name("a\u{feff}"), "a");
}

#[test]
fn base64_round_trips_and_validates() {
    assert_eq!(to_base64(b"hello"), "aGVsbG8=");
    assert_eq!(from_base64("aGVsbG8=").unwrap(), b"hello");
    assert_eq!(from_base64("aGVsbG8").unwrap(), b"hello");
    assert_eq!(from_base64("").unwrap(), Vec::<u8>::new());
    assert!(from_base64("a").is_none());
    assert!(from_base64("a===").is_none());
    assert!(from_base64("ab$=").is_none());
    let bytes: Vec<u8> = (0..=255).collect();
    assert_eq!(from_base64(&to_base64(&bytes)).unwrap(), bytes);
}

#[test]
fn addresses_parse_and_format() {
    assert_eq!(
        parse_address("192.168.1.20", 4668),
        Some(RemoteAddress {
            host: "192.168.1.20".into(),
            port: 4668
        })
    );
    assert_eq!(
        parse_address("192.168.1.20:5000", 4668),
        Some(RemoteAddress {
            host: "192.168.1.20".into(),
            port: 5000
        })
    );
    assert_eq!(
        parse_address("[fd00::5]", 4668),
        Some(RemoteAddress {
            host: "fd00::5".into(),
            port: 4668
        })
    );
    assert_eq!(
        parse_address("[fd00::5]:1234", 4668),
        Some(RemoteAddress {
            host: "fd00::5".into(),
            port: 1234
        })
    );
    assert_eq!(
        parse_address("fd00::5", 4668),
        Some(RemoteAddress {
            host: "fd00::5".into(),
            port: 4668
        })
    );
    assert!(parse_address("", 4668).is_none());
    assert!(parse_address("host name", 4668).is_none());
    assert!(parse_address("host:0", 4668).is_none());
    assert!(parse_address("host:70000", 4668).is_none());
    assert!(parse_address(":4668", 4668).is_none());
    assert!(parse_address("[::1", 4668).is_none());
    assert!(parse_address("[host]", 4668).is_none());
    assert_eq!(
        format_address(
            &RemoteAddress {
                host: "192.168.1.20".into(),
                port: 4668
            },
            4668
        ),
        "192.168.1.20"
    );
    assert_eq!(
        format_address(
            &RemoteAddress {
                host: "fd00::5".into(),
                port: 5000
            },
            4668
        ),
        "[fd00::5]:5000"
    );
    assert_eq!(
        parse_relay_address("relay.example.com"),
        Some(RemoteAddress {
            host: "relay.example.com".into(),
            port: 4678
        })
    );
    assert!(parse_relay_address("relay.example.com:x").is_none());
}

#[test]
fn relay_names_follow_rfc6066() {
    let fingerprint = "ab".repeat(32);
    assert_eq!(computer_name(&fingerprint), "ab".repeat(16));
    assert_eq!(
        relay_server_name("0123456789abcdef0123456789abcdef", "Relay.Example.com"),
        "0123456789abcdef0123456789abcdef.relay.example.com"
    );
    assert_eq!(
        relay_server_name("0123456789abcdef0123456789abcdef", "1.2.3.4"),
        "0123456789abcdef0123456789abcdef.hoot"
    );
    assert_eq!(
        relay_server_name("0123456789abcdef0123456789abcdef", "fd00::5"),
        "0123456789abcdef0123456789abcdef.hoot"
    );
    let long = format!("{}.example.com", "a".repeat(230));
    assert_eq!(
        relay_server_name("0123456789abcdef0123456789abcdef", &long),
        "0123456789abcdef0123456789abcdef.hoot"
    );
}

#[test]
fn pairing_links_round_trip() {
    let target = PairingTarget {
        hosts: vec!["192.168.1.20".into(), "100.101.102.103".into()],
        port: 4668,
        code: "482913".into(),
        fingerprint: "ab".repeat(32),
        relay: None,
    };
    let link = pairing_link(&target);
    assert_eq!(
        link,
        format!(
            "hoot://pair?h=192.168.1.20&h=100.101.102.103&c=482913&f={}",
            "ab".repeat(32)
        )
    );
    assert_eq!(read_pairing_link(&link), Some(target.clone()));
    assert_eq!(pairing_address(&target), "192.168.1.20");

    let with_relay = PairingTarget {
        hosts: vec!["192.168.1.20".into()],
        port: 5000,
        code: "123456".into(),
        fingerprint: "cd".repeat(32),
        relay: Some(RelaySecret {
            host: "relay.example.com".into(),
            port: 4678,
            secret: "abcdefghijklmnop".into(),
        }),
    };
    let link = pairing_link(&with_relay);
    assert!(link.contains("p=5000"));
    assert!(link.contains("r=relay.example.com&s=abcdefghijklmnop"));
    assert_eq!(read_pairing_link(&link), Some(with_relay));
}

#[test]
fn pairing_links_reject_what_is_not_one() {
    assert!(read_pairing_link("https://pair?h=1.2.3.4").is_none());
    assert!(read_pairing_link("hoot://pair?h=1.2.3.4&c=12345&f=x").is_none());
    assert!(read_pairing_link(&format!(
        "hoot://pair?h=1.2.3.4&c=123456&f={}",
        "zz".repeat(32)
    ))
    .is_none());
    // An unknown parameter is passed over.
    let ok = read_pairing_link(&format!(
        "hoot://pair?h=1.2.3.4&c=123456&f={}&x=1",
        "ab".repeat(32)
    ));
    assert!(ok.is_some());
    // An invalid relay drops the relay, keeping the direct hosts.
    let target = read_pairing_link(&format!(
        "hoot://pair?h=1.2.3.4&c=123456&f={}&r=bad%20relay&s=abcdefghijklmnop",
        "ab".repeat(32)
    ))
    .unwrap();
    assert!(target.relay.is_none());
    // Too many hosts.
    let many: Vec<String> = (0..9).map(|index| format!("h=10.0.0.{index}")).collect();
    let too_many = format!(
        "hoot://pair?{}&c=123456&f={}",
        many.join("&"),
        "ab".repeat(32)
    );
    assert!(read_pairing_link(&too_many).is_none());
    // A malformed part without '='.
    assert!(read_pairing_link("hoot://pair?h=1.2.3.4&bad").is_none());
}

#[test]
fn pairing_target_from_query_map() {
    let mut query: HashMap<String, Vec<String>> = HashMap::new();
    query.insert("h".into(), vec!["192.168.1.20".into(), "192.168.1.20".into()]);
    query.insert("c".into(), vec!["000123".into()]);
    query.insert("f".into(), vec!["ab".repeat(32)]);
    let target = pairing_target(&query).unwrap();
    assert_eq!(target.hosts, vec!["192.168.1.20".to_string()]);
    assert_eq!(target.port, 4668);
    query.insert("p".into(), vec!["1".into(), "2".into()]);
    assert!(pairing_target(&query).is_none());
}

#[test]
fn code_validation() {
    assert!(is_pairing_code("482913"));
    assert!(!is_pairing_code("48291"));
    assert!(!is_pairing_code("48291a"));
    assert!(!is_pairing_code(" 482913"));
}
