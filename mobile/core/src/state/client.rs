//! The phone's side of one computer: its connection, and what it lists and
//! tells, kept in the view the screens show. Port of
//! `mobile/src/state/computer-client.ts`.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::Duration;

use serde_json::Value;
use uuid::Uuid;

use super::chat_events::{
    apply_chat_events, events_from_chat_state, has_earlier, waiting_messages,
};
use super::selectors::{coding_sessions, state_of};
use super::paired::PairedComputer;
use super::view::{Answered, LinkState, MobileChatView, SendingMessage, SessionView};
use super::engine::EngineCore;
use crate::chat::types::*;
use crate::host::rpc::{self, StartSessionRequest};
use crate::host::schemas::*;
use crate::i18n::catalog;
use crate::i18n::languages::Language;
use crate::link::computer_link::{ClientFunctionsSink, ComputerLink, HostRpc, LinkOptions};
use crate::protocol::birpc::{is_unknown_function, RpcError};
use crate::protocol::constants::{
    ARRIVAL_MS_COMMAND, ARRIVAL_MS_MESSAGE, CALL_TIMEOUT_MS, CHAT_VIEW_ROWS, MAX_CHAT_VIEW_ROWS,
};
use crate::transport::open_first::{RelayInfo, Whereabouts};

#[derive(Clone, Debug, PartialEq)]
pub enum ActionResult {
    Ok { session_id: String },
    Failed { message: String },
}

fn session_view(info: HostSession) -> SessionView {
    SessionView::new(info)
}

/// A chat view kept for reading once its session ended: nothing more is asked or written.
fn ended_view(chat: MobileChatView) -> MobileChatView {
    let mut next = chat;
    next.content.status = ChatViewStatus::Idle;
    next.content.waiting_for = None;
    next.content.turn = None;
    next.content.asks = Vec::new();
    next.content.calls = Vec::new();
    next.content.answer = None;
    next.content.thought = None;
    next.content.queued = Vec::new();
    next.content.retractable = 0;
    next.sending = Vec::new();
    next.retracted = Vec::new();
    next
}

type BufferedEvents = (String, Vec<ChatViewEvent>);

pub struct ComputerClient {
    pub computer: PairedComputer,
    core: Arc<EngineCore>,
    link: OnceLock<Arc<ComputerLink>>,
    self_ref: OnceLock<Weak<ComputerClient>>,
    rpc: Mutex<Option<HostRpc>>,
    active: AtomicBool,
    /// Events that came before `listChatViews` answered; `None` once it did.
    buffering_chat: Mutex<Option<Vec<BufferedEvents>>>,
    /// The chat the phone shows, or asked for more of; re-opened after a reconnect.
    open_chat_session: Mutex<Option<(String, usize)>>,
    retained_chats: Mutex<HashMap<String, MobileChatView>>,
    last_message: AtomicU64,
    commands: Mutex<HashMap<String, Vec<ChatViewCommand>>>,
}

impl ComputerClient {
    /// Builds the client's connection and starts nothing yet.
    pub fn new(computer: PairedComputer, core: Arc<EngineCore>) -> Arc<Self> {
        let client = Arc::new(Self {
            computer: computer.clone(),
            core: core.clone(),
            link: OnceLock::new(),
            self_ref: OnceLock::new(),
            rpc: Mutex::new(None),
            active: AtomicBool::new(true),
            buffering_chat: Mutex::new(None),
            open_chat_session: Mutex::new(None),
            retained_chats: Mutex::new(HashMap::new()),
            last_message: AtomicU64::new(0),
            commands: Mutex::new(HashMap::new()),
        });
        let _ = client.self_ref.set(Arc::downgrade(&client));
        let id = computer.id.clone();
        let core_where = core.clone();
        let core_name = core.clone();
        let core_changed = core.clone();
        let core_disconnected = core.clone();
        let id_where = id.clone();
        let id_changed = id.clone();
        let client_connected = Arc::downgrade(&client);
        let client_disconnected = Arc::downgrade(&client);
        let options = LinkOptions {
            transport: core.transport.clone(),
            id: computer.id.clone(),
            where_: Arc::new(move || {
                let kept = core_where.computer(&id_where).unwrap_or_else(|| computer.clone());
                Whereabouts {
                    hosts: kept.hosts.clone(),
                    port: kept.port,
                    relay: kept.relay.as_ref().map(|relay| RelayInfo {
                        host: relay.host.clone(),
                        port: relay.port,
                    }),
                }
            }),
            name: Arc::new(move || core_name.platform.device_name()),
            functions: client.clone(),
            changed: Arc::new(move |state| {
                core_changed.update_view(&id_changed, |view| {
                    view.link = state;
                });
                core_changed.invalidate_computer(&id_changed);
            }),
            connected: Arc::new(move |rpc, welcome, host| {
                if let Some(client) = client_connected.upgrade() {
                    client.connected(rpc, welcome, host);
                }
            }),
            disconnected: Arc::new(move |rpc| {
                if let Some(client) = client_disconnected.upgrade() {
                    client.disconnected(rpc);
                }
                let _ = &core_disconnected;
            }),
            call_timeout_ms: CALL_TIMEOUT_MS,
        };
        let _ = client.link.set(ComputerLink::new(options));
        client
    }

