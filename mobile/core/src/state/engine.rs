//! The engine the native apps hold: multi-computer state, coalesced observer
//! notifications, pairing and the screens' actions. Port of the phone's
//! `hoot.ts` store with the desktop-side bridge in Rust.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::Duration;

use chrono::Utc;

use super::client::{ActionResult, ComputerClient};
use super::paired::{load_computers, save_computers, PairedComputer};
use super::projection;
use super::selectors::{closed_sessions_in, most_pressing, open_sessions_in, project_places};
use super::view::{ComputerView, LinkState};
use crate::api::*;
use crate::chat::types::{ChatViewAnswer, ChatViewCommand};
use crate::crypto::certificate::make_certificate;
use crate::crypto::cpace::random_bytes;
use crate::crypto::fingerprint::fingerprint_of;
use crate::i18n::catalog;
use crate::i18n::languages::{language_for, Language};
use crate::i18n::texts;
use crate::pairing::address;
use crate::pairing::handshake::{
    pair_at, PairError, PairingFailure, PairingOptions, PairingPlace,
};
use crate::pairing::link::{pairing_address, read_pairing_link};
use crate::protocol::constants::CHAT_VIEW_ROWS;
use crate::transport::{PlatformTransport, Transport};

/// What changed, coalesced before the observer hears of it.
#[derive(Default)]
struct Pending {
    app: bool,
    computers: HashSet<String>,
    chats: Vec<(String, String)>,
    alerts: Vec<(String, Option<String>)>,
    chat_scheduled: bool,
}

/// The shared state of the engine, held by the engine and its clients.
pub struct EngineCore {
    pub platform: Arc<dyn NativePlatform>,
    pub transport: Arc<dyn Transport>,
    pub storage_dir: String,
    language: Mutex<Language>,
    paired: Mutex<Vec<PairedComputer>>,
    views: Mutex<HashMap<String, ComputerView>>,
    clients: Mutex<HashMap<String, Arc<ComputerClient>>>,
    active: Mutex<bool>,
    observer: Mutex<Option<Arc<dyn HootObserver>>>,
    pending: Mutex<Pending>,
    identity: tokio::sync::Mutex<Option<String>>,
    self_arc: OnceLock<Weak<EngineCore>>,
}

impl EngineCore {
    pub fn language(&self) -> Language {
        *self.language.lock().unwrap()
    }

    pub fn paired_clone(&self) -> Vec<PairedComputer> {
        self.paired.lock().unwrap().clone()
    }

    pub fn computer(&self, id: &str) -> Option<PairedComputer> {
        self.paired
            .lock()
            .unwrap()
            .iter()
            .find(|computer| computer.id == id)
            .cloned()
    }

    pub fn view_clone(&self, id: &str) -> Option<ComputerView> {
        self.views.lock().unwrap().get(id).cloned()
    }

    pub fn update_view<R>(&self, id: &str, change: impl FnOnce(&mut ComputerView) -> R) -> Option<R> {
        let mut views = self.views.lock().unwrap();
        views.get_mut(id).map(change)
    }

    pub fn client(&self, id: &str) -> Option<Arc<ComputerClient>> {
        self.clients.lock().unwrap().get(id).cloned()
    }

    pub fn clients_list(&self) -> Vec<Arc<ComputerClient>> {
        self.clients.lock().unwrap().values().cloned().collect()
    }

    pub fn is_active(&self) -> bool {
        *self.active.lock().unwrap()
    }

    /// Commands last listed for a session, from memory.
    pub fn commands_cache(&self, computer_id: &str, session_id: &str) -> Option<Vec<ChatViewCommand>> {
        let client = self.client(computer_id)?;
        Some(client.cached_commands(session_id))
    }

    /// Changes what the phone keeps of a computer, saving it if it changed.
    pub fn change_computer(&self, id: &str, change: impl FnOnce(&mut PairedComputer)) {
        let changed = {
            let mut paired = self.paired.lock().unwrap();
            let Some(kept) = paired.iter_mut().find(|computer| computer.id == id) else {
                return;
            };
            let before = kept.clone();
            change(kept);
            *kept != before
        };
        if changed {
            self.save();
            self.invalidate_app();
        }
    }

