//! Pairing the phone with a computer over the pairing protocol, matching
//! `mobile/src/remote/pairing.ts`.

use std::sync::Arc;
use std::time::Duration;

use hmac::{Hmac, Mac};
use serde_json::{json, Value};
use sha2::Sha256;
use tokio::sync::mpsc;

use super::link::RelaySecret;
use crate::crypto::cpace::{cpace_key, cpace_start, lv_cat};
use crate::crypto::fingerprint::same_bytes;
use crate::protocol::base64::{from_base64, to_base64};
use crate::protocol::clean_name::clean_name;
use crate::protocol::constants::{older_hoot, OlderHoot};
use crate::protocol::constants::{PAIRING_PROTOCOL, PAIRING_STEP_TIMEOUT_MS, PROTOCOL_VERSION};
use crate::transport::channel::Channel;
use crate::transport::open_first::{open_first, RelayInfo};
use crate::transport::{OpenError, Transport};

type HmacSha256 = Hmac<Sha256>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PairingFailure {
    WrongCode,
    Expired,
    Locked,
    UpdateHere,
    UpdateThere,
    NotHoot,
}

impl PairingFailure {
    pub fn as_str(self) -> &'static str {
        match self {
            PairingFailure::WrongCode => "wrong-code",
            PairingFailure::Expired => "expired",
            PairingFailure::Locked => "locked",
            PairingFailure::UpdateHere => "update-here",
            PairingFailure::UpdateThere => "update-there",
            PairingFailure::NotHoot => "not-hoot",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PairError {
    Failure(PairingFailure),
    Open(OpenError),
}

impl PairError {
    pub fn as_str(self) -> &'static str {
        match self {
            PairError::Failure(failure) => failure.as_str(),
            PairError::Open(error) => error.as_str(),
        }
    }
}

/// What a party adds to the key: its role, its certificate's fingerprint and its name.
pub fn associated_data(role: &str, fingerprint: &str, name: &str) -> Vec<u8> {
    let role_text = format!("hoot {role}");
    let fp = hex::decode(fingerprint).unwrap_or_default();
    lv_cat(&[role_text.as_bytes(), &fp, name.as_bytes()])
}

/// What a party sends to show that it ended with the key.
pub fn confirmation(key: &[u8], role: &str) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC accepts any key length");
    mac.update(format!("hoot-pair confirm {role}").as_bytes());
    mac.finalize().into_bytes().to_vec()
}

fn failure_of(reason: &str, protocol: f64) -> Option<PairingFailure> {
    match reason {
        "wrong-code" => Some(PairingFailure::WrongCode),
        "expired" => Some(PairingFailure::Expired),
        "locked" => Some(PairingFailure::Locked),
        "incompatible" => Some(match older_hoot(protocol.round() as i64) {
            OlderHoot::UpdateHere => PairingFailure::UpdateHere,
            OlderHoot::UpdateThere => PairingFailure::UpdateThere,
        }),
        _ => None,
    }
}

enum QueueEvent {
    Message(Value),
    Closed,
}

struct MessageQueue {
    channel: Channel,
    rx: mpsc::UnboundedReceiver<QueueEvent>,
}

enum QueueError {
    Closed,
    Timeout,
}

impl MessageQueue {
    fn start(channel: &Channel) -> Self {
        let (tx, rx) = mpsc::unbounded_channel();
        let message_tx = tx.clone();
        channel.listen(Some(Arc::new(move |message| {
            let _ = message_tx.send(QueueEvent::Message(message));
        })));
        channel.on_close(Box::new(move || {
            let _ = tx.send(QueueEvent::Closed);
        }));
        Self {
            channel: channel.clone(),
            rx,
        }
    }

    async fn next(&mut self, timeout_ms: u64) -> Result<Value, QueueError> {
        if self.channel.is_closed() {
            // Drain anything that arrived before the close first.
            if let Ok(event) = self.rx.try_recv() {
                return match event {
                    QueueEvent::Message(message) => Ok(message),
                    QueueEvent::Closed => Err(QueueError::Closed),
                };
            }
            return Err(QueueError::Closed);
        }
        match tokio::time::timeout(Duration::from_millis(timeout_ms), self.rx.recv()).await {
            Err(_) => Err(QueueError::Timeout),
            Ok(None) | Ok(Some(QueueEvent::Closed)) => Err(QueueError::Closed),
            Ok(Some(QueueEvent::Message(message))) => Ok(message),
        }
    }

    fn stop(&self) {
        self.channel.listen(None);
    }
}

fn bytes32(value: &Value) -> Option<Vec<u8>> {
    let text = value.as_str()?;
    if text.chars().count() > 64 {
        return None;
    }
    let bytes = from_base64(text)?;
    (bytes.len() == 32).then_some(bytes)
}

fn failed_of(message: &Value) -> Option<PairingFailure> {
    let object = message.as_object()?;
    if object.get("type")?.as_str()? != "pair-failed" {
        return None;
    }
    let reason = object.get("reason")?.as_str()?;
    let protocol = object.get("protocol")?.as_f64()?;
    failure_of(reason, protocol)
}

/// The reply to a `pair` message, as it came.
struct PairReply {
    name: String,
    share: Vec<u8>,
    confirm: Vec<u8>,
}

