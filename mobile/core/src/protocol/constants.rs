//! Protocol constants, matching the desktop's `remote-protocol.ts`, `pairing.ts`,
//! `remote.ts`, `relay.ts` and `chat-view.ts` verbatim.

pub const PROTOCOL_VERSION: u32 = 1;
pub const SESSION_PROTOCOL: &str = "hoot";
pub const PAIRING_PROTOCOL: &str = "hoot-pair";

pub const DEFAULT_REMOTE_PORT: u16 = 4668;
pub const DEFAULT_RELAY_PORT: u16 = 4678;

pub const MAX_SESSION_LINE: usize = 64 * 1024 * 1024;
pub const MAX_GREETING_LINE: usize = 4_096;
pub const MAX_PAIRING_LINE: usize = 4_096;
/// The native TLS layer counts UTF-8 bytes where the protocol counts characters.
pub const BYTES_PER_CHARACTER: usize = 3;

pub const GREETING_TIMEOUT_MS: u64 = 15_000;
pub const PAIRING_STEP_TIMEOUT_MS: u64 = 15_000;
pub const CALL_TIMEOUT_MS: u64 = 30_000;
pub const PING_INTERVAL_MS: u64 = 15_000;
pub const IDLE_TIMEOUT_MS: u64 = 45_000;
pub const RELAY_DELAY_MS: u64 = 500;
pub const RELAY_RETRY_MS: u64 = 2_000;
pub const RETRY_DELAYS_MS: [u64; 6] = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000];

pub const MAX_NAME_LENGTH: usize = 100;
pub const MAX_LISTED: usize = 10_000;
pub const MAX_HOSTS: usize = 16;
pub const MAX_PAIRING_LINK_HOSTS: usize = 8;
pub const PAIRING_CODE_LENGTH: usize = 6;

pub const CHAT_VIEW_ROWS: usize = 400;
pub const MAX_CHAT_VIEW_ROWS: usize = 4_000;
pub const SHORT_TURN_MS: f64 = 1_000.0;
pub const DEFAULT_SESSION_COLS: u32 = 120;
pub const DEFAULT_SESSION_ROWS: u32 = 40;
pub const ARRIVAL_MS_COMMAND: u64 = 1_500;
pub const ARRIVAL_MS_MESSAGE: u64 = 15_000;

/// The host's functions that answer nothing, sent as events without `i`.
pub const HOST_EVENTS: [&str; 14] = [
    "writeSession",
    "resizeSession",
    "leaveSession",
    "leaveSessions",
    "renameSession",
    "renameSavedSession",
    "setSavedSessionTitle",
    "watchFiles",
    "windowFocused",
    "openChatView",
    "closeChatView",
    "answerChatView",
    "stopIssueChat",
    "forgetIssueChat",
];

/// The host's functions whose answer is awaited for as long as the connection stays up.
pub const UNTIMED_HOST_CALLS: [&str; 12] = [
    "newWorktreeOptions",
    "worktreeSubmodules",
    "createWorktree",
    "removeWorktree",
    "mergeWorktree",
    "worktreeLosses",
    "deleteWorktree",
    "sendIssueToAgent",
    "runRoutine",
    "moveEntries",
    "addIssueMedia",
    "sendIssueChat",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum OlderHoot {
    UpdateHere,
    UpdateThere,
}

impl OlderHoot {
    pub fn as_str(self) -> &'static str {
        match self {
            OlderHoot::UpdateHere => "update-here",
            OlderHoot::UpdateThere => "update-there",
        }
    }
}

/// Which is older, of the phone and a host that speaks protocol version `theirs`.
pub fn older_hoot(theirs: i64) -> OlderHoot {
    if theirs > PROTOCOL_VERSION as i64 {
        OlderHoot::UpdateHere
    } else {
        OlderHoot::UpdateThere
    }
}

pub fn is_host_event(name: &str) -> bool {
    HOST_EVENTS.contains(&name)
}

pub fn is_untimed_host_call(name: &str) -> bool {
    UNTIMED_HOST_CALLS.contains(&name)
}