    pub fn save(&self) {
        let paired = self.paired.lock().unwrap().clone();
        let _ = save_computers(&self.storage_dir, &paired);
    }

    fn take_pending(&self, pending: &mut Pending) -> Vec<UiInvalidation> {
        let mut events: Vec<UiInvalidation> = Vec::new();
        if pending.app {
            pending.app = false;
            events.push(UiInvalidation::App);
        }
        let mut computers: Vec<String> = pending.computers.drain().collect();
        computers.sort();
        for computer_id in computers {
            events.push(UiInvalidation::Computer { computer_id });
        }
        for (computer_id, session_id) in pending.chats.drain(..) {
            events.push(UiInvalidation::Chat {
                computer_id,
                session_id,
            });
        }
        for (title, message) in pending.alerts.drain(..) {
            events.push(UiInvalidation::Alert { title, message });
        }
        events
    }

    fn deliver(&self, events: Vec<UiInvalidation>) {
        if events.is_empty() {
            return;
        }
        let observer = self.observer.lock().unwrap().clone();
        if let Some(observer) = observer {
            observer.on_invalidations(events);
        }
    }

    fn flush_structural(&self) {
        let events = {
            let mut pending = self.pending.lock().unwrap();
            self.take_pending(&mut pending)
        };
        self.deliver(events);
    }

    fn flush_chats(&self) {
        let events = {
            let mut pending = self.pending.lock().unwrap();
            pending.chat_scheduled = false;
            self.take_pending(&mut pending)
        };
        self.deliver(events);
    }

    pub fn invalidate_app(&self) {
        {
            let mut pending = self.pending.lock().unwrap();
            pending.app = true;
        }
        self.flush_structural();
    }

    pub fn invalidate_computer(&self, id: &str) {
        {
            let mut pending = self.pending.lock().unwrap();
            pending.computers.insert(id.to_string());
        }
        self.flush_structural();
    }

    pub fn alert(&self, title: String, message: Option<String>) {
        {
            let mut pending = self.pending.lock().unwrap();
            pending.alerts.push((title, message));
        }
        self.flush_structural();
    }

    pub fn invalidate_chat(&self, computer_id: &str, session_id: &str) {
        let schedule = {
            let mut pending = self.pending.lock().unwrap();
            let entry = (computer_id.to_string(), session_id.to_string());
            if !pending.chats.contains(&entry) {
                pending.chats.push(entry);
            }
            if pending.chat_scheduled {
                false
            } else {
                pending.chat_scheduled = true;
                true
            }
        };
        if schedule {
            let core = self.arc();
            crate::spawn_task(async move {
                tokio::time::sleep(Duration::from_millis(16)).await;
                core.flush_chats();
            });
        }
    }

    fn arc(&self) -> Arc<EngineCore> {
        self.self_arc
            .get()
            .and_then(|weak| weak.upgrade())
            .expect("engine core alive")
    }
}

/// The phone's engine: paired computers, their links and everything the screens show.
#[derive(uniffi::Object)]
pub struct HootEngine {
    core: Arc<EngineCore>,
    /// Kept for the life of the process: an engine owns the one Tokio runtime.
    runtime: &'static tokio::runtime::Runtime,
}

