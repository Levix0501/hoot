//! A TLS connection as the protocol takes it: lines of JSON both ways, layered
//! over the native TLS channel. Replaces `mobile/src/native/tls.ts`.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use serde_json::Value;

use crate::api::{NativeTlsChannel, TlsChannelListener};
use crate::protocol::constants::BYTES_PER_CHARACTER;

type LineListener = Arc<dyn Fn(Value) + Send + Sync>;
type CloseListener = Box<dyn FnOnce() + Send + Sync>;

struct ChannelState {
    inner: OnceLock<Arc<dyn NativeTlsChannel>>,
    closed: AtomicBool,
    listener: Mutex<Option<LineListener>>,
    waiting: Mutex<VecDeque<Value>>,
    close_listeners: Mutex<Vec<CloseListener>>,
}

impl ChannelState {
    fn close_inner(&self) {
        if let Some(inner) = self.inner.get() {
            inner.close_connection();
        }
    }

    fn take(&self, line: String) {
        if self.closed.load(Ordering::SeqCst) || line.trim().is_empty() {
            return;
        }
        let message: Value = match serde_json::from_str(&line) {
            Ok(value) => value,
            Err(_) => {
                self.close_inner();
                self.ended();
                return;
            }
        };
        let listener = self.listener.lock().unwrap().clone();
        match listener {
            Some(listener) => listener(message),
            None => self.waiting.lock().unwrap().push_back(message),
        }
    }

    fn ended(&self) {
        if self.closed.swap(true, Ordering::SeqCst) {
            return;
        }
        let listeners: Vec<CloseListener> = {
            let mut lock = self.close_listeners.lock().unwrap();
            std::mem::take(&mut *lock)
        };
        for listener in listeners {
            listener();
        }
    }
}

/// The listener handed to the native TLS layer; bound to the channel before
/// the connection is opened, so nothing that comes early is lost.
struct ChannelListener {
    state: Arc<ChannelState>,
}

impl TlsChannelListener for ChannelListener {
    fn on_line(&self, line: String) {
        self.state.take(line);
    }

    fn on_closed(&self) {
        self.state.ended();
    }
}

/// A connection to a computer: its fingerprint and channel binding, and lines
/// of JSON both ways.
#[derive(Clone)]
pub struct Channel {
    state: Arc<ChannelState>,
    pub fingerprint: String,
    pub binding: Vec<u8>,
}

impl Channel {
    /// Creates the channel and its listener before the native open call, so
    /// that a close event arriving early is captured.
    pub fn prepare() -> (Self, Arc<dyn TlsChannelListener>) {
        let state = Arc::new(ChannelState {
            inner: OnceLock::new(),
            closed: AtomicBool::new(false),
            listener: Mutex::new(None),
            waiting: Mutex::new(VecDeque::new()),
            close_listeners: Mutex::new(Vec::new()),
        });
        let listener: Arc<dyn TlsChannelListener> = Arc::new(ChannelListener {
            state: state.clone(),
        });
        (
            Self {
                state,
                fingerprint: String::new(),
                binding: Vec::new(),
            },
            listener,
        )
    }

    /// Attaches the native channel once the TLS handshake opened.
    pub fn attach_inner(&self, inner: Arc<dyn NativeTlsChannel>) {
        let _ = self.state.inner.set(inner);
    }

    /// Convenience for tests: a channel over an already-open native channel.
    pub fn from_native(
        inner: Arc<dyn NativeTlsChannel>,
        fingerprint: String,
        binding: Vec<u8>,
    ) -> Self {
        let (mut channel, _listener) = Self::prepare();
        channel.fingerprint = fingerprint;
        channel.binding = binding;
        channel.attach_inner(inner);
        channel
    }

    pub fn is_closed(&self) -> bool {
        self.state.closed.load(Ordering::SeqCst)
    }

    pub fn send(&self, message: &Value) {
        if self.is_closed() {
            return;
        }
        if let Some(inner) = self.state.inner.get() {
            inner.send_line(message.to_string());
        }
    }

    /// Sets the listener; messages that came before are given to it at once.
    pub fn listen(&self, listener: Option<LineListener>) {
        *self.state.listener.lock().unwrap() = listener;
        loop {
            let next = {
                let current = self.state.listener.lock().unwrap().clone();
                let current = match current {
                    Some(current) => current,
                    None => return,
                };
                let message = self.state.waiting.lock().unwrap().pop_front();
                match message {
                    Some(message) => (current, message),
                    None => return,
                }
            };
            (next.0)(next.1);
        }
    }

    /// Calls `listener` once the connection closed, or at once if it has.
    pub fn on_close(&self, listener: CloseListener) {
        if self.is_closed() {
            listener();
            return;
        }
        {
            let mut lock = self.state.close_listeners.lock().unwrap();
            if !self.is_closed() {
                lock.push(listener);
                return;
            }
        }
        listener();
    }

    /// Sets the longest line accepted, in characters (the native side counts UTF-8 bytes).
    pub fn set_max_line(&self, characters: usize) {
        if !self.is_closed() {
            if let Some(inner) = self.state.inner.get() {
                inner.set_max_line((characters * BYTES_PER_CHARACTER) as u32);
            }
        }
    }

    pub fn start_reading(&self) {
        if !self.is_closed() {
            if let Some(inner) = self.state.inner.get() {
                inner.start_reading();
            }
        }
    }

    pub fn close(&self) {
        if self.is_closed() {
            return;
        }
        self.state.close_inner();
        self.state.ended();
    }
}
