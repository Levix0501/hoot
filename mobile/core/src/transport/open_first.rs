//! Opens a connection to a computer at whichever of its addresses answers
//! first, racing its relay after a delay. Port of `openFirst` in
//! `mobile/src/remote/channel.ts`.

use std::sync::Arc;
use std::time::Duration;

use tokio::sync::mpsc;
use tokio::time::Instant;

use super::channel::Channel;
use super::relay::{computer_name, relay_server_name};
use super::{OpenError, Transport};
use crate::api::{TlsOpenOutcome, TlsOpenRequest};
use crate::protocol::constants::{MAX_GREETING_LINE, RELAY_DELAY_MS, RELAY_RETRY_MS};

/// Where a computer is: each of its addresses, the port, and its relay if any.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Whereabouts {
    pub hosts: Vec<String>,
    pub port: u16,
    pub relay: Option<RelayInfo>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RelayInfo {
    pub host: String,
    pub port: u16,
}

/// The connection that opened, and the address it answered at (`None` for its relay).
pub struct OpenedConnection {
    pub channel: Channel,
    pub host: Option<String>,
}

type Reached = Result<OpenedConnection, OpenError>;

/// Tries one address or the relay's; returns the open channel.
async fn attempt(
    transport: &dyn Transport,
    host: &str,
    port: u16,
    alpn: &str,
    expected_fingerprint: Option<&str>,
    server_name: Option<String>,
) -> Result<Channel, OpenError> {
    let request = TlsOpenRequest {
        host: host.to_string(),
        port,
        alpn: alpn.to_string(),
        expected_fingerprint: expected_fingerprint.map(str::to_string),
        server_name,
    };
    let (mut channel, listener) = Channel::prepare();
    let outcome = transport.open(request, listener).await;
    match outcome {
        TlsOpenOutcome::Opened {
            channel: native,
            fingerprint,
            binding,
        } => {
            let probe = native.clone();
            if binding.len() != 32 {
                native.close_connection();
                return Err(OpenError::NotHoot);
            }
            if channel.is_closed() {
                native.close_connection();
                return Err(OpenError::Unreachable);
            }
            channel.fingerprint = fingerprint;
            channel.binding = binding;
            channel.attach_inner(native);
            if channel.is_closed() {
                probe.close_connection();
                return Err(OpenError::Unreachable);
            }
            channel.set_max_line(MAX_GREETING_LINE);
            channel.start_reading();
            Ok(channel)
        }
        TlsOpenOutcome::Failed { error } => Err(match error {
            crate::api::TlsOpenError::Unreachable => OpenError::Unreachable,
            crate::api::TlsOpenError::NotSharing => OpenError::NotSharing,
            crate::api::TlsOpenError::NotHoot => OpenError::NotHoot,
            crate::api::TlsOpenError::WrongComputer => OpenError::WrongComputer,
            crate::api::TlsOpenError::LocalNetwork => OpenError::LocalNetwork,
        }),
    }
}

/// The failure to tell first when no address of a computer answered as it.
fn to_tell(errors: &[OpenError]) -> OpenError {
    if !errors.is_empty() && errors.iter().all(|error| *error == OpenError::WrongComputer) {
        return OpenError::WrongComputer;
    }
    for telling in [
        OpenError::LocalNetwork,
        OpenError::NotSharing,
        OpenError::NotHoot,
        OpenError::Unreachable,
    ] {
        if errors.contains(&telling) {
            return telling;
        }
    }
    OpenError::Unreachable
}

struct DirectMessage {
    host: String,
    result: Result<Channel, OpenError>,
}

async fn wait_deadline(deadline: Option<Instant>) {
    match deadline {
        Some(deadline) => tokio::time::sleep_until(deadline).await,
        None => std::future::pending::<()>().await,
    }
}