#[uniffi::export]
impl HootEngine {
    #[uniffi::constructor]
    pub fn new(platform: Arc<dyn NativePlatform>, observer: Arc<dyn HootObserver>) -> Arc<Self> {
        let runtime: &'static tokio::runtime::Runtime = Box::leak(Box::new(
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_time()
                .enable_io()
                .thread_name("hoot-core")
                .build()
                .expect("tokio runtime"),
        ));
        crate::set_runtime(runtime.handle().clone());
        let storage_dir = platform.storage_dir();
        let preferred = platform.preferred_locales();
        let language = language_for("system", &preferred);
        let paired = load_computers(&storage_dir);
        let mut views: HashMap<String, ComputerView> = HashMap::new();
        for computer in &paired {
            views.insert(computer.id.clone(), ComputerView::empty(&computer.name));
        }
        let core = Arc::new(EngineCore {
            transport: Arc::new(PlatformTransport::new(platform.clone())),
            platform,
            storage_dir,
            language: Mutex::new(language),
            paired: Mutex::new(paired.clone()),
            views: Mutex::new(views),
            clients: Mutex::new(HashMap::new()),
            active: Mutex::new(true),
            observer: Mutex::new(Some(observer)),
            pending: Mutex::new(Pending::default()),
            identity: tokio::sync::Mutex::new(None),
            self_arc: OnceLock::new(),
        });
        let _ = core.self_arc.set(Arc::downgrade(&core));
        let mut clients: HashMap<String, Arc<ComputerClient>> = HashMap::new();
        for computer in &paired {
            let client = ComputerClient::new(computer.clone(), core.clone());
            clients.insert(computer.id.clone(), client);
        }
        *core.clients.lock().unwrap() = clients;
        let engine = Arc::new(Self { core, runtime });
        {
            let _guard = engine.runtime.enter();
            for client in engine.core.clients_list() {
                client.start();
            }
        }
        engine
    }

    // -- snapshots ---------------------------------------------------------

    pub fn app_snapshot(&self) -> AppSnapshot {
        projection::app_snapshot(&self.core)
    }

    pub fn home_snapshot(&self, computer_id: String) -> Option<HomeSnapshot> {
        projection::home_snapshot(&self.core, &computer_id)
    }

    pub fn new_session_snapshot(&self, computer_id: String) -> Option<NewSessionSnapshot> {
        projection::new_session_snapshot(&self.core, &computer_id)
    }

    pub fn session_header_snapshot(
        &self,
        computer_id: String,
        session_id: String,
    ) -> Option<SessionHeaderSnapshot> {
        projection::session_header_snapshot(&self.core, &computer_id, &session_id)
    }

    pub fn chat_snapshot(&self, computer_id: String, session_id: String) -> Option<ChatSnapshot> {
        projection::chat_snapshot(&self.core, &computer_id, &session_id)
    }

    // -- localized texts ---------------------------------------------------

    pub fn text(&self, key: String) -> String {
        catalog::text(self.core.language(), &key)
    }

    pub fn format_text(&self, key: String, args: Vec<String>) -> String {
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        catalog::format(self.core.language(), &key, &refs)
    }

    pub fn count_text(&self, key: String, count: f64) -> String {
        catalog::count(self.core.language(), &key, count)
    }

    pub fn count_with_text(&self, key: String, first: String, count: f64) -> String {
        catalog::count_with(self.core.language(), &key, &first, count)
    }

    pub fn pair_error_text(&self, error: String, address: String) -> String {
        texts::pair_error_text(self.core.language(), &error, &address)
    }

    pub fn link_text(&self, link: String) -> String {
        let state = match link.as_str() {
            "connecting" => LinkState::Connecting,
            "connected" => LinkState::Connected,
            "offline" => LinkState::Offline,
            "unpaired" => LinkState::Unpaired,
            "local-network" => LinkState::LocalNetwork,
            "update-here" => LinkState::UpdateHere,
            "update-there" => LinkState::UpdateThere,
            _ => LinkState::Offline,
        };
        texts::link_text(self.core.language(), state)
    }

    pub fn mode_name(&self, mode: String) -> String {
        texts::mode_name(self.core.language(), &mode)
    }

    pub fn mode_icon(&self, mode: String) -> String {
        texts::mode_icon(&mode).to_string()
    }

    pub fn duration_text(&self, ms: f64) -> String {
        crate::chat::steps::duration_text(ms)
    }

    pub fn step_time_text(&self, ms: f64, goes_on: bool) -> String {
        crate::chat::steps::step_time_text(ms, goes_on)
    }

    pub fn is_valid_address(&self, text: String) -> bool {
        address::parse_address(text.trim(), crate::protocol::constants::DEFAULT_REMOTE_PORT).is_some()
    }

    pub fn is_pairing_code(&self, text: String) -> bool {
        address::is_pairing_code(text.trim())
    }

    pub fn pairing_link_address(&self, link: String) -> Option<String> {
        read_pairing_link(link.trim()).map(|target| pairing_address(&target))
    }

    // -- lifecycle ---------------------------------------------------------

    pub fn set_active(&self, active: bool) {
        {
            let mut current = self.core.active.lock().unwrap();
            if *current == active {
                // Still refresh focus when told the app is active again.
                if active {
                    drop(current);
                    self.focused_all();
                }
                return;
            }
            *current = active;
        }
        let _guard = self.runtime.enter();
        for client in self.core.clients_list() {
            client.set_active(active);
            if active {
                client.focused();
            }
        }
    }

    pub fn focused_all(&self) {
        let _guard = self.runtime.enter();
        for client in self.core.clients_list() {
            client.focused();
        }
    }

    pub fn set_locales(&self, preferred_locales: Vec<String>) {
        let language = language_for("system", &preferred_locales);
        let changed = {
            let mut current = self.core.language.lock().unwrap();
            if *current == language {
                false
            } else {
                *current = language;
                true
            }
        };
        if changed {
            self.core.invalidate_app();
        }
    }

    pub fn reconnect(&self, computer_id: String) {
        let _guard = self.runtime.enter();
        if let Some(client) = self.core.client(&computer_id) {
            client.reconnect();
        }
    }

    pub fn focused(&self, computer_id: String) {
        if let Some(client) = self.core.client(&computer_id) {
            client.focused();
        }
    }

    pub fn choose_computer(&self, id: String) {
        {
            let mut paired = self.core.paired.lock().unwrap();
            let Some(index) = paired.iter().position(|computer| computer.id == id) else {
                return;
            };
            if index == 0 {
                return;
            }
            let chosen = paired.remove(index);
            paired.insert(0, chosen);
        }
        self.core.save();
        self.core.invalidate_app();
    }

    pub fn remove_computer(&self, id: String) {
        if let Some(client) = self.core.client(&id) {
            client.stop();
        }
        self.core.clients.lock().unwrap().remove(&id);
        self.core
            .paired
            .lock()
            .unwrap()
            .retain(|computer| computer.id != id);
        self.core.views.lock().unwrap().remove(&id);
        self.core.save();
        self.core.invalidate_app();
    }

    // -- pairing -----------------------------------------------------------

    pub async fn pair_by_address(&self, address: String, code: String) -> PairOutcome {
        let core = self.core.clone();
        let trimmed = address.trim().to_string();
        if address::parse_address(&trimmed, crate::protocol::constants::DEFAULT_REMOTE_PORT).is_none() {
            return PairOutcome::Failed {
                error: "invalid-address".to_string(),
                address: trimmed,
            };
        }
        let place = match address::parse_address(&trimmed, crate::protocol::constants::DEFAULT_REMOTE_PORT) {
            Some(parsed) => PairingPlace {
                hosts: vec![parsed.host],
                port: parsed.port,
                fingerprint: None,
                relay: None,
            },
            None => {
                return PairOutcome::Failed {
                    error: "invalid-address".to_string(),
                    address: trimmed,
                }
            }
        };
        self.runtime
            .spawn(async move { pair_with_code(core, place, code, trimmed).await })
            .await
            .unwrap_or(PairOutcome::Failed {
                error: "unreachable".to_string(),
                address: String::new(),
            })
    }

    pub async fn pair_by_link(&self, link: String) -> PairOutcome {
        let core = self.core.clone();
        let trimmed = link.trim().to_string();
        self.runtime
            .spawn(async move { pair_link_inner(core, trimmed).await })
            .await
            .unwrap_or(PairOutcome::Failed {
                error: "unreachable".to_string(),
                address: String::new(),
            })
    }

    // -- session actions ---------------------------------------------------

    pub fn open_chat(&self, computer_id: String, session_id: String) {
        if let Some(client) = self.core.client(&computer_id) {
            client.open_chat(&session_id, CHAT_VIEW_ROWS);
        }
    }

    pub fn close_chat(&self, computer_id: String, session_id: String) {
        if let Some(client) = self.core.client(&computer_id) {
            client.close_chat(&session_id);
        }
    }

    pub fn set_draft(&self, computer_id: String, key: String, text: String) {
        if let Some(client) = self.core.client(&computer_id) {
            client.set_draft(&key, &text);
        }
    }

    pub fn load_earlier(&self, computer_id: String, session_id: String) {
        if let Some(client) = self.core.client(&computer_id) {
            client.load_earlier(&session_id);
        }
    }

    pub fn answer_ask(
        &self,
        computer_id: String,
        session_id: String,
        ask_id: i64,
        answer: UiAnswer,
    ) {
        let answers: Option<serde_json::Map<String, serde_json::Value>> =
            if answer.allow && !answer.answers.is_empty() {
                Some(
                    answer
                        .answers
                        .into_iter()
                        .map(|(key, value)| (key, serde_json::Value::String(value)))
                        .collect(),
                )
            } else {
                None
            };
        let reply = ChatViewAnswer {
            allow: answer.allow,
            always: answer.always,
            answers,
            mode: answer.mode,
        };
        if let Some(client) = self.core.client(&computer_id) {
            client.answer_ask(&session_id, ask_id, &reply);
        }
    }

    pub async fn open_place(
        &self,
        computer_id: String,
        root: String,
        worktree_path: Option<String>,
    ) -> PlaceTap {
        let core = self.core.clone();
        self.runtime
            .spawn(async move { open_place_inner(core, computer_id, root, worktree_path).await })
            .await
            .unwrap_or(PlaceTap::Nothing)
    }

    pub async fn open_saved(&self, computer_id: String, saved_id: String) -> SavedOutcome {
        let core = self.core.clone();
        self.runtime
            .spawn(async move { open_saved_inner(core, computer_id, saved_id).await })
            .await
            .unwrap_or(SavedOutcome {
                session_id: None,
                message: Some("error".to_string()),
            })
    }

    pub async fn resume_session(&self, computer_id: String, session_id: String) -> SavedOutcome {
        let core = self.core.clone();
        self.runtime
            .spawn(async move {
                let saved_id = core
                    .view_clone(&computer_id)
                    .and_then(|view| view.sessions.get(&session_id).cloned())
                    .and_then(|session| session.info.saved_session_id)
                    .unwrap_or_default();
                open_saved_inner(core, computer_id, saved_id).await
            })
            .await
            .unwrap_or(SavedOutcome {
                session_id: None,
                message: Some("error".to_string()),
            })
    }

    pub async fn new_session(
        &self,
        computer_id: String,
        root: String,
        worktree_path: Option<String>,
        agent_id: String,
    ) -> ActionResultUi {
        let core = self.core.clone();
        let client = core.client(&computer_id);
        let Some(client) = client else {
            return ActionResultUi::Failed {
                message: String::new(),
            };
        };
        self.runtime
            .spawn(async move {
                match client
                    .new_session(&root, worktree_path.as_deref(), &agent_id)
                    .await
                {
                    ActionResult::Ok { session_id } => ActionResultUi::Ok { session_id },
                    ActionResult::Failed { message } => ActionResultUi::Failed { message },
                }
            })
            .await
            .unwrap_or(ActionResultUi::Failed {
                message: String::new(),
            })
    }

    pub async fn close_session(&self, computer_id: String, session_id: String) {
        let core = self.core.clone();
        let _ = self
            .runtime
            .spawn(async move {
                if let Some(client) = core.client(&computer_id) {
                    client.close_session(&session_id).await;
                }
            })
            .await;
    }

    pub async fn send_message(&self, computer_id: String, session_id: String, text: String) -> bool {
        let core = self.core.clone();
        self.runtime
            .spawn(async move {
                let Some(client) = core.client(&computer_id) else {
                    return false;
                };
                let trimmed = text.trim_end().to_string();
                client.send_message(&session_id, &trimmed, None).await
            })
            .await
            .unwrap_or(false)
    }

    pub async fn send_plan_message(&self, computer_id: String, session_id: String) -> bool {
        let core = self.core.clone();
        self.runtime
            .spawn(async move {
                let Some(client) = core.client(&computer_id) else {
                    return false;
                };
                let key = format!("{session_id}/plan");
                let draft = core
                    .view_clone(&computer_id)
                    .and_then(|view| view.drafts.get(&key).cloned())
                    .unwrap_or_default();
                let trimmed = draft.trim_end().to_string();
                if trimmed.is_empty() {
                    return false;
                }
                client.send_message(&session_id, &trimmed, Some(&key)).await
            })
            .await
            .unwrap_or(false)
    }

    pub async fn retract_message(
        &self,
        computer_id: String,
        session_id: String,
        text: String,
        to_draft: bool,
    ) {
        let core = self.core.clone();
        let _ = self
            .runtime
            .spawn(async move {
                if let Some(client) = core.client(&computer_id) {
                    client.retract_message(&session_id, &text, to_draft).await;
                }
            })
            .await;
    }

    pub async fn stop_turn(&self, computer_id: String, session_id: String) {
        let core = self.core.clone();
        let _ = self
            .runtime
            .spawn(async move {
                if let Some(client) = core.client(&computer_id) {
                    client.stop_turn(&session_id).await;
                }
            })
            .await;
    }

    pub async fn change_mode(
        &self,
        computer_id: String,
        session_id: String,
        mode: String,
    ) -> bool {
        let core = self.core.clone();
        self.runtime
            .spawn(async move {
                let Some(client) = core.client(&computer_id) else {
                    return false;
                };
                client.change_mode(&session_id, &mode).await
            })
            .await
            .unwrap_or(false)
    }

    pub async fn compact(&self, computer_id: String, session_id: String) -> bool {
        let core = self.core.clone();
        self.runtime
            .spawn(async move {
                let Some(client) = core.client(&computer_id) else {
                    return false;
                };
                client.compact(&session_id).await
            })
            .await
            .unwrap_or(false)
    }

    pub async fn list_commands(&self, computer_id: String, session_id: String) -> Vec<UiCommand> {
        let core = self.core.clone();
        self.runtime
            .spawn(async move {
                let Some(client) = core.client(&computer_id) else {
                    return Vec::new();
                };
                client
                    .list_commands(&session_id)
                    .await
                    .into_iter()
                    .map(|command| UiCommand {
                        name: command.name,
                        description: command.description,
                    })
                    .collect()
            })
            .await
            .unwrap_or_default()
    }
}