    fn arc(&self) -> Arc<Self> {
        self.self_ref
            .get()
            .and_then(|weak| weak.upgrade())
            .expect("client is kept by the engine")
    }

    fn id(&self) -> &str {
        &self.computer.id
    }

    fn link(&self) -> &Arc<ComputerLink> {
        self.link.get().expect("link set in new")
    }

    pub fn start(&self) {
        self.link().start();
    }

    pub fn stop(&self) {
        self.link().stop();
    }

    /// The app went to the background, or came back.
    pub fn set_active(&self, active: bool) {
        let was = self.active.swap(active, Ordering::SeqCst);
        if was == active {
            return;
        }
        if active {
            self.link().resume();
        } else {
            self.link().pause();
        }
    }

    pub fn reconnect(&self) {
        self.link().reconnect();
    }

    pub fn link_state(&self) -> LinkState {
        self.link().state()
    }

    fn chat_views(&self) -> HashMap<String, MobileChatView> {
        self.core
            .view_clone(self.id())
            .map(|view| view.chat_views)
            .unwrap_or_default()
    }

    fn chat_supported(&self) -> bool {
        self.core
            .view_clone(self.id())
            .is_some_and(|view| view.chat_supported == Some(true))
    }

    fn draft_of(&self, key: &str) -> String {
        self.core
            .view_clone(self.id())
            .and_then(|view| view.drafts.get(key).cloned())
            .unwrap_or_default()
    }

    fn language(&self) -> Language {
        self.core.language()
    }

    fn text(&self, key: &str) -> String {
        catalog::text(self.language(), key)
    }

    fn format(&self, key: &str, args: &[&str]) -> String {
        catalog::format(self.language(), key, args)
    }

    fn invalidate_chat_for_key(&self, key: &str) {
        let session = key.strip_suffix("/plan").unwrap_or(key);
        self.core.invalidate_chat(self.id(), session);
    }

    /// Sets the draft composer text at `key`: a session's id, or its plan draft.
    pub fn set_draft(&self, key: &str, text: &str) {
        let changed = self.core.update_view(self.id(), |view| {
            let current = view.drafts.get(key).map(String::as_str).unwrap_or("");
            if current == text {
                return false;
            }
            if text.is_empty() {
                view.drafts.remove(key);
            } else {
                view.drafts.insert(key.to_string(), text.to_string());
            }
            true
        });
        if changed.unwrap_or(false) {
            self.invalidate_chat_for_key(key);
        }
    }

    /// Puts a message into the draft of a session, above what is there.
    fn put_first(&self, session_id: &str, text: &str) {
        let draft = self.draft_of(session_id);
        self.set_draft(
            session_id,
            &if draft.is_empty() {
                text.to_string()
            } else {
                format!("{text}\n\n{draft}")
            },
        );
    }

    fn change_chat(
        &self,
        session_id: &str,
        change: impl FnOnce(MobileChatView) -> Option<MobileChatView>,
    ) -> bool {
        let mut changed = false;
        self.core.update_view(self.id(), |view| {
            let current = view.chat_views.get(session_id).cloned().unwrap_or_default();
            if let Some(next) = change(current) {
                view.chat_views.insert(session_id.to_string(), next);
                changed = true;
            }
        });
        changed
    }

    pub fn is_active(&self) -> bool {
        self.active.load(Ordering::SeqCst)
    }

    pub fn open_chat_session(&self) -> Option<(String, usize)> {
        self.open_chat_session.lock().unwrap().clone()
    }

    fn connected(&self, rpc: HostRpc, welcome: Welcome, host: Option<String>) {
        *self.rpc.lock().unwrap() = Some(rpc.clone());
        *self.buffering_chat.lock().unwrap() = Some(Vec::new());
        self.core.update_view(self.id(), |view| {
            view.name = welcome.name.clone();
            view.platform = Some(welcome.platform.clone());
        });
        self.core.invalidate_computer(self.id());
        if welcome.name != self.computer.name {
            let name = welcome.name.clone();
            self.core.change_computer(self.id(), |computer| {
                computer.name = name;
            });
        }
        if let Some(addresses) = &welcome.addresses {
            let told = addresses.clone();
            let reached = host.clone();
            self.core.change_computer(self.id(), |computer| {
                computer.hosts =
                    crate::state::paired::kept_hosts(&computer.hosts, &told, reached.as_deref());
            });
        }
        if let Some(relay) = &welcome.relay {
            let relay = relay.clone();
            self.core.change_computer(self.id(), |computer| {
                computer.relay = relay;
            });
        }
        let client = self.arc();
        crate::spawn_task(async move {
            client.check_chat_views(rpc).await;
        });
    }

