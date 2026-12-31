//! The UniFFI contract between the Rust core and the native TLS and UI layers.

use std::sync::Arc;

/// The phone's identity: its P-256 public key, and the certificate signed
/// for it if one was stored already.
#[derive(uniffi::Record, Clone, Debug)]
pub struct IdentitySnapshot {
    /// 65-byte uncompressed P-256 point (0x04 || x || y).
    pub public_key: Vec<u8>,
    /// Existing DER certificate if stored; None on first launch.
    pub certificate_der: Option<Vec<u8>>,
}

/// A TLS connection to open through the native TLS layer.
#[derive(uniffi::Record, Clone, Debug)]
pub struct TlsOpenRequest {
    pub host: String,
    pub port: u16,
    /// ALPN protocol: "hoot" or "hoot-pair".
    pub alpn: String,
    /// Expected lowercase 64-char SHA-256 hex fingerprint, if pinning.
    pub expected_fingerprint: Option<String>,
    /// Explicit SNI server name when connecting via a relay.
    pub server_name: Option<String>,
}

#[derive(uniffi::Enum, Clone, Copy, Debug, PartialEq, Eq)]
pub enum TlsOpenError {
    Unreachable,
    NotSharing,
    NotHoot,
    WrongComputer,
    LocalNetwork,
}

#[derive(uniffi::Enum)]
pub enum TlsOpenOutcome {
    Opened {
        channel: Arc<dyn NativeTlsChannel>,
        fingerprint: String,
        /// 32-byte RFC 9266 EXPORTER-Channel-Binding.
        binding: Vec<u8>,
    },
    Failed {
        error: TlsOpenError,
    },
}

/// Implemented by the native TLS layer; receives what arrives on the channel.
#[uniffi::export(with_foreign)]
pub trait TlsChannelListener: Send + Sync {
    /// Called for each '\n'-delimited UTF-8 line received (without trailing '\n').
    fn on_line(&self, line: String);
    /// Called exactly once when the underlying connection closes from either side.
    fn on_closed(&self);
}

/// Implemented by Swift/Kotlin wrapping `Connection`.
#[uniffi::export(with_foreign)]
pub trait NativeTlsChannel: Send + Sync {
    /// Begin reading from the socket after Rust has attached its listener and maxLine.
    fn start_reading(&self);
    /// Set maximum accepted line length in UTF-8 bytes.
    fn set_max_line(&self, max_bytes: u32);
    /// Queue a JSON line (native implementation appends '\n' and enforces the unsent cap).
    fn send_line(&self, line: String);
    /// Close the connection immediately (idempotent).
    fn close_connection(&self);
}

#[derive(Debug, thiserror::Error, uniffi::Error)]
#[uniffi(flat_error)]
pub enum PlatformError {
    #[error("{0}")]
    Failed(String),
}

/// Implemented by the native host app and injected into `HootEngine`.
#[uniffi::export(with_foreign)]
#[async_trait::async_trait]
pub trait NativePlatform: Send + Sync {
    /// Returns the device public point (creating the key if needed) and stored certificate DER if any.
    fn identity_snapshot(&self) -> Result<IdentitySnapshot, PlatformError>;
    /// ECDSA-SHA256 signature in ASN.1 DER over `tbs_der` using the hardware-stored P-256 key.
    fn sign_identity(&self, tbs_der: Vec<u8>) -> Result<Vec<u8>, PlatformError>;
    /// Persist DER certificate after verifying its public key matches the stored private key.
    fn store_certificate(&self, der: Vec<u8>) -> Result<(), PlatformError>;
    /// Wipe key and certificate (for recovery/tests).
    fn reset_identity(&self) -> Result<(), PlatformError>;

    /// Open a TLS 1.3 connection asynchronously. Must NOT start reading until `channel.start_reading()` is called.
    async fn open_tls(
        &self,
        request: TlsOpenRequest,
        listener: Arc<dyn TlsChannelListener>,
    ) -> TlsOpenOutcome;