// ---------------------------------------------------------------------------
// Pairing helpers
// ---------------------------------------------------------------------------

async fn phone_fingerprint(core: &EngineCore) -> Result<String, String> {
    let mut guard = core.identity.lock().await;
    if let Some(fingerprint) = guard.as_ref() {
        return Ok(fingerprint.clone());
    }
    let snapshot = core
        .platform
        .identity_snapshot()
        .map_err(|error| error.to_string())?;
    let fingerprint = if let Some(der) = snapshot.certificate_der {
        fingerprint_of(&der)
    } else {
        let random = random_bytes(16)?;
        let platform = core.platform.clone();
        let certificate = make_certificate(
            &snapshot.public_key,
            &random,
            |tbs| {
                platform
                    .sign_identity(tbs.to_vec())
                    .map_err(|error| error.to_string())
            },
            "Hoot",
            Utc::now(),
        )?;
        core.platform
            .store_certificate(certificate.clone())
            .map_err(|error| error.to_string())?;
        fingerprint_of(&certificate)
    };
    *guard = Some(fingerprint.clone());
    Ok(fingerprint)
}

fn unique_hosts(hosts: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for host in hosts {
        if !out.contains(&host) {
            out.push(host);
        }
    }
    out
}

async fn establish(core: Arc<EngineCore>, paired: crate::pairing::handshake::PairedAt, place: PairingPlace) -> PairOutcome {
    let relay = place.relay.as_ref().map(|relay| address::RemoteAddress {
        host: relay.host.clone(),
        port: relay.port,
    });
    let mut hosts: Vec<String> = Vec::new();
    if let Some(host) = &paired.host {
        hosts.push(host.clone());
    }
    hosts.extend(place.hosts.iter().cloned());
    let computer = PairedComputer {
        id: paired.fingerprint.clone(),
        name: paired.host_name.clone(),
        hosts: unique_hosts(hosts),
        port: place.port,
        relay,
    };
    {
        let mut list = core.paired.lock().unwrap();
        let others: Vec<PairedComputer> = list
            .iter()
            .filter(|candidate| candidate.id != computer.id)
            .cloned()
            .collect();
        let mut next = vec![computer.clone()];
        next.extend(others);
        *list = next;
    }
    core.save();
    if let Some(old) = core.clients.lock().unwrap().remove(&computer.id) {
        old.stop();
    }
    core.views
        .lock()
        .unwrap()
        .insert(computer.id.clone(), ComputerView::empty(&computer.name));
    let client = ComputerClient::new(computer.clone(), core.clone());
    core.clients
        .lock()
        .unwrap()
        .insert(computer.id.clone(), client.clone());
    client.start();
    let active = core.is_active();
    client.set_active(active);
    core.invalidate_computer(&computer.id);
    core.invalidate_app();
    PairOutcome::Ok {
        computer_id: computer.id,
    }
}

