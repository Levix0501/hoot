//! The connection to one computer: greeting, birpc calls, pings and
//! reconnecting. Port of `mobile/src/remote/computer-link.ts`.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;
use tokio::sync::mpsc;
use tokio::time::Instant;

use crate::host::schemas::{parse_refused, parse_welcome, welcome_version, RefusalReason, Welcome};
use crate::protocol::birpc::{not_found_message, Birpc, RpcError};
use crate::protocol::clean_name::clean_name;
use crate::protocol::constants::{
    is_untimed_host_call, older_hoot, OlderHoot, GREETING_TIMEOUT_MS, IDLE_TIMEOUT_MS,
    MAX_GREETING_LINE, MAX_SESSION_LINE, PING_INTERVAL_MS, PROTOCOL_VERSION, RETRY_DELAYS_MS,
    SESSION_PROTOCOL,
};
use crate::state::view::LinkState;
use crate::transport::channel::Channel;
use crate::transport::open_first::{open_first, OpenedConnection, Whereabouts};
use crate::transport::Transport;

/// What the computer calls on the phone.
pub trait ClientFunctionsSink: Send + Sync {
    /// Runs one of the 25 client functions; the method is known to be one.
    fn call(&self, method: &str, args: Vec<Value>);
}

const CLIENT_FUNCTIONS: [&str; 25] = [
    "projectsChanged",
    "listed",
    "sessionData",
    "sessionUpdated",
    "sessionHookEvent",
    "sessionsAdded",
    "sessionClosed",
    "sessionRenamed",
    "sessionResized",
    "savedSessionsChanged",
    "archivedChanged",
    "worktreesChanged",
    "worktreesRemoved",
    "projectFolderChanged",
    "agentsChanged",
    "filesChanged",
    "issuesListing",
    "issuesListed",
    "issuesChanged",
    "issuesDeleted",
    "routinesListing",
    "routinesListed",
    "queueChanged",
    "issueChatActivity",
    "chatViewEvents",
];

/// Whether `method` is one of the functions the desktop may call on the phone.
pub fn is_client_function(method: &str) -> bool {
    CLIENT_FUNCTIONS.contains(&method)
}

/// The computer's functions, called over the connection.
#[derive(Clone)]
pub struct HostRpc {
    channel: Channel,
    birpc: Arc<Birpc>,
    timeout_ms: u64,
}

impl HostRpc {
    pub fn is_closed(&self) -> bool {
        self.birpc_is_closed() || self.channel.is_closed()
    }

    fn birpc_is_closed(&self) -> bool {
        self.birpc.closed()
    }

    /// Whether both handles refer to the same connection.
    pub fn same_connection(&self, other: &HostRpc) -> bool {
        Arc::ptr_eq(&self.birpc, &other.birpc)
    }

    /// Calls one of the host functions; waits for its answer.
    pub async fn call(&self, method: &str, args: Vec<Value>) -> Result<Value, RpcError> {
        let timeout = if is_untimed_host_call(method) {
            None
        } else {
            Some(Duration::from_millis(self.timeout_ms))
        };
        self.birpc.request(&self.channel, method, args, timeout).await
    }

    /// Sends a host function that answers nothing, without an id.
    pub fn event(&self, method: &str, args: Vec<Value>) {
        self.birpc.send_event(&self.channel, method, args);
    }

    pub async fn ping(&self) -> Result<Value, RpcError> {
        self.call("ping", Vec::new()).await
    }
}

/// How the phone's connection to a computer is going.
#[derive(Clone)]
pub struct LinkOptions {
    pub transport: Arc<dyn Transport>,
    /// The computer's certificate fingerprint.
    pub id: String,
    pub where_: Arc<dyn Fn() -> Whereabouts + Send + Sync>,
    pub name: Arc<dyn Fn() -> String + Send + Sync>,
    pub functions: Arc<dyn ClientFunctionsSink>,
    pub changed: Arc<dyn Fn(LinkState) + Send + Sync>,
    pub connected: Arc<dyn Fn(HostRpc, Welcome, Option<String>) + Send + Sync>,
    pub disconnected: Arc<dyn Fn(HostRpc) + Send + Sync>,
    pub call_timeout_ms: u64,
}

