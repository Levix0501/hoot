//! `computers.json` compatibility, host retention and atomic writes.

use hoot_mobile_core::pairing::address::RemoteAddress;
use hoot_mobile_core::protocol::constants::MAX_HOSTS;
use hoot_mobile_core::state::paired::{
    kept_hosts, load_computers, read_computers, save_computers, PairedComputer,
};

fn id() -> String {
    "ab".repeat(32)
}

#[test]
fn reads_current_and_legacy_computers() {
    let content = format!(
        r#"[
          {{"id":"{id}","name":"Mac mini","hosts":["192.168.1.20","100.101.102.103"],"port":4668,"relay":{{"host":"relay.example.com","port":4678}}}},
          {{"id":"{id}","name":"Mac mini","hosts":["192.168.1.20"],"port":4668,"relay":null}},
          {{"id":"{id}","name":"Mac mini","host":"192.168.1.20","port":4668}},
          {{"id":"{id}","name":"Mac mini","hosts":["192.168.1.20"],"port":4668}},
          {{"id":"{id}","name":"Mac mini","host":"192.168.1.20","port":4668,"relay":"bad"}}
        ]"#,
        id = id()
    );
    let computers = read_computers(&content);
    assert_eq!(computers.len(), 5);
    assert_eq!(
        computers[0].hosts,
        vec!["192.168.1.20".to_string(), "100.101.102.103".to_string()]
    );
    assert_eq!(
        computers[0].relay,
        Some(RemoteAddress {
            host: "relay.example.com".into(),
            port: 4678
        })
    );
    assert!(computers[1].relay.is_none());
    for computer in &computers[2..] {
        assert_eq!(computer.hosts, vec!["192.168.1.20".to_string()]);
        assert!(computer.relay.is_none());
    }
}

#[test]
fn skips_what_it_cannot_read() {
    let content = format!(
        r#"[
          {{"id":"{id}","name":"Mac mini","hosts":[],"port":4668}},
          {{"id":"not an id","name":"Mac mini","hosts":["192.168.1.20"],"port":4668}},
          {{"id":"{id}","name":"Mac mini","hosts":["192.168.1.20"],"port":0}},
          "Mac mini",
          {{"id":"{id}","name":"Mac mini","hosts":["192.168.1.20"],"port":4668}}
        ]"#,
        id = id()
    );
    assert_eq!(read_computers(&content).len(), 1);
    assert!(read_computers("{").is_empty());
    assert!(read_computers("{}").is_empty());
}

#[test]
fn keeps_reached_told_and_typed_names() {
    let kept = vec![
        "192.168.0.5".to_string(),
        "mac-mini.local".to_string(),
        "fd00::5".to_string(),
    ];
    let told = vec!["192.168.1.20".to_string(), "100.101.102.103".to_string()];
    assert_eq!(
        kept_hosts(&kept, &told, Some("192.168.1.20")),
        vec![
            "192.168.1.20".to_string(),
            "100.101.102.103".to_string(),
            "mac-mini.local".to_string()
        ]
    );
    assert_eq!(
        kept_hosts(&["fd00::5".to_string()], &["192.168.1.20".to_string()], Some("fd00::5")),
        vec!["fd00::5".to_string(), "192.168.1.20".to_string()]
    );
    assert_eq!(
        kept_hosts(
            &["192.168.0.5".to_string(), "mac-mini.local".to_string()],
            &["10.1.2.3".to_string()],
            None
        ),
        vec!["10.1.2.3".to_string(), "mac-mini.local".to_string()]
    );
    assert_eq!(
        kept_hosts(&["192.168.0.5".to_string()], &[], None),
        vec!["192.168.0.5".to_string()]
    );
    let told: Vec<String> = (0..MAX_HOSTS + 4).map(|index| format!("10.0.0.{index}")).collect();
    assert_eq!(kept_hosts(&[], &told, Some("10.0.0.0")).len(), MAX_HOSTS);
}

#[test]
fn saves_and_loads_atomically() {
    let dir = std::env::temp_dir().join(format!("hoot-paired-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let dir_str = dir.to_string_lossy().to_string();
    assert!(load_computers(&dir_str).is_empty());
    let computers = vec![PairedComputer {
        id: id(),
        name: "Mac mini".into(),
        hosts: vec!["192.168.1.20".into()],
        port: 4668,
        relay: None,
    }];
    save_computers(&dir_str, &computers).unwrap();
    assert_eq!(load_computers(&dir_str), computers);
    assert!(!dir.join("computers.json.tmp").exists());
    let _ = std::fs::remove_dir_all(&dir);
}