async fn pair_with_code(
    core: Arc<EngineCore>,
    place: PairingPlace,
    code: String,
    display_address: String,
) -> PairOutcome {
    let fingerprint = match phone_fingerprint(&core).await {
        Ok(fingerprint) => fingerprint,
        Err(_) => {
            return PairOutcome::Failed {
                error: "unreachable".to_string(),
                address: display_address,
            }
        }
    };
    let options = PairingOptions {
        code,
        name: core.platform.device_name(),
        fingerprint,
    };
    match pair_at(core.transport.clone(), &place, &options, random_bytes).await {
        Ok(paired) => establish(core, paired, place).await,
        Err(error) => PairOutcome::Failed {
            error: error.as_str().to_string(),
            address: display_address,
        },
    }
}

async fn pair_link_inner(core: Arc<EngineCore>, link: String) -> PairOutcome {
    let Some(target) = read_pairing_link(&link) else {
        return PairOutcome::Failed {
            error: "invalid-link".to_string(),
            address: String::new(),
        };
    };
    let display_address = pairing_address(&target);
    let fingerprint = match phone_fingerprint(&core).await {
        Ok(fingerprint) => fingerprint,
        Err(_) => {
            return PairOutcome::Failed {
                error: "unreachable".to_string(),
                address: display_address,
            }
        }
    };
    let place = PairingPlace {
        hosts: target.hosts.clone(),
        port: target.port,
        fingerprint: Some(target.fingerprint.clone()),
        relay: target.relay.clone(),
    };
    let options = PairingOptions {
        code: target.code.clone(),
        name: core.platform.device_name(),
        fingerprint,
    };
    match pair_at(core.transport.clone(), &place, &options, random_bytes).await {
        Ok(paired) => establish(core, paired, place).await,
        Err(error) => {
            let error = match error {
                PairError::Failure(PairingFailure::WrongCode) => "expired".to_string(),
                other => other.as_str().to_string(),
            };
            PairOutcome::Failed {
                error,
                address: display_address,
            }
        }
    }
}