    /// Asks the computer whether it supports chat views, and which sessions have one.
    async fn check_chat_views(self: Arc<Self>, rpc: HostRpc) {
        let answer = match rpc::list_chat_views(&rpc).await {
            Ok(answer) => answer,
            Err(error) => {
                if !self.is_current(&rpc) {
                    return;
                }
                *self.buffering_chat.lock().unwrap() = None;
                if is_unknown_function(error.raw()) {
                    self.core.update_view(self.id(), |view| {
                        view.chat_supported = Some(false);
                    });
                    self.core.invalidate_computer(self.id());
                }
                return;
            }
        };
        if !self.is_current(&rpc) {
            return;
        }
        let Some(states) = parse_chat_view_states(&answer) else {
            *self.buffering_chat.lock().unwrap() = None;
            return;
        };
        self.core.update_view(self.id(), |view| {
            let mut chat_views: HashMap<String, MobileChatView> = HashMap::new();
            for (session_id, state) in &states {
                let existing = view.chat_views.get(session_id).cloned();
                let events = events_from_chat_state(state);
                let mut seeded = apply_chat_events(existing.as_ref(), &events);
                seeded.rows = existing
                    .as_ref()
                    .map(|chat| chat.rows)
                    .unwrap_or(CHAT_VIEW_ROWS);
                chat_views.insert(session_id.clone(), seeded);
            }
            view.chat_supported = Some(true);
            view.chat_views = chat_views;
        });
        self.core.invalidate_computer(self.id());
        let held = self.buffering_chat.lock().unwrap().take().unwrap_or_default();
        for (session_id, events) in held {
            self.take_chat_events(&session_id, &events);
        }
        if let Some((id, rows)) = self.open_chat_session.lock().unwrap().clone() {
            self.tell(|rpc| rpc::open_chat_view(rpc, &id, rows));
        }
    }