    /// Directory where `computers.json` is persisted.
    fn storage_dir(&self) -> String;

    /// Human-readable device name.
    fn device_name(&self) -> String;

    /// Ordered BCP-47 preferred language tags.
    fn preferred_locales(&self) -> Vec<String>;
}

/// What changed, for the UI to pull fresh snapshots.
#[derive(uniffi::Enum, Clone, Debug, PartialEq, Eq, Hash)]
pub enum UiInvalidation {
    App,
    Computer { computer_id: String },
    Chat { computer_id: String, session_id: String },
    Alert { title: String, message: Option<String> },
}

#[uniffi::export(with_foreign)]
pub trait HootObserver: Send + Sync {
    fn on_invalidations(&self, events: Vec<UiInvalidation>);
}

// ---------------------------------------------------------------------------
// Snapshots and view models
// ---------------------------------------------------------------------------

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiRelay {
    pub host: String,
    pub port: u16,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiPairedComputer {
    pub id: String,
    pub name: String,
    pub hosts: Vec<String>,
    pub port: u16,
    pub relay: Option<UiRelay>,
    /// Its first address as the user knows it, host:port when not the usual port.
    pub address: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct AppSnapshot {
    /// The computer whose projects and sessions show; the first paired.
    pub active_computer: Option<UiPairedComputer>,
    /// All paired computers, the active one first.
    pub computers: Vec<UiPairedComputer>,
    /// The interface's language tag, e.g. "en", "zh-CN".
    pub language: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiNeedsYouRow {
    pub session_id: String,
    pub name: String,
    pub where_text: String,
    pub tool_id: String,
    pub state: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiSessionChip {
    pub tool_id: String,
    pub state: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiSessionLead {
    pub tool_id: String,
    pub name: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiPlaceRow {
    pub key: String,
    pub root: String,
    pub path: Option<String>,
    pub name: String,
    pub branch: String,
    pub missing: bool,
    /// True for a project's own folder, which has a folder icon and its name at the left.
    pub own: bool,
    /// Whether the row has a second line with its sessions.
    pub has_sessions: bool,
    /// Summary light of the open sessions, when any are open.
    pub summary_state: Option<String>,
    /// Each open session's mark and light, up to six.
    pub chips: Vec<UiSessionChip>,
    /// How many open sessions are beyond the chips shown.
    pub more_chips: i64,
    /// The single open or latest closed session shown when at most one is open.
    pub lead: Option<UiSessionLead>,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct HomeSnapshot {
    pub computer_id: String,
    pub link: String,
    /// Set while the link is not connected.
    pub link_text: Option<String>,
    /// Whether to offer Pair again (link is unpaired).
    pub needs_pair: bool,
    /// First address of the computer, for pairing again.
    pub repair_address: String,
    /// Whether the computer runs an older Hoot without chat views.
    pub old_hoot: bool,
    pub old_hoot_text: Option<String>,
    pub needs_you: Vec<UiNeedsYouRow>,
    /// The computer's own display name as it last told it.
    pub name: String,
    pub places: Vec<UiPlaceRow>,
    pub show_projects_label: bool,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiAgent {
    pub id: String,
    pub title: String,
    pub harness: String,
    pub is_default: bool,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct NewSessionSnapshot {
    /// True until the computer listed its agents.
    pub loading: bool,
    pub agents: Vec<UiAgent>,
    pub computer_name: String,
    pub empty_text: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiSessionTab {
    pub id: String,
    pub tool_id: String,
    pub name: String,
    /// Its light; absent for a closed saved session's tab.
    pub state: Option<String>,
    pub active: bool,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiEndedBar {
    pub text: String,
    pub abnormal: bool,
    pub resumable: bool,
    pub connected: bool,
    pub saved_session_id: Option<String>,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct SessionHeaderSnapshot {
    pub computer_id: String,
    pub session_id: String,
    pub session_name: String,
    pub title_name: String,
    pub branch: String,
    pub has_place: bool,
    pub open_tabs: Vec<UiSessionTab>,
    pub closed_tabs: Vec<UiSessionTab>,
    pub can_add_tab: bool,
    pub ended: Option<UiEndedBar>,
    /// Sibling sessions of the same place in tab order, for choosing the next tab on close.
    pub siblings: Vec<String>,
    pub connected: bool,
    pub missing: bool,
    /// The project's root, while the computer lists its project.
    pub place_root: Option<String>,
    /// The worktree's path, or absent for the project's own folder.
    pub worktree_path: Option<String>,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiLineCount {
    pub added: i64,
    pub removed: i64,
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum CalloutKind {
    Note,
    Tip,
    Important,
    Warning,
    Caution,
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum TableAlign {
    None,
    Left,
    Center,
    Right,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct MdListItem {
    pub task_checked: Option<bool>,
    pub blocks: Vec<MdBlock>,
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum MdInline {
    Text { text: String },
    Strong { children: Vec<MdInline> },
    Emphasis { children: Vec<MdInline> },
    Strikethrough { children: Vec<MdInline> },
    Code { text: String },
    Link { href: String, children: Vec<MdInline> },
    Image { alt: String, href: String },
    LineBreak,
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum MdBlock {
    Heading { level: u8, inlines: Vec<MdInline> },
    Paragraph { inlines: Vec<MdInline> },
    CodeBlock { language: String, text: String },
    Blockquote { blocks: Vec<MdBlock> },
    Callout { kind: CalloutKind, label: String, blocks: Vec<MdBlock> },
    ListBlock { ordered: bool, start: u64, items: Vec<MdListItem> },
    Table {
        alignments: Vec<TableAlign>,
        headers: Vec<Vec<MdInline>>,
        rows: Vec<Vec<Vec<MdInline>>>,
    },
    ThematicBreak,
    Html { text: String },
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum UiDiffKind {
    Plain,
    Added,
    Removed,
    Hunk,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiDiffLine {
    pub text: String,
    pub kind: UiDiffKind,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiInputEntry {
    pub key: String,
    pub value: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiNumberedLine {
    pub number: String,
    pub text: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiTodoItem {
    pub text: String,
    pub status: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiPage {
    pub title: String,
    pub host: String,
    pub excerpt: String,
    pub address: String,
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum UiOutputView {
    /// Lines with numbers, as a Read tool's output.
    Numbered { lines: Vec<UiNumberedLine> },
    /// Markdown, as a WebFetch result.
    Markdown { blocks: Vec<MdBlock> },
    /// Plain output; `empty` when no output text is to show.
    Text {
        text: String,
        failed: bool,
        exit: Option<i64>,
        empty: bool,
    },
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum UiPart {
    Command { purpose: Option<String>, text: String },
    Code { name: String, tone: String, text: String },
    Edit { name: String, before: Vec<String>, after: Vec<String> },
    Patch { name: Option<String>, lines: Vec<UiDiffLine> },
    Input { entries: Vec<UiInputEntry> },
    Output { label: Option<String>, view: UiOutputView },
    Prose { label: Option<String>, dim: bool, blocks: Vec<MdBlock> },
    Todos { items: Vec<UiTodoItem> },
    Pages { pages: Vec<UiPage> },
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum UiCommandOutputState {
    Text,
    Awaiting,
    Empty,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiCommandOutput {
    pub text: String,
    pub failed: bool,
    pub exit: Option<i64>,
    pub state: UiCommandOutputState,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiCallFile {
    pub id: String,
    pub file: Option<String>,
    pub lines: Option<UiLineCount>,
    pub parts: Vec<UiPart>,
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum UiCallBody {
    Command {
        purpose: Option<String>,
        text: String,
        output: UiCommandOutput,
        others: Vec<UiPart>,
    },
    Files {
        files: Vec<UiCallFile>,
        all_parts: Vec<UiPart>,
    },
    Parts {
        parts: Vec<UiPart>,
    },
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiCall {
    pub id: String,
    pub name: String,
    pub subject: String,
    /// The file by its whole path, if any.
    pub file: Option<String>,
    pub lines: Option<UiLineCount>,
    pub status: String,
    pub writing: bool,
    pub pictures: Option<i64>,
    pub began: Option<f64>,
    pub ended: Option<f64>,
    /// What there is to see of it, one part under the other.
    pub parts: Vec<UiPart>,
    /// How ToolParts lays the call out.
    pub body: UiCallBody,
    /// What the approval card shows beside the tool name, or empty when the command says it.
    pub approval_subject: String,
}

#[allow(clippy::large_enum_variant)]
#[derive(uniffi::Enum, Clone, Debug)]
pub enum UiStepDetail {
    Thought { blocks: Vec<MdBlock>, writing: bool },
    Call(UiCall),
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiStepRow {
    pub id: String,
    pub is_thought: bool,
    pub status: String,
    pub icon: String,
    pub text: String,
    pub lines: Option<UiLineCount>,
    /// "Failed" when the step failed.
    pub failed_label: Option<String>,
    /// Time base for the step's live timer.
    pub time_ms: f64,
    pub time_since: Option<f64>,
    pub has_more: bool,
    pub detail: UiStepDetail,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiDeed {
    pub text: String,
    pub added: i64,
    pub removed: i64,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiStepsSummary {
    pub summary: Option<String>,
    pub purpose_prefix: Option<String>,
    pub deeds: Vec<UiDeed>,
    pub icons: Vec<String>,
    pub done_count: i64,
    pub failed_count: i64,
    pub only_lines: Option<UiLineCount>,
    pub goes_on: bool,
    pub time_ms: f64,
    pub time_since: Option<f64>,
    pub only: bool,
    pub label_done: Option<String>,
    pub label_failures: Option<String>,
    pub label_failed: Option<String>,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiSteps {
    pub id: String,
    pub summary: UiStepsSummary,
    pub only: Option<UiStepRow>,
    pub rows: Vec<UiStepRow>,
    pub show_collapse: bool,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiMode {
    pub id: String,
    pub name: String,
    pub icon: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiPlanAsk {
    pub ask_id: i64,
    pub modes: Vec<UiMode>,
    pub stops: bool,
    pub takes_words: bool,
    pub draft: String,
    pub draft_key: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiPlanCard {
    pub id: String,
    pub blocks: Vec<MdBlock>,
    pub approved: bool,
    pub mode_label: Option<String>,
    pub mode_icon: Option<String>,
    pub version: Option<u32>,
    pub writing: bool,
    pub over: bool,
    pub ask: Option<UiPlanAsk>,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiPreview {
    pub lang: String,
    pub code: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiQuestionOption {
    pub label: String,
    pub shown_label: String,
    pub is_recommended: bool,
    pub description: String,
    pub preview: Option<UiPreview>,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiAskedQuestion {
    pub question: String,
    pub header: String,
    pub title: String,
    pub blocks: Vec<MdBlock>,
    pub show_header: bool,
    pub options: Vec<UiQuestionOption>,
    pub several: bool,
    pub current: Option<String>,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiQuestionsCard {
    pub id: String,
    pub questions: Vec<UiAskedQuestion>,
    pub answers: Option<Vec<String>>,
    pub over: bool,
    pub passes: bool,
    pub asking: bool,
    /// The id of the question item in the conversation.
    pub item_id: String,
    /// The ask to answer, while asking.
    pub ask_id: Option<i64>,
    /// Whether the user already answered it in the chat.
    pub answered: bool,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiApprovalCall {
    pub call: UiCall,
    pub subject: String,
    pub agent: Option<String>,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiApprovalCard {
    pub ask_id: i64,
    pub calls: Vec<UiApprovalCall>,
    pub always_label: Option<String>,
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum UiAskCard {
    Approval(UiApprovalCard),
    Questions(UiQuestionsCard),
    Plan(UiPlanCard),
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiNotice {
    pub level: String,
    pub text: String,
    pub detail: String,
}

#[allow(clippy::large_enum_variant)]
#[derive(uniffi::Enum, Clone, Debug)]
pub enum UiEntry {
    Message {
        id: String,
        text: String,
        pictures: Vec<String>,
        sending: bool,
    },
    Prose {
        id: String,
        blocks: Vec<MdBlock>,
    },
    Steps {
        steps: UiSteps,
        /// "idle", "busy" or "waiting", for the live state of its line.
        status: String,
    },
    Plan(UiPlanCard),
    Questions(UiQuestionsCard),
    Approval(UiApprovalCard),
    Output {
        id: String,
        text: String,
    },
    Note {
        id: String,
        text: String,
    },
    Background {
        id: String,
        state: String,
        state_label: String,
        text: String,
        is_agent: bool,
        mono: bool,
        failed: bool,
    },
    Notice {
        id: String,
        level: String,
        text: String,
        detail: String,
    },
    Ended {
        id: String,
        text: String,
    },
    Stopped {
        id: String,
        text: String,
    },
    Compacted {
        id: String,
        blocks: Option<Vec<MdBlock>>,
    },
    Markdown {
        id: String,
        blocks: Vec<MdBlock>,
    },
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum UiActivity {
    /// Nothing to show.
    None,
    Doing {
        /// Whether a spinner shows beside the text.
        spinner: bool,
        /// Whether the text is in the warning color (waiting for the user).
        waiting: bool,
        /// The status text, such as "Running 2 commands" or "Working".
        text: String,
        known: bool,
        time_ms: f64,
        time_since: Option<f64>,
    },
    Ended { text: String },
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiWaitingMessage {
    pub text: String,
    pub shown_text: String,
    pub can_go: bool,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiCommand {
    pub name: String,
    pub description: String,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiComposer {
    pub notices: Vec<UiNotice>,
    pub waiting: Vec<UiWaitingMessage>,
    pub draft: String,
    pub mode: Option<UiMode>,
    pub modes: Vec<UiMode>,
    pub can_stop: bool,
    pub connected: bool,
    /// Slash command autocomplete: matches for the typed prefix.
    pub commands: Vec<UiCommand>,
    /// Whether every command can be sent from the chat (anywhere matching).
    pub takes_all_commands: bool,
    /// The prefix being typed after a slash, when the draft is a slash command.
    pub command_prefix: Option<String>,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct ChatSnapshot {
    pub computer_id: String,
    pub session_id: String,
    pub computer_name: String,
    pub tool_id: String,
    /// The chat view tool while the session can show one; absent until it can.
    pub tool: Option<String>,
    /// `Some(false)` when the host runs an older Hoot without chat views.
    pub chat_supported: Option<bool>,
    /// Whether the session's agent can show its chat on the phone.
    pub supported: bool,
    pub session_exited: bool,
    pub folder: String,
    pub has_rows: bool,
    pub earlier: bool,
    pub has_earlier: bool,
    pub status: String,
    pub began: Vec<UiNotice>,
    /// The ordered entries to render.
    pub entries: Vec<UiEntry>,
    pub activity: UiActivity,
    /// The label of the floating pill while waiting for the user, when scrolled away.
    pub awaits_text: Option<String>,
    /// Whether the agent waits on the user in its terminal alone.
    pub waits_elsewhere: bool,
    pub waits_text: Option<String>,
    pub composer: Option<UiComposer>,
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum PairOutcome {
    Ok { computer_id: String },
    Failed { error: String, address: String },
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum PlaceTap {
    Session { session_id: String },
    NewSession { root: String, worktree_path: Option<String> },
    Nothing,
    Failed { message: String },
}

#[derive(uniffi::Enum, Clone, Debug)]
pub enum ActionResultUi {
    Ok { session_id: String },
    Failed { message: String },
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct SavedOutcome {
    pub session_id: Option<String>,
    pub message: Option<String>,
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct UiAnswer {
    pub allow: bool,
    pub always: Option<bool>,
    pub answers: std::collections::HashMap<String, String>,
    pub mode: Option<String>,
}
