//! What the phone knows of a computer and its sessions, as `store.ts` and
//! `chat-events.ts` keep it.

use std::collections::HashMap;

use crate::chat::types::*;
use crate::host::schemas::{RemoteProject, Welcome};
use crate::protocol::constants::CHAT_VIEW_ROWS;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LinkState {
    Connecting,
    Connected,
    Offline,
    Unpaired,
    LocalNetwork,
    UpdateHere,
    UpdateThere,
}

impl LinkState {
    pub fn as_str(self) -> &'static str {
        match self {
            LinkState::Connecting => "connecting",
            LinkState::Connected => "connected",
            LinkState::Offline => "offline",
            LinkState::Unpaired => "unpaired",
            LinkState::LocalNetwork => "local-network",
            LinkState::UpdateHere => "update-here",
            LinkState::UpdateThere => "update-there",
        }
    }
}

/// The state a session's light shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum SessionState {
    Waiting,
    EndedUnexpectedly,
    Error,
    Ended,
    Done,
    Working,
    Starting,
    Offline,
    Idle,
    Running,
}

impl SessionState {
    pub fn as_str(self) -> &'static str {
        match self {
            SessionState::Waiting => "waiting",
            SessionState::EndedUnexpectedly => "ended-unexpectedly",
            SessionState::Error => "error",
            SessionState::Ended => "ended",
            SessionState::Done => "done",
            SessionState::Working => "working",
            SessionState::Starting => "starting",
            SessionState::Offline => "offline",
            SessionState::Idle => "idle",
            SessionState::Running => "running",
        }
    }
}

/// A session that runs on a computer, or ended there and is kept for reading.
#[derive(Clone, Debug, PartialEq)]
pub struct SessionView {
    pub info: HostSession,
    pub custom_name: Option<String>,
    pub created_at: f64,
    /// True when the agent finished a turn while this session was not being viewed.
    pub unread: bool,
    /// True after a main-agent StopFailure hook until a new turn starts.
    pub has_error: bool,
}

impl SessionView {
    pub fn new(info: HostSession) -> Self {
        Self {
            info,
            custom_name: None,
            created_at: now_ms(),
            unread: false,
            has_error: false,
        }
    }
}

pub fn now_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as f64)
        .unwrap_or(0.0)
}

/// A message on its way from the chat into the conversation.
#[derive(Clone, Debug, PartialEq)]
pub struct SendingMessage {
    pub id: u64,
    pub text: String,
    /// Whether the agent was at something else as it was sent, which it reads after.
    pub waits: bool,
}

/// A row of the conversation that its agent does not keep.
#[derive(Clone, Debug, PartialEq)]
pub struct AddedRow {
    pub row: ChatViewRow,
    /// The row it came after; `None` where it was the first.
    pub after: Option<String>,
}

/// What the user answered in the chat last, by the id of what was asked.
#[derive(Clone, Debug, PartialEq)]
pub struct Answered {
    pub ask: i64,
    pub answers: HashMap<String, String>,
}

/// What the phone has of a session's chat view.
#[derive(Clone, Debug, PartialEq)]
pub struct MobileChatView {
    pub tool: Option<ToolId>,
    pub content: ChatViewContent,
    pub rows: usize,
    pub sending: Vec<SendingMessage>,
    pub retracted: Vec<String>,
    pub added: Vec<AddedRow>,
    pub answered: Option<Answered>,
}

impl Default for MobileChatView {
    fn default() -> Self {
        Self {
            tool: None,
            content: ChatViewContent::default(),
            rows: CHAT_VIEW_ROWS,
            sending: Vec::new(),
            retracted: Vec::new(),
            added: Vec::new(),
            answered: None,
        }
    }
}

/// What the phone knows of a computer: how it is connected, and what it last listed.
#[derive(Clone, Debug, PartialEq)]
pub struct ComputerView {
    pub link: LinkState,
    pub name: String,
    pub platform: Option<String>,
    /// `None` until checked on connect, `Some(false)` when the host runs an older Hoot.
    pub chat_supported: Option<bool>,
    pub projects: Option<Vec<RemoteProject>>,
    pub listed: bool,
    pub sessions: HashMap<String, SessionView>,
    pub saved_sessions: Vec<SavedSession>,
    pub worktrees: HashMap<String, Vec<Worktree>>,
    pub project_folders: HashMap<String, ProjectFolder>,
    pub agents: Option<Vec<Agent>>,
    pub chat_views: HashMap<String, MobileChatView>,
    pub drafts: HashMap<String, String>,
}

impl ComputerView {
    pub fn empty(name: &str) -> Self {
        Self {
            link: LinkState::Connecting,
            name: name.to_string(),
            platform: None,
            chat_supported: None,
            projects: None,
            listed: false,
            sessions: HashMap::new(),
            saved_sessions: Vec::new(),
            worktrees: HashMap::new(),
            project_folders: HashMap::new(),
            agents: None,
            chat_views: HashMap::new(),
            drafts: HashMap::new(),
        }
    }

    pub fn apply_welcome(&mut self, welcome: &Welcome) {
        self.name = welcome.name.clone();
        self.platform = Some(welcome.platform.clone());
    }
}