    fn is_current(&self, rpc: &HostRpc) -> bool {
        self.rpc
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|current| current.same_connection(rpc))
    }

    fn disconnected(&self, rpc: HostRpc) {
        if !self.is_current(&rpc) {
            return;
        }
        *self.rpc.lock().unwrap() = None;
        *self.buffering_chat.lock().unwrap() = None;
    }

    /// Calls one of the computer's functions that answer nothing, while connected.
    fn tell(&self, call: impl FnOnce(&HostRpc)) {
        let rpc = self.rpc.lock().unwrap().clone();
        if let Some(rpc) = rpc {
            call(&rpc);
        }
    }

    fn sessions(&self) -> HashMap<String, SessionView> {
        self.core
            .view_clone(self.id())
            .map(|view| view.sessions)
            .unwrap_or_default()
    }

    fn update_session(&self, session_id: &str, change: impl FnOnce(&mut SessionView)) -> bool {
        let mut changed = false;
        self.core.update_view(self.id(), |view| {
            if let Some(session) = view.sessions.get_mut(session_id) {
                change(session);
                changed = true;
            }
        });
        changed
    }

    fn take_sessions(&self, infos: Vec<HostSession>, all: bool) {
        let coding = coding_sessions(infos);
        let listed: std::collections::HashSet<&str> =
            coding.iter().map(|info| info.id.as_str()).collect();
        if all {
            let mut retained = self.retained_chats.lock().unwrap();
            retained.retain(|id, _| listed.contains(id.as_str()));
        }
        self.core.update_view(self.id(), |view| {
            let mut sessions: HashMap<String, SessionView> = if all {
                HashMap::new()
            } else {
                view.sessions.clone()
            };
            for info in &coding {
                let known = view.sessions.get(&info.id);
                sessions.insert(
                    info.id.clone(),
                    match known {
                        Some(known) => {
                            let mut next = known.clone();
                            next.info = info.clone();
                            next
                        }
                        None => session_view(info.clone()),
                    },
                );
            }
            view.sessions = sessions;
            if all {
                view.chat_views
                    .retain(|session_id, _| listed.contains(session_id.as_str()));
            }
        });
        self.core.invalidate_computer(self.id());
    }

    fn forget(&self, id: &str) {
        self.retained_chats.lock().unwrap().remove(id);
        let changed = self.core.update_view(self.id(), |view| {
            if !view.sessions.contains_key(id) && !view.chat_views.contains_key(id) {
                return false;
            }
            view.sessions.remove(id);
            view.chat_views.remove(id);
            true
        });
        if changed.unwrap_or(false) {
            self.core.invalidate_computer(self.id());
            self.core.invalidate_chat(self.id(), id);
        }
    }

    fn session_hook_event(&self, id: &str, report: &HookEventReport) {
        if report.subagent {
            return;
        }
        let change = match report.event.as_str() {
            "StopFailure" => Some(true),
            "UserPromptSubmit" => Some(false),
            _ => None,
        };
        if let Some(has_error) = change {
            if self.update_session(id, |session| session.has_error = has_error) {
                self.core.invalidate_computer(self.id());
            }
        }
    }

    /// Keeps the conversation readable once its session ended.
    fn session_ended(&self, id: &str) {
        let retained = self.retained_chats.lock().unwrap().remove(id);
        let changed = self.core.update_view(self.id(), |view| {
            let Some(current) = view.chat_views.get(id).cloned() else {
                return false;
            };
            if current.tool.is_none() {
                let Some(retained) = retained else {
                    return false;
                };
                view.chat_views.insert(id.to_string(), ended_view(retained));
                return true;
            }
            view.chat_views.insert(id.to_string(), ended_view(current));
            true
        });
        if changed.unwrap_or(false) {
            self.core.invalidate_chat(self.id(), id);
            self.core.invalidate_computer(self.id());
        }
    }

    /// Takes in what the computer tells of sessions' chat views.
    fn take_chat_events(&self, session_id: &str, events: &[ChatViewEvent]) {
        if self.buffering_chat.lock().unwrap().is_some() {
            self.buffering_chat
                .lock()
                .unwrap()
                .as_mut()
                .unwrap()
                .push((session_id.to_string(), events.to_vec()));
            return;
        }
        let view = self.core.view_clone(self.id());
        let exited = view
            .as_ref()
            .and_then(|view| view.sessions.get(session_id))
            .is_some_and(|session| session.info.status == SessionStatus::Exited);
        let relevant: Vec<ChatViewEvent> = if exited {
            events
                .iter()
                .filter(|event| !matches!(event, ChatViewEvent::Available { tool: None }))
                .cloned()
                .collect()
        } else {
            events.to_vec()
        };
        if relevant.is_empty() {
            return;
        }
        let before = self
            .chat_views()
            .get(session_id)
            .cloned();
        if before.as_ref().is_some_and(|chat| chat.tool.is_some())
            && relevant
                .iter()
                .any(|event| matches!(event, ChatViewEvent::Available { tool: None }))
        {
            self.retained_chats
                .lock()
                .unwrap()
                .insert(session_id.to_string(), before.clone().unwrap());
        }
        if relevant
            .iter()
            .any(|event| matches!(event, ChatViewEvent::Available { tool: Some(_) }))
        {
            self.retained_chats.lock().unwrap().remove(session_id);
        }
        let prior_status = before
            .as_ref()
            .map(|chat| chat.content.status)
            .unwrap_or(ChatViewStatus::Idle);
        let next = apply_chat_events(before.as_ref(), &relevant);
        let status = next.content.status;
        let viewing = self.is_active()
            && self
                .open_chat_session
                .lock()
                .unwrap()
                .as_ref()
                .is_some_and(|(id, _)| id == session_id);
        let old_state = view.as_ref().and_then(|view| {
            view.sessions
                .get(session_id)
                .map(|session| state_of(view, session))
        });
        self.core.update_view(self.id(), |view| {
            view.chat_views
                .insert(session_id.to_string(), next.clone());
            if let Some(session) = view.sessions.get_mut(session_id) {
                let mut unread = session.unread;
                if status == ChatViewStatus::Busy || status == ChatViewStatus::Waiting {
                    unread = false;
                } else if status == ChatViewStatus::Idle
                    && (prior_status == ChatViewStatus::Busy
                        || prior_status == ChatViewStatus::Waiting)
                    && !viewing
                {
                    unread = true;
                }
                session.unread = unread;
            }
        });
        let view_after = self.core.view_clone(self.id());
        let new_state = view_after.as_ref().and_then(|view| {
            view.sessions
                .get(session_id)
                .map(|session| state_of(view, session))
        });
        self.core.invalidate_chat(self.id(), session_id);
        if old_state != new_state {
            self.core.invalidate_computer(self.id());
        }
    }

    /// The app's window got the focus: the computer looks at its worktrees and folders again.
    pub fn focused(&self) {
        self.tell(rpc::window_focused);
    }

    fn rpc_error_message(&self, error: &RpcError) -> String {
        let lang = self.language();
        error.message(
            &catalog::text(lang, "phone.noAnswerInTime"),
            &catalog::text(lang, "computers.connectionClosed"),
            &catalog::text(lang, "phone.noReason"),
        )
    }

    async fn call<F, Fut>(&self, run: F) -> Result<Value, String>
    where
        F: FnOnce(HostRpc) -> Fut,
        Fut: std::future::Future<Output = Result<Value, RpcError>>,
    {
        let rpc = self.rpc.lock().unwrap().clone();
        let Some(rpc) = rpc else {
            return Err(self.format("phone.isOffline", &[&self.computer.name]));
        };
        match run(rpc).await {
            Ok(value) => Ok(value),
            Err(error) => Err(self.rpc_error_message(&error)),
        }
    }

    /// Shows a session's chat view on the phone: its conversation is told from its last `rows` rows.
    pub fn open_chat(&self, session_id: &str, rows: usize) {
        *self.open_chat_session.lock().unwrap() = Some((session_id.to_string(), rows));
        if self.update_session(session_id, |session| session.unread = false) {
            self.core.invalidate_computer(self.id());
        }
        if self.chat_supported() {
            let id = session_id.to_string();
            self.tell(|rpc| rpc::open_chat_view(rpc, &id, rows));
        }
        self.core.invalidate_chat(self.id(), session_id);
    }

    /// Stops showing a session's chat view.
    pub fn close_chat(&self, session_id: &str) {
        {
            let mut open = self.open_chat_session.lock().unwrap();
            if open.as_ref().is_some_and(|(id, _)| id == session_id) {
                *open = None;
            }
        }
        let changed = self.change_chat(session_id, |chat| {
            if chat.rows == CHAT_VIEW_ROWS {
                None
            } else {
                let mut next = chat;
                next.rows = CHAT_VIEW_ROWS;
                Some(next)
            }
        });
        if self.chat_supported() {
            let id = session_id.to_string();
            self.tell(|rpc| rpc::close_chat_view(rpc, &id));
        }
        if changed {
            self.core.invalidate_chat(self.id(), session_id);
        }
    }

    /// Asks for more of the session's conversation, further back.
    pub fn load_earlier(&self, session_id: &str) {
        let current = self
            .chat_views()
            .get(session_id)
            .map(|chat| chat.rows)
            .unwrap_or(CHAT_VIEW_ROWS);
        if current >= MAX_CHAT_VIEW_ROWS {
            return;
        }
        let next_rows = (current + CHAT_VIEW_ROWS).min(MAX_CHAT_VIEW_ROWS);
        self.change_chat(session_id, |mut chat| {
            chat.rows = next_rows;
            Some(chat)
        });
        {
            let mut open = self.open_chat_session.lock().unwrap();
            if open.as_ref().is_some_and(|(id, _)| id == session_id) {
                *open = Some((session_id.to_string(), next_rows));
            }
        }
        if self.chat_supported() {
            let id = session_id.to_string();
            self.tell(|rpc| rpc::open_chat_view(rpc, &id, next_rows));
        }
        self.core.invalidate_chat(self.id(), session_id);
    }

    fn end_sending(&self, session_id: &str, id: u64) {
        let changed = self.change_chat(session_id, |chat| {
            if chat.sending.iter().any(|message| message.id == id) {
                let mut next = chat;
                next.sending.retain(|message| message.id != id);
                Some(next)
            } else {
                None
            }
        });
        if changed {
            self.core.invalidate_chat(self.id(), session_id);
        }
    }

    /// Sends a message, showing it on its way at once. Returns whether the agent took it.
    pub async fn send_message(&self, session_id: &str, text: &str, draft_key: Option<&str>) -> bool {
        let id = self.last_message.fetch_add(1, Ordering::SeqCst) + 1;
        let waits = self
            .chat_views()
            .get(session_id)
            .is_some_and(|chat| chat.content.turn.is_some());
        self.change_chat(session_id, |mut chat| {
            chat.sending.push(SendingMessage {
                id,
                text: text.to_string(),
                waits,
            });
            Some(chat)
        });
        self.core.invalidate_chat(self.id(), session_id);
        let draft_key = draft_key.unwrap_or(session_id);
        self.set_draft(draft_key, "");
        let mut result = ChatViewSendResult::Refused;
        let session = session_id.to_string();
        let message = text.to_string();
        let answer = self
            .call(|rpc| async move { rpc::send_chat_view_message(&rpc, &session, &message).await })
            .await;
        if let Ok(answer) = answer {
            if let Some(parsed) = parse_chat_send_result(&answer) {
                result = parsed;
            }
        }
        if result == ChatViewSendResult::Sent {
            let wait = if text.starts_with('/') {
                ARRIVAL_MS_COMMAND
            } else {
                ARRIVAL_MS_MESSAGE
            };
            let client = self.arc();
            let session = session_id.to_string();
            crate::spawn_task(async move {
                tokio::time::sleep(Duration::from_millis(wait)).await;
                client.end_sending(&session, id);
            });
            return true;
        }
        self.end_sending(session_id, id);
        if self.draft_of(draft_key).is_empty() {
            self.set_draft(draft_key, text);
        }
        self.core
            .alert(self.text("chatView.couldNotSend"), None);
        false
    }

    /// Takes back a queued message: to the composer (`to_draft`) or for good.
    pub async fn retract_message(&self, session_id: &str, text: &str, to_draft: bool) {
        self.change_chat(session_id, |mut chat| {
            chat.retracted.push(text.to_string());
            Some(chat)
        });
        self.core.invalidate_chat(self.id(), session_id);
        let result = {
            let session = session_id.to_string();
            let message = text.to_string();
            let answer = self
                .call(|rpc| async move {
                    rpc::retract_chat_view_message(&rpc, &session, &message).await
                })
                .await;
            answer
                .ok()
                .and_then(|answer| parse_retraction(&answer))
                .unwrap_or(ChatViewRetraction {
                    is_back: false,
                    rest: String::new(),
                })
        };
        if result.is_back && to_draft {
            self.put_first(session_id, text);
        }
        if !result.rest.is_empty() {
            self.put_first(session_id, &result.rest);
        }
        let changed = self.change_chat(session_id, |mut chat| {
            let at = chat.retracted.iter().position(|candidate| candidate == text);
            match at {
                None => None,
                Some(at) => {
                    chat.retracted.remove(at);
                    Some(chat)
                }
            }
        });
        if changed {
            self.core.invalidate_chat(self.id(), session_id);
        }
    }

    /// Stops the turn that runs; messages the agent gives back unread go to the composer.
    pub async fn stop_turn(&self, session_id: &str) {
        let changed = self.change_chat(session_id, |mut chat| {
            let ask = chat.content.asks.first()?.clone();
            chat.answered = Some(Answered {
                ask: ask.id,
                answers: HashMap::new(),
            });
            Some(chat)
        });
        if changed {
            self.core.invalidate_chat(self.id(), session_id);
        }
        let session = session_id.to_string();
        let answer = self
            .call(|rpc| async move { rpc::stop_chat_view(&rpc, &session).await })
            .await;
        let Ok(answer) = answer else {
            return;
        };
        let unread = answer.as_str().unwrap_or("").to_string();
        if !unread.is_empty() {
            self.put_first(session_id, &unread);
        }
    }

    /// Answers what a session's agent asks, by its id.
    pub fn answer_ask(&self, session_id: &str, ask_id: i64, answer: &ChatViewAnswer) {
        let answers: HashMap<String, String> = if answer.allow {
            answer
                .answers
                .as_ref()
                .map(|answers| {
                    answers
                        .iter()
                        .map(|(key, value)| {
                            (
                                key.clone(),
                                value.as_str().map(str::to_string).unwrap_or_default(),
                            )
                        })
                        .collect()
                })
                .unwrap_or_default()
        } else {
            HashMap::new()
        };
        let changed = self.change_chat(session_id, |mut chat| {
            chat.answered = Some(Answered {
                ask: ask_id,
                answers,
            });
            Some(chat)
        });
        if changed {
            self.core.invalidate_chat(self.id(), session_id);
        }
        let session = session_id.to_string();
        let answer = answer.clone();
        self.tell(|rpc| rpc::answer_chat_view(rpc, &session, ask_id, &answer));
    }

    /// The commands a session takes as messages that start with a slash.
    pub async fn list_commands(&self, session_id: &str) -> Vec<ChatViewCommand> {
        let session = session_id.to_string();
        let answer = self
            .call(|rpc| async move { rpc::list_chat_view_commands(&rpc, &session).await })
            .await;
        let Ok(answer) = answer else {
            return Vec::new();
        };
        let commands = parse_chat_commands(&answer).unwrap_or_default();
        if !commands.is_empty() {
            self.commands
                .lock()
                .unwrap()
                .insert(session_id.to_string(), commands.clone());
            self.core.invalidate_chat(self.id(), session_id);
        }
        commands
    }

    /// Commands last listed for a session, from memory.
    pub fn cached_commands(&self, session_id: &str) -> Vec<ChatViewCommand> {
        self.commands
            .lock()
            .unwrap()
            .get(session_id)
            .cloned()
            .unwrap_or_default()
    }

    /// Has the agent go on with another mode, as far as its tool takes that from here.
    pub async fn change_mode(&self, session_id: &str, mode: &str) -> bool {
        let session = session_id.to_string();
        let mode = mode.to_string();
        let answer = self
            .call(|rpc| async move {
                rpc::change_chat_view_settings(&rpc, &session, &mode).await
            })
            .await;
        matches!(answer, Ok(Value::Bool(true)))
    }

    /// Has the agent write the conversation down in short, to go on from.
    pub async fn compact(&self, session_id: &str) -> bool {
        let session = session_id.to_string();
        let answer = self
            .call(|rpc| async move { rpc::compact_chat_view(&rpc, &session).await })
            .await;
        matches!(answer, Ok(Value::Bool(true)))
    }

    /// Starts a session, unless one of the same saved session runs already.
    async fn start_session(&self, request: StartSessionRequest) -> ActionResult {
        let sessions: Vec<SessionView> = self.sessions().values().cloned().collect();
        let same = |session: &SessionView| {
            request.saved_session_id.is_some()
                && session.info.saved_session_id == request.saved_session_id
        };
        if let Some(running) = sessions
            .iter()
            .find(|session| same(session) && session.info.status == SessionStatus::Running)
        {
            return ActionResult::Ok {
                session_id: running.info.id.clone(),
            };
        }
        for ended in sessions.iter().filter(|session| same(session)) {
            let id = ended.info.id.clone();
            let _ = self
                .call(|rpc| async move { rpc::close_session(&rpc, &id).await })
                .await;
        }
        let id = Uuid::new_v4().to_string();
        let mut request = request;
        request.id = id;
        let answer = self
            .call(|rpc| async move { rpc::start_session(&rpc, &request).await })
            .await;
        let answer = match answer {
            Ok(answer) => answer,
            Err(message) => return ActionResult::Failed { message },
        };
        match parse_start_result(&answer) {
            None => ActionResult::Failed {
                message: self.text("phone.noAnswer"),
            },
            Some(StartResult::Failed { message }) => ActionResult::Failed { message },
            Some(StartResult::Ok { session }) => {
                let id = session.id.clone();
                self.take_sessions(vec![session], false);
                ActionResult::Ok { session_id: id }
            }
        }
    }

    /// Opens a saved session: its agent, continuing its conversation, unless it runs already.
    pub async fn open_saved(&self, saved_id: &str) -> ActionResult {
        let saved = self
            .core
            .view_clone(self.id())
            .and_then(|view| {
                view.saved_sessions
                    .into_iter()
                    .find(|candidate| candidate.id == saved_id)
            });
        let Some(saved) = saved else {
            return ActionResult::Failed {
                message: self.text("phone.sessionGone"),
            };
        };
        let request = StartSessionRequest::new(
            String::new(),
            saved.project_root.clone(),
            saved.worktree_path.clone(),
            Some(saved.id.clone()),
            saved.tool_id.as_str().to_string(),
        );
        self.start_session(request).await
    }

    /// A new session of an agent in a project's folder, or one of its worktrees.
    pub async fn new_session(
        &self,
        root: &str,
        worktree_path: Option<&str>,
        agent_id: &str,
    ) -> ActionResult {
        let root = root.to_string();
        let worktree_path = worktree_path.map(str::to_string);
        let agent_id = agent_id.to_string();
        let answer = self
            .call(|rpc| async move {
                rpc::create_saved_session(&rpc, &root, worktree_path.as_deref(), &agent_id, None)
                    .await
            })
            .await;
        let answer = match answer {
            Ok(answer) => answer,
            Err(message) => return ActionResult::Failed { message },
        };
        match parse_create_saved_result(&answer) {
            None => ActionResult::Failed {
                message: self.text("phone.noAnswer"),
            },
            Some(CreateSavedResult::Failed { message }) => ActionResult::Failed { message },
            Some(CreateSavedResult::Ok { session }) => {
                let saved_id = session.id.clone();
                let changed = self.core.update_view(self.id(), |view| {
                    if view
                        .saved_sessions
                        .iter()
                        .any(|candidate| candidate.id == session.id)
                    {
                        false
                    } else {
                        view.saved_sessions.push(session);
                        true
                    }
                });
                if changed.unwrap_or(false) {
                    self.core.invalidate_computer(self.id());
                }
                self.open_saved(&saved_id).await
            }
        }
    }

    /// Ends a session on the computer.
    pub async fn close_session(&self, id: &str) {
        let id = id.to_string();
        let _ = self
            .call(|rpc| async move { rpc::close_session(&rpc, &id).await })
            .await;
    }

    // Helpers used by the projection layer.
    pub fn waiting_for(&self, session_id: &str) -> bool {
        self.chat_views()
            .get(session_id)
            .is_some_and(|chat| chat.content.status == ChatViewStatus::Waiting)
    }

    pub fn has_earlier(&self, session_id: &str) -> bool {
        self.chat_views()
            .get(session_id)
            .is_some_and(has_earlier)
    }

    pub fn waiting_messages(&self, session_id: &str) -> Vec<super::chat_events::WaitingMessage> {
        self.chat_views()
            .get(session_id)
            .map(waiting_messages)
            .unwrap_or_default()
    }
}