enum Refusal {
    Unpaired,
    UpdateHere,
    UpdateThere,
}

struct Inner {
    state: LinkState,
    channel: Option<Channel>,
    generation: u64,
    trying: bool,
    failures: usize,
    stopped: bool,
    paused: bool,
    retry_token: u64,
}

enum GreetEvent {
    Message(Value),
    Closed,
}

/// The connection to one computer, kept open while it can be and retried
/// with increasing delays while it cannot.
pub struct ComputerLink {
    options: LinkOptions,
    inner: Mutex<Inner>,
    next_generation: AtomicU64,
}

impl ComputerLink {
    pub fn new(options: LinkOptions) -> Arc<Self> {
        Arc::new(Self {
            options,
            inner: Mutex::new(Inner {
                state: LinkState::Connecting,
                channel: None,
                generation: 0,
                trying: false,
                failures: 0,
                stopped: false,
                paused: false,
                retry_token: 0,
            }),
            next_generation: AtomicU64::new(0),
        })
    }

    pub fn state(&self) -> LinkState {
        self.inner.lock().unwrap().state
    }

    fn set(&self, state: LinkState) {
        let changed = {
            let mut inner = self.inner.lock().unwrap();
            if inner.state == state {
                false
            } else {
                inner.state = state;
                true
            }
        };
        if changed {
            (self.options.changed)(state);
        }
    }


    /// Closes the connection for good.
    pub fn stop(&self) {
        let channel = {
            let mut inner = self.inner.lock().unwrap();
            inner.stopped = true;
            inner.retry_token = inner.retry_token.wrapping_add(1);
            inner.channel.clone()
        };
        if let Some(channel) = channel {
            channel.close();
        }
    }

    /// Closes the connection until `resume`: the app went to the background.
    pub fn pause(&self) {
        let channel = {
            let mut inner = self.inner.lock().unwrap();
            if inner.stopped || inner.paused {
                return;
            }
            inner.paused = true;
            inner.retry_token = inner.retry_token.wrapping_add(1);
            inner.channel.clone()
        };
        if let Some(channel) = channel {
            channel.close();
        }
    }

    /// Connects again at once: the app came back to the foreground.
    pub fn resume(self: &Arc<Self>) {
        {
            let mut inner = self.inner.lock().unwrap();
            if !inner.paused {
                return;
            }
            inner.paused = false;
        }
        self.reconnect();
    }

    /// Tries again now, unless it is connected or trying already.
    pub fn reconnect(self: &Arc<Self>) {
        let proceed = {
            let mut inner = self.inner.lock().unwrap();
            if inner.stopped || inner.paused || inner.trying || inner.channel.is_some() {
                false
            } else {
                inner.retry_token = inner.retry_token.wrapping_add(1);
                inner.failures = 0;
                true
            }
        };
        if !proceed {
            return;
        }
        self.set(LinkState::Connecting);
        self.connect();
    }

    pub fn start(self: &Arc<Self>) {
        self.connect();
    }

    fn retry_later(self: &Arc<Self>, state: LinkState) {
        let (delay_ms, token) = {
            let mut inner = self.inner.lock().unwrap();
            if inner.stopped || inner.paused {
                return;
            }
            let delay = RETRY_DELAYS_MS[inner.failures.min(RETRY_DELAYS_MS.len() - 1)];
            inner.failures += 1;
            (delay, inner.retry_token)
        };
        self.set(state);
        let link = self.clone();
        crate::spawn_task(async move {
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
            let proceed = {
                let mut inner = link.inner.lock().unwrap();
                if inner.retry_token != token || inner.stopped || inner.paused || inner.trying || inner.channel.is_some() {
                    false
                } else {
                    inner.try_connect();
                    true
                }
            };
            if proceed {
                link.run_connect();
            }
        });
    }