/// Opens a connection to a computer at whichever of its addresses answers
/// first; the relay is tried when none answers soon, and again while the
/// computer's own addresses may still answer.
///
/// The caller must be within a Tokio runtime.
pub async fn open_first(
    transport: Arc<dyn Transport>,
    hosts: &[String],
    port: u16,
    relay: Option<RelayInfo>,
    alpn: &str,
    fingerprint: Option<&str>,
) -> Reached {
    let (direct_tx, mut direct_rx) = mpsc::unbounded_channel::<DirectMessage>();
    let mut pending = hosts.len();
    for host in hosts {
        let transport = transport.clone();
        let tx = direct_tx.clone();
        let host = host.clone();
        let alpn = alpn.to_string();
        let fingerprint = fingerprint.map(str::to_string);
        tokio::spawn(async move {
            let result = attempt(
                transport.as_ref(),
                &host,
                port,
                &alpn,
                fingerprint.as_deref(),
                None,
            )
            .await;
            match result {
                Ok(channel) => {
                    if tx
                        .send(DirectMessage {
                            host,
                            result: Ok(channel.clone()),
                        })
                        .is_err()
                    {
                        channel.close();
                    }
                }
                Err(error) => {
                    let _ = tx.send(DirectMessage {
                        host,
                        result: Err(error),
                    });
                }
            }
        });
    }
    drop(direct_tx);

    let relay_plan: Option<(String, RelayInfo)> = match (&relay, fingerprint) {
        (Some(relay), Some(fingerprint)) => Some((
            relay_server_name(computer_name(fingerprint), &relay.host),
            relay.clone(),
        )),
        _ => None,
    };

    let mut errors: Vec<OpenError> = Vec::new();
    let (relay_tx, mut relay_rx) = mpsc::unbounded_channel::<Result<Channel, OpenError>>();
    let mut relay_tried = false;
    let mut relay_in_flight = false;
    let mut deadline: Option<Instant> = relay_plan
        .as_ref()
        .map(|_| Instant::now() + Duration::from_millis(RELAY_DELAY_MS));

    loop {
        if pending == 0 && !relay_in_flight {
            match &relay_plan {
                None => break,
                Some(_) if relay_tried => break,
                Some(_) if deadline.is_none() => deadline = Some(Instant::now()),
                _ => {}
            }
        }
        if deadline.is_some() && pending == 0 && !relay_tried && !relay_in_flight {
            deadline = Some(Instant::now());
        }

        let mut relay_msg: Option<Result<Channel, OpenError>> = None;
        tokio::select! {
            message = direct_rx.recv(), if pending > 0 => {
                match message {
                    Some(message) => {
                        pending -= 1;
                        match message.result {
                            Ok(channel) => {
                                return Ok(OpenedConnection { channel, host: Some(message.host) });
                            }
                            Err(error) => errors.push(error),
                        }
                    }
                    None => {
                        // Every attempt task ended without a word, as when one panicked.
                        errors.push(OpenError::Unreachable);
                        pending = 0;
                    }
                }
            }
            result = relay_rx.recv(), if relay_in_flight => {
                relay_msg = Some(match result {
                    Some(result) => result,
                    None => Err(OpenError::Unreachable),
                });
            }
            _ = wait_deadline(deadline), if deadline.is_some() && !relay_in_flight => {
                if let Some((server_name, target)) = &relay_plan {
                    deadline = None;
                    relay_in_flight = true;
                    let transport = transport.clone();
                    let relay_tx = relay_tx.clone();
                    let host = target.host.clone();
                    let relay_port = target.port;
                    let alpn = alpn.to_string();
                    let fingerprint = fingerprint.map(str::to_string);
                    let server_name = server_name.clone();
                    tokio::spawn(async move {
                        let result = attempt(
                            transport.as_ref(),
                            &host,
                            relay_port,
                            &alpn,
                            fingerprint.as_deref(),
                            Some(server_name),
                        )
                        .await;
                        match result {
                            Ok(channel) => {
                                if relay_tx.send(Ok(channel.clone())).is_err() {
                                    channel.close();
                                }
                            }
                            Err(error) => {
                                let _ = relay_tx.send(Err(error));
                            }
                        }
                    });
                }
            }
        }

        if let Some(result) = relay_msg {
            relay_in_flight = false;
            match result {
                Ok(channel) => return Ok(OpenedConnection { channel, host: None }),
                Err(_) => {
                    relay_tried = true;
                    if pending == 0 {
                        break;
                    }
                    deadline = Some(Instant::now() + Duration::from_millis(RELAY_RETRY_MS));
                }
            }
        }
    }

    Err(to_tell(&errors))
}