impl ClientFunctionsSink for ComputerClient {
    fn call(&self, method: &str, args: Vec<Value>) {
        let arg = |index: usize| args.get(index);
        match method {
            "projectsChanged" => {
                if let Some(value) = arg(0) {
                    if let Some(projects) = parse_projects(value) {
                        self.core.update_view(self.id(), |view| {
                            view.projects = Some(projects);
                        });
                        self.core.invalidate_computer(self.id());
                    }
                }
            }
            "listed" => {
                let Some(state) = arg(0).and_then(parse_host_state) else {
                    return;
                };
                self.take_sessions(state.sessions, true);
                self.core.update_view(self.id(), |view| {
                    view.listed = true;
                    view.saved_sessions = state.saved_sessions;
                    view.worktrees = state.worktrees;
                    view.project_folders = state.project_folders;
                    view.agents = state.agents;
                });
                self.core.invalidate_computer(self.id());
            }
            "sessionUpdated" => {
                let Some(info) = arg(0).and_then(parse_session) else {
                    return;
                };
                if info.tool_id == ToolId::Shell {
                    return;
                }
                let before = self.sessions().get(&info.id).cloned();
                let Some(before) = before else {
                    return;
                };
                let id = info.id.clone();
                self.update_session(&id, |session| session.info = info.clone());
                self.core.invalidate_computer(self.id());
                if before.info.status != SessionStatus::Exited && info.status == SessionStatus::Exited
                {
                    self.session_ended(&id);
                }
            }
            "sessionHookEvent" => {
                if let (Some(Value::String(id)), Some(report)) =
                    (arg(0), arg(1).and_then(parse_hook_event))
                {
                    self.session_hook_event(id, &report);
                }
            }
            "sessionsAdded" => {
                if let Some(value) = arg(0) {
                    if let Some(list) = readable(value, parse_session) {
                        self.take_sessions(list, false);
                    }
                }
            }
            "sessionClosed" => {
                if let Some(Value::String(id)) = arg(0) {
                    self.forget(id);
                }
            }
            "sessionRenamed" => {
                if let Some(Value::String(id)) = arg(0) {
                    let name = match arg(1) {
                        Some(Value::String(name)) => Some(name.clone()),
                        Some(Value::Null) => None,
                        _ => return,
                    };
                    if self.update_session(id, |session| session.custom_name = name) {
                        self.core.invalidate_computer(self.id());
                    }
                }
            }
            "savedSessionsChanged" => {
                if let Some(value) = arg(0) {
                    if let Some(list) = readable(value, parse_saved_session) {
                        self.core.update_view(self.id(), |view| {
                            view.saved_sessions = list;
                        });
                        self.core.invalidate_computer(self.id());
                    }
                }
            }
            "worktreesChanged" => {
                if let (Some(Value::String(root)), Some(value)) = (arg(0), arg(1)) {
                    if let Some(list) = readable(value, parse_worktree) {
                        self.core.update_view(self.id(), |view| {
                            view.worktrees.insert(root.clone(), list);
                        });
                        self.core.invalidate_computer(self.id());
                    }
                }
            }
            "worktreesRemoved" => {
                if let (Some(Value::String(root)), Some(Value::Array(paths))) = (arg(0), arg(1)) {
                    let removed: Vec<&str> = paths.iter().filter_map(Value::as_str).collect();
                    if removed.len() == paths.len() {
                        self.core.update_view(self.id(), |view| {
                            if let Some(list) = view.worktrees.get_mut(root) {
                                list.retain(|worktree| !removed.contains(&worktree.path.as_str()));
                            }
                        });
                        self.core.invalidate_computer(self.id());
                    }
                }
            }
            "projectFolderChanged" => {
                if let (Some(Value::String(root)), Some(folder)) =
                    (arg(0), arg(1).and_then(parse_project_folder))
                {
                    self.core.update_view(self.id(), |view| {
                        view.project_folders.insert(root.clone(), folder.clone());
                    });
                    self.core.invalidate_computer(self.id());
                }
            }
            "agentsChanged" => match arg(0) {
                Some(Value::Null) => {
                    self.core.update_view(self.id(), |view| view.agents = None);
                    self.core.invalidate_computer(self.id());
                }
                Some(value) => {
                    if let Some(list) = readable(value, parse_agent) {
                        self.core.update_view(self.id(), |view| view.agents = Some(list));
                        self.core.invalidate_computer(self.id());
                    }
                }
                None => {}
            },
            "chatViewEvents" => {
                if let Some(Value::String(session_id)) = arg(0) {
                    if let Some(events) = arg(1).and_then(parse_chat_view_events) {
                        if !events.is_empty() {
                            self.take_chat_events(session_id, &events);
                        }
                    }
                }
            }
            // The others the phone does not show, or does not need.
            _ => {}
        }
    }
}