    fn connect(self: &Arc<Self>) {
        {
            let mut inner = self.inner.lock().unwrap();
            if inner.stopped || inner.paused || inner.trying || inner.channel.is_some() {
                return;
            }
            inner.try_connect();
        }
        self.run_connect();
    }

    fn run_connect(self: &Arc<Self>) {
        let link = self.clone();
        crate::spawn_task(async move {
            link.connect_once().await;
        });
    }

    async fn connect_once(self: &Arc<Self>) {
        let where_ = (self.options.where_)();
        let opened: Result<OpenedConnection, crate::transport::OpenError> = open_first(
            self.options.transport.clone(),
            &where_.hosts,
            where_.port,
            where_.relay,
            SESSION_PROTOCOL,
            Some(&self.options.id),
        )
        .await;
        let generation = self.next_generation.fetch_add(1, Ordering::SeqCst) + 1;
        let paused_or_stopped = {
            let mut inner = self.inner.lock().unwrap();
            inner.trying = false;
            inner.stopped || inner.paused
        };
        match opened {
            Ok(opened) => {
                if paused_or_stopped {
                    opened.channel.close();
                    return;
                }
                {
                    let mut inner = self.inner.lock().unwrap();
                    inner.channel = Some(opened.channel.clone());
                    inner.generation = generation;
                }
                self.greet(opened.channel, opened.host, generation).await;
            }
            Err(error) => {
                if paused_or_stopped {
                    return;
                }
                match error {
                    crate::transport::OpenError::WrongComputer => {
                        {
                            let mut inner = self.inner.lock().unwrap();
                            inner.failures = RETRY_DELAYS_MS.len() - 1;
                        }
                        self.retry_later(LinkState::Unpaired);
                    }
                    crate::transport::OpenError::LocalNetwork => {
                        self.retry_later(LinkState::LocalNetwork);
                    }
                    _ => self.retry_later(LinkState::Offline),
                }
            }
        }
    }