fn reply_of(message: &Value) -> Option<PairReply> {
    let object = message.as_object()?;
    if object.get("type")?.as_str()? != "pair-reply" {
        return None;
    }
    let name = object.get("name")?.as_str()?;
    if name.chars().count() > 1_000 {
        return None;
    }
    Some(PairReply {
        name: name.to_string(),
        share: bytes32(object.get("share")?)?,
        confirm: bytes32(object.get("confirm")?)?,
    })
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ClientPairing {
    Ok { host_name: String },
    Failed { error: PairingFailure },
}

pub struct PairingOptions {
    pub code: String,
    pub name: String,
    pub fingerprint: String,
}

/// The phone's side of pairing, over a connection of the pairing protocol.
pub async fn pair_as_client(
    channel: &Channel,
    options: &PairingOptions,
    mut random: impl FnMut(usize) -> Result<Vec<u8>, String>,
) -> ClientPairing {
    let mut messages = MessageQueue::start(channel);
    let own_name = clean_name(&options.name);
    let outcome = pair_steps(channel, &mut messages, options, &own_name, &mut random).await;
    messages.stop();
    outcome
}

async fn pair_steps(
    channel: &Channel,
    messages: &mut MessageQueue,
    options: &PairingOptions,
    own_name: &str,
    random: &mut impl FnMut(usize) -> Result<Vec<u8>, String>,
) -> ClientPairing {
    let party = match cpace_start(
        options.code.as_bytes(),
        &channel.binding,
        random,
        b"",
    ) {
        Ok(party) => party,
        Err(_) => return ClientPairing::Failed { error: PairingFailure::NotHoot },
    };
    channel.send(&json!({
        "type": "pair",
        "protocol": PROTOCOL_VERSION,
        "name": own_name,
        "share": to_base64(&party.share),
    }));
    let answer = match messages.next(PAIRING_STEP_TIMEOUT_MS).await {
        Ok(answer) => answer,
        Err(_) => return ClientPairing::Failed { error: PairingFailure::NotHoot },
    };
    if let Some(error) = failed_of(&answer) {
        return ClientPairing::Failed { error };
    }
    let Some(reply) = reply_of(&answer) else {
        return ClientPairing::Failed { error: PairingFailure::NotHoot };
    };
    let secret = match party.secret_with(&reply.share) {
        Ok(secret) => secret,
        Err(_) => return ClientPairing::Failed { error: PairingFailure::WrongCode },
    };
    let client_ad = associated_data("client", &options.fingerprint, own_name);
    let host_ad = associated_data("host", &channel.fingerprint, &reply.name);
    let key = cpace_key(&secret, &party.share, &client_ad, &reply.share, &host_ad, b"");
    if !same_bytes(&confirmation(&key, "host"), &reply.confirm) {
        return ClientPairing::Failed { error: PairingFailure::WrongCode };
    }
    channel.send(&json!({
        "type": "pair-confirm",
        "confirm": to_base64(&confirmation(&key, "client")),
    }));
    let outcome = match messages.next(PAIRING_STEP_TIMEOUT_MS).await {
        Ok(outcome) => outcome,
        Err(_) => return ClientPairing::Failed { error: PairingFailure::NotHoot },
    };
    if outcome.get("type").and_then(Value::as_str) == Some("paired") {
        return ClientPairing::Ok {
            host_name: clean_name(&reply.name),
        };
    }
    match failed_of(&outcome) {
        Some(error) => ClientPairing::Failed { error },
        None => ClientPairing::Failed { error: PairingFailure::NotHoot },
    }
}

/// Where to pair: where a computer is, with what its pairing link adds.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PairingPlace {
    pub hosts: Vec<String>,
    pub port: u16,
    pub fingerprint: Option<String>,
    pub relay: Option<RelaySecret>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PairedAt {
    pub host_name: String,
    pub fingerprint: String,
    pub host: Option<String>,
}

/// Pairs with the computer at whichever of its addresses answers first.
pub async fn pair_at(
    transport: Arc<dyn Transport>,
    place: &PairingPlace,
    options: &PairingOptions,
    random: impl FnMut(usize) -> Result<Vec<u8>, String>,
) -> Result<PairedAt, PairError> {
    let relay = place.relay.as_ref().map(|relay| RelayInfo {
        host: relay.host.clone(),
        port: relay.port,
    });
    let reached = open_first(
        transport,
        &place.hosts,
        place.port,
        relay,
        PAIRING_PROTOCOL,
        place.fingerprint.as_deref(),
    )
    .await
    .map_err(PairError::Open)?;
    let channel = reached.channel;
    let code = if reached.host.is_none() {
        match &place.relay {
            Some(relay) => relay.secret.clone(),
            None => options.code.clone(),
        }
    } else {
        options.code.clone()
    };
    let with_code = PairingOptions {
        code,
        name: options.name.clone(),
        fingerprint: options.fingerprint.clone(),
    };
    let outcome = pair_as_client(&channel, &with_code, random).await;
    let fingerprint = channel.fingerprint.clone();
    channel.close();
    match outcome {
        ClientPairing::Ok { host_name } => Ok(PairedAt {
            host_name,
            fingerprint,
            host: reached.host,
        }),
        ClientPairing::Failed { error } => Err(PairError::Failure(error)),
    }
}

/// Pairs by a link read from a QR code: a code that is wrong by now ran out.
pub async fn pair_by_link(
    transport: Arc<dyn Transport>,
    target: &super::link::PairingTarget,
    options: &PairingOptions,
    random: impl FnMut(usize) -> Result<Vec<u8>, String>,
) -> Result<PairedAt, PairError> {
    let place = PairingPlace {
        hosts: target.hosts.clone(),
        port: target.port,
        fingerprint: Some(target.fingerprint.clone()),
        relay: target.relay.clone(),
    };
    let with_code = PairingOptions {
        code: target.code.clone(),
        name: options.name.clone(),
        fingerprint: options.fingerprint.clone(),
    };
    match pair_at(transport, &place, &with_code, random).await {
        Err(PairError::Failure(PairingFailure::WrongCode)) => {
            Err(PairError::Failure(PairingFailure::Expired))
        }
        other => other,
    }
}