async fn open_saved_inner(core: Arc<EngineCore>, computer_id: String, saved_id: String) -> SavedOutcome {
    let Some(client) = core.client(&computer_id) else {
        return SavedOutcome {
            session_id: None,
            message: Some(String::new()),
        };
    };
    match client.open_saved(&saved_id).await {
        ActionResult::Ok { session_id } => SavedOutcome {
            session_id: Some(session_id),
            message: None,
        },
        ActionResult::Failed { message } => SavedOutcome {
            session_id: None,
            message: Some(message),
        },
    }
}

async fn open_place_inner(
    core: Arc<EngineCore>,
    computer_id: String,
    root: String,
    worktree_path: Option<String>,
) -> PlaceTap {
    let Some(view) = core.view_clone(&computer_id) else {
        return PlaceTap::Nothing;
    };
    let place = project_places(&view)
        .into_iter()
        .find(|entry| entry.project.root == root)
        .and_then(|entry| {
            entry
                .places
                .into_iter()
                .find(|place| place.root == root && place.path == worktree_path)
        });
    let Some(place) = place else {
        return PlaceTap::Nothing;
    };
    let open = open_sessions_in(&view, &place);
    if let Some(session) = most_pressing(&view, &open) {
        return PlaceTap::Session {
            session_id: session.info.id,
        };
    }
    if view.link != LinkState::Connected {
        return PlaceTap::Nothing;
    }
    let latest = closed_sessions_in(&view, &place).into_iter().next();
    if let Some(saved) = latest {
        let outcome = open_saved_inner(core, computer_id, saved.id).await;
        return match outcome.session_id {
            Some(session_id) => PlaceTap::Session { session_id },
            None => PlaceTap::Failed {
                message: outcome.message.unwrap_or_default(),
            },
        };
    }
    if !place.missing {
        PlaceTap::NewSession {
            root: place.root.clone(),
            worktree_path: place.path.clone(),
        }
    } else {
        PlaceTap::Nothing
    }
}