    async fn greet(self: &Arc<Self>, channel: Channel, host: Option<String>, generation: u64) {
        let (tx, mut rx) = mpsc::unbounded_channel::<GreetEvent>();
        let message_tx = tx.clone();
        channel.listen(Some(Arc::new(move |message| {
            let _ = message_tx.send(GreetEvent::Message(message));
        })));
        let close_tx = tx.clone();
        channel.on_close(Box::new(move || {
            let _ = close_tx.send(GreetEvent::Closed);
        }));
        drop(tx);

        channel.set_max_line(MAX_GREETING_LINE);
        channel.send(&serde_json::json!({
            "type": "hello",
            "protocol": PROTOCOL_VERSION,
            "name": clean_name(&(self.options.name)()),
            "terminalData": false,
        }));

        let mut refusal: Option<Refusal> = None;
        let mut birpc: Option<Arc<Birpc>> = None;
        let mut rpc: Option<HostRpc> = None;
        let mut greeted = false;
        let start = Instant::now();
        let mut greeting_deadline = Some(start + Duration::from_millis(GREETING_TIMEOUT_MS));
        let mut idle_deadline = Some(start + Duration::from_millis(IDLE_TIMEOUT_MS));
        let mut next_ping: Option<Instant> = None;

        loop {
            let now = Instant::now();
            tokio::select! {
                event = rx.recv() => {
                    let Some(event) = event else { break };
                    match event {
                        GreetEvent::Message(message) => {
                            idle_deadline = Some(now + Duration::from_millis(IDLE_TIMEOUT_MS));
                            if !greeted {
                                greeting_deadline = None;
                                if let Some(refused) = parse_refused(&message) {
                                    refusal = Some(match refused.reason {
                                        RefusalReason::Unpaired => Refusal::Unpaired,
                                        RefusalReason::Incompatible => match older_hoot(refused.protocol.round() as i64) {
                                            OlderHoot::UpdateHere => Refusal::UpdateHere,
                                            OlderHoot::UpdateThere => Refusal::UpdateThere,
                                        },
                                    });
                                    channel.close();
                                    continue;
                                }
                                let Some(version) = welcome_version(&message) else {
                                    channel.close();
                                    continue;
                                };
                                if version.round() as i64 != PROTOCOL_VERSION as i64 {
                                    refusal = Some(match older_hoot(version.round() as i64) {
                                        OlderHoot::UpdateHere => Refusal::UpdateHere,
                                        OlderHoot::UpdateThere => Refusal::UpdateThere,
                                    });
                                    channel.close();
                                    continue;
                                }
                                let Some(welcome) = parse_welcome(&message) else {
                                    channel.close();
                                    continue;
                                };
                                let next_birpc = Arc::new(Birpc::new());
                                let next_rpc = HostRpc {
                                    channel: channel.clone(),
                                    birpc: next_birpc.clone(),
                                    timeout_ms: self.options.call_timeout_ms,
                                };
                                birpc = Some(next_birpc);
                                rpc = Some(next_rpc.clone());
                                greeted = true;
                                channel.set_max_line(MAX_SESSION_LINE);
                                next_ping = Some(now + Duration::from_millis(PING_INTERVAL_MS));
                                {
                                    let mut inner = self.inner.lock().unwrap();
                                    inner.failures = 0;
                                }
                                (self.options.connected)(next_rpc, welcome, host.clone());
                                self.set(LinkState::Connected);
                            } else if let Some(next_birpc) = &birpc {
                                let functions = self.options.functions.clone();
                                let sink = move |method: &str, args: Vec<Value>| -> Result<Value, String> {
                                    if is_client_function(method) {
                                        functions.call(method, args);
                                        Ok(Value::Null)
                                    } else {
                                        Err(not_found_message(method))
                                    }
                                };
                                if next_birpc.handle_message(&channel, message, &sink).is_err() {
                                    channel.close();
                                }
                            }
                        }
                        GreetEvent::Closed => break,
                    }
                }
                _ = async { tokio::time::sleep_until(greeting_deadline.unwrap_or(start)).await }, if greeting_deadline.is_some() => {
                    channel.close();
                }
                _ = async { tokio::time::sleep_until(idle_deadline.unwrap_or(start)).await }, if idle_deadline.is_some() && greeted => {
                    channel.close();
                }
                _ = async { tokio::time::sleep_until(next_ping.unwrap_or(start)).await }, if next_ping.is_some() && greeted => {
                    next_ping = Some(Instant::now() + Duration::from_millis(PING_INTERVAL_MS));
                    if let Some(rpc) = rpc.clone() {
                        let channel = channel.clone();
                        crate::spawn_task(async move {
                            if rpc.ping().await.is_err() {
                                channel.close();
                            }
                        });
                    }
                }
            }
        }

        // Clean up once the connection closed.
        if let (Some(next_birpc), Some(rpc)) = (&birpc, &rpc) {
            next_birpc.close();
            (self.options.disconnected)(rpc.clone());
        }
        let mut inner = self.inner.lock().unwrap();
        if inner.generation != generation {
            return;
        }
        inner.channel = None;
        if inner.stopped {
            return;
        }
        if inner.paused {
            let state = inner.state;
            drop(inner);
            if state != LinkState::Offline {
                self.set(LinkState::Offline);
            }
            return;
        }
        drop(inner);
        match refusal {
            Some(Refusal::UpdateThere) => {
                {
                    let mut inner = self.inner.lock().unwrap();
                    inner.failures = RETRY_DELAYS_MS.len() - 1;
                }
                self.retry_later(LinkState::UpdateThere);
            }
            Some(Refusal::Unpaired) => self.set(LinkState::Unpaired),
            Some(Refusal::UpdateHere) => self.set(LinkState::UpdateHere),
            None => self.retry_later(LinkState::Offline),
        }
    }
}

impl Inner {
    fn try_connect(&mut self) {
        self.trying = true;
    }
}
