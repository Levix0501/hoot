//! The computers the phone paired with, as `computers.json` keeps them, and
//! the addresses it keeps for each. Port of `mobile/src/state/paired.ts`.

use std::path::Path;
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::pairing::address::RemoteAddress;
use crate::protocol::constants::MAX_HOSTS;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PairedComputer {
    pub id: String,
    pub name: String,
    pub hosts: Vec<String>,
    pub port: u16,
    pub relay: Option<RemoteAddress>,
}

impl PairedComputer {
    pub fn to_json(&self) -> Value {
        serde_json::json!({
            "id": self.id,
            "name": self.name,
            "hosts": self.hosts,
            "port": self.port,
            "relay": self.relay.as_ref().map(|relay| serde_json::json!({ "host": relay.host, "port": relay.port })),
        })
    }
}

fn id_valid(text: &str) -> bool {
    static ID: OnceLock<Regex> = OnceLock::new();
    ID.get_or_init(|| Regex::new(r"^[0-9a-f]{64}$").expect("valid regex"))
        .is_match(text)
}

fn host_valid(value: &Value) -> Option<String> {
    let text = value.as_str()?;
    let count = text.chars().count();
    ((1..=1_000).contains(&count)).then(|| text.to_string())
}

fn port_valid(value: &Value) -> Option<u16> {
    let number = value.as_f64()?;
    if number.fract() != 0.0 || !(1.0..=65_535.0).contains(&number) {
        return None;
    }
    Some(number as u16)
}

fn relay_of(value: Option<&Value>) -> Option<RemoteAddress> {
    let object = value?.as_object()?;
    let host = host_valid(object.get("host")?)?;
    let port = port_valid(object.get("port")?)?;
    Some(RemoteAddress { host, port })
}

fn parse_current(item: &Value) -> Option<PairedComputer> {
    let object = item.as_object()?;
    let id = object.get("id")?.as_str()?;
    if !id_valid(id) {
        return None;
    }
    let name = object.get("name")?.as_str()?;
    if name.chars().count() > 1_000 {
        return None;
    }
    let hosts_value = object.get("hosts")?.as_array()?;
    if hosts_value.is_empty() || hosts_value.len() > MAX_HOSTS {
        return None;
    }
    let hosts = hosts_value
        .iter()
        .map(host_valid)
        .collect::<Option<Vec<String>>>()?;
    let port = port_valid(object.get("port")?)?;
    let relay = relay_of(object.get("relay"));
    Some(PairedComputer {
        id: id.to_string(),
        name: name.to_string(),
        hosts,
        port,
        relay,
    })
}

fn parse_legacy(item: &Value) -> Option<PairedComputer> {
    let object = item.as_object()?;
    let id = object.get("id")?.as_str()?;
    if !id_valid(id) {
        return None;
    }
    let name = object.get("name")?.as_str()?;
    if name.chars().count() > 1_000 {
        return None;
    }
    let host = host_valid(object.get("host")?)?;
    let port = port_valid(object.get("port")?)?;
    let relay = relay_of(object.get("relay"));
    Some(PairedComputer {
        id: id.to_string(),
        name: name.to_string(),
        hosts: vec![host],
        port,
        relay,
    })
}

/// The computers in the file's content, passing over any it cannot read.
pub fn read_computers(content: &str) -> Vec<PairedComputer> {
    let Ok(parsed) = serde_json::from_str::<Value>(content) else {
        return Vec::new();
    };
    let Some(items) = parsed.as_array() else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| parse_current(item).or_else(|| parse_legacy(item)))
        .collect()
}

/// Whether a host is an IPv4 or IPv6 address, which a computer can tell of itself.
fn is_address(text: &str) -> bool {
    static IPV4: OnceLock<Regex> = OnceLock::new();
    IPV4.get_or_init(|| Regex::new(r"^\d{1,3}(\.\d{1,3}){3}$").expect("valid regex"))
        .is_match(text)
        || text.contains(':')
}

/// The addresses to keep for a computer once it told those it has now.
pub fn kept_hosts(kept: &[String], told: &[String], reached: Option<&str>) -> Vec<String> {
    let mut hosts: Vec<String> = Vec::new();
    let mut push = |host: &str| {
        if !hosts.iter().any(|known| known == host) {
            hosts.push(host.to_string());
        }
    };
    if let Some(reached) = reached {
        push(reached);
    }
    for host in told {
        push(host);
    }
    for host in kept.iter().filter(|known| !is_address(known)) {
        push(host);
    }
    let chosen = if hosts.is_empty() {
        kept.to_vec()
    } else {
        hosts
    };
    chosen.into_iter().take(MAX_HOSTS).collect()
}

/// The path of the file paired computers are kept in.
pub fn computers_path(storage_dir: &str) -> std::path::PathBuf {
    Path::new(storage_dir).join("computers.json")
}

/// Reads the paired computers from `storage_dir`, empty when there is no readable file.
pub fn load_computers(storage_dir: &str) -> Vec<PairedComputer> {
    match std::fs::read_to_string(computers_path(storage_dir)) {
        Ok(content) => read_computers(&content),
        Err(_) => Vec::new(),
    }
}

/// Saves the paired computers atomically: a temporary file, synced, then renamed over.
pub fn save_computers(storage_dir: &str, computers: &[PairedComputer]) -> Result<(), String> {
    let path = computers_path(storage_dir);
    let tmp = Path::new(storage_dir).join("computers.json.tmp");
    let content = serde_json::to_string(
        &computers
            .iter()
            .map(PairedComputer::to_json)
            .collect::<Vec<_>>(),
    )
    .map_err(|error| error.to_string())?;
    {
        use std::io::Write;
        let mut file = std::fs::File::create(&tmp).map_err(|error| error.to_string())?;
        file.write_all(content.as_bytes())
            .map_err(|error| error.to_string())?;
        file.sync_all().map_err(|error| error.to_string())?;
    }
    std::fs::rename(&tmp, &path).map_err(|error| error.to_string())
}
