//! The birpc v4 JSONL wire codec: calls with replies, events without, and the
//! pending-call map. Wire compatible with `birpc@4.2.0` and
//! `mobile/src/remote/rpc-errors.ts`.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Map, Value};
use tokio::sync::oneshot;

use crate::transport::channel::Channel;

#[derive(Clone, Debug, PartialEq)]
pub enum RpcError {
    /// The host answered with an error; empty text means it gave no reason.
    Remote(String),
    /// The computer did not answer in time.
    Timeout,
    /// The connection closed.
    Closed,
}

impl RpcError {
    pub fn message(&self, no_answer: &str, closed: &str, no_reason: &str) -> String {
        match self {
            RpcError::Remote(text) if !text.is_empty() => text.clone(),
            RpcError::Remote(_) => no_reason.to_string(),
            RpcError::Timeout => no_answer.to_string(),
            RpcError::Closed => closed.to_string(),
        }
    }

    pub fn raw(&self) -> &str {
        match self {
            RpcError::Remote(text) => text,
            RpcError::Timeout => "timeout",
            RpcError::Closed => "connection closed",
        }
    }
}

/// Whether a call failed because the host has no such function: an older Hoot.
pub fn is_unknown_function(message: &str) -> bool {
    let prefix = "[birpc] function \"";
    let suffix = "\" not found";
    message.starts_with(prefix) && message.ends_with(suffix) && message.len() >= prefix.len() + suffix.len()
}

pub fn not_found_message(method: &str) -> String {
    format!("[birpc] function \"{method}\" not found")
}

struct Pending {
    sender: oneshot::Sender<Result<Value, RpcError>>,
}

/// The pending calls of one connection.
pub struct Birpc {
    pending: Mutex<HashMap<String, Pending>>,
    counter: AtomicU64,
    closed: AtomicBool,
}

impl Default for Birpc {
    fn default() -> Self {
        Self::new()
    }
}

impl Birpc {
    pub fn new() -> Self {
        Self {
            pending: Mutex::new(HashMap::new()),
            counter: AtomicU64::new(0),
            closed: AtomicBool::new(false),
        }
    }

    pub fn closed(&self) -> bool {
        self.closed.load(Ordering::SeqCst)
    }

    /// Sends a call and waits for its answer.
    pub async fn request(
        &self,
        channel: &Channel,
        method: &str,
        args: Vec<Value>,
        timeout: Option<Duration>,
    ) -> Result<Value, RpcError> {
        let id = format!("{}", self.counter.fetch_add(1, Ordering::SeqCst) + 1);
        let (sender, receiver) = oneshot::channel();
        if self.closed.load(Ordering::SeqCst) || channel.is_closed() {
            return Err(RpcError::Closed);
        }
        self.pending.lock().unwrap().insert(id.clone(), Pending { sender });
        let message = json!({ "t": "q", "i": id, "m": method, "a": args });
        if channel.is_closed() {
            self.pending.lock().unwrap().remove(&id);
            return Err(RpcError::Closed);
        }
        channel.send(&message);
        match timeout {
            None => match receiver.await {
                Ok(result) => result,
                Err(_) => Err(RpcError::Closed),
            },
            Some(timeout) => match tokio::time::timeout(timeout, receiver).await {
                Ok(Ok(result)) => result,
                Ok(Err(_)) => Err(RpcError::Closed),
                Err(_) => {
                    self.pending.lock().unwrap().remove(&id);
                    Err(RpcError::Timeout)
                }
            },
        }
    }

    /// Sends an event: a call without an id, which answers nothing.
    pub fn send_event(&self, channel: &Channel, method: &str, args: Vec<Value>) {
        if self.closed.load(Ordering::SeqCst) || channel.is_closed() {
            return;
        }
        channel.send(&json!({ "t": "q", "m": method, "a": args }));
    }

    /// Handles one message from the host. `dispatch` runs a client function;
    /// returns `Err(())` when the message is malformed and the channel must close.
    #[allow(clippy::result_unit_err)]
    pub fn handle_message<F>(&self, channel: &Channel, message: Value, dispatch: &F) -> Result<(), ()>
    where
        F: Fn(&str, Vec<Value>) -> Result<Value, String>,
    {
        let object = message.as_object().ok_or(())?;
        let kind = object.get("t").and_then(Value::as_str).ok_or(())?;
        match kind {
            "q" => {
                let method = object.get("m").and_then(Value::as_str).ok_or(())?;
                let args = object
                    .get("a")
                    .and_then(Value::as_array)
                    .ok_or(())?
                    .clone();
                let request_id = match object.get("i") {
                    None => None,
                    Some(Value::String(id)) => Some(id.clone()),
                    Some(_) => return Err(()),
                };
                let optional = match object.get("o") {
                    None => false,
                    Some(Value::Bool(flag)) => *flag,
                    Some(_) => return Err(()),
                };
                match request_id {
                    None => {
                        let _ = dispatch(method, args);
                    }
                    Some(id) => match dispatch(method, args) {
                        Ok(result) => {
                            let mut reply = Map::new();
                            reply.insert("t".into(), Value::String("s".into()));
                            reply.insert("i".into(), Value::String(id));
                            if !result.is_null() {
                                reply.insert("r".into(), result);
                            }
                            channel.send(&Value::Object(reply));
                        }
                        Err(text) => {
                            let missing = is_unknown_function(&text);
                            if missing && optional {
                                return Ok(());
                            }
                            channel.send(&json!({
                                "t": "s",
                                "i": id,
                                "e": { "message": text },
                            }));
                        }
                    },
                }
                Ok(())
            }
            "s" => {
                let id = object
                    .get("i")
                    .and_then(Value::as_str)
                    .ok_or(())?
                    .to_string();
                let pending = self.pending.lock().unwrap().remove(&id);
                let Some(pending) = pending else {
                    return Ok(());
                };
                if let Some(error) = object.get("e") {
                    let text = match error {
                        Value::String(text) => text.clone(),
                        Value::Object(other) => match other.get("message") {
                            Some(Value::String(text)) => text.clone(),
                            _ => String::new(),
                        },
                        _ => String::new(),
                    };
                    let _ = pending.sender.send(Err(RpcError::Remote(text)));
                } else {
                    let result = object.get("r").cloned().unwrap_or(Value::Null);
                    let _ = pending.sender.send(Ok(result));
                }
                Ok(())
            }
            _ => Err(()),
        }
    }

    /// Rejects every pending call because the connection closed.
    pub fn close(&self) {
        if self.closed.swap(true, Ordering::SeqCst) {
            return;
        }
        let pending: HashMap<String, Pending> = {
            let mut lock = self.pending.lock().unwrap();
            std::mem::take(&mut *lock)
        };
        for (_, pending) in pending {
            let _ = pending.sender.send(Err(RpcError::Closed));
        }
    }
}
