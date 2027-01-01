//! The chat view data model, shared by the conversation readers, the event
//! engine, the state layer and the UI projections.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// Every coding agent the desktop supports; `Shell` is the plain terminal.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToolId {
    Claude,
    Codex,
    OpenCode,
    Antigravity,
    Pi,
    DeepSeek,
    Grok,
    Shell,
}

impl ToolId {
    pub fn as_str(self) -> &'static str {
        match self {
            ToolId::Claude => "claude",
            ToolId::Codex => "codex",
            ToolId::OpenCode => "opencode",
            ToolId::Antigravity => "antigravity",
            ToolId::Pi => "pi",
            ToolId::DeepSeek => "deepseek",
            ToolId::Grok => "grok",
            ToolId::Shell => "shell",
        }
    }

    pub fn parse(text: &str) -> Option<ToolId> {
        match text {
            "claude" => Some(ToolId::Claude),
            "codex" => Some(ToolId::Codex),
            "opencode" => Some(ToolId::OpenCode),
            "antigravity" => Some(ToolId::Antigravity),
            "pi" => Some(ToolId::Pi),
            "deepseek" => Some(ToolId::DeepSeek),
            "grok" => Some(ToolId::Grok),
            "shell" => Some(ToolId::Shell),
            _ => None,
        }
    }

    /// Whether this is one of the seven coding agents.
    pub fn is_coding(self) -> bool {
        self != ToolId::Shell
    }

    /// The product's name, as the desktop shows it in menus.
    pub fn label(self) -> &'static str {
        match self {
            ToolId::Claude => "Claude Code",
            ToolId::Codex => "Codex",
            ToolId::OpenCode => "OpenCode",
            ToolId::Antigravity => "Antigravity CLI",
            ToolId::Pi => "Pi",
            ToolId::DeepSeek => "DeepSeek Harness",
            ToolId::Grok => "Grok Build",
            ToolId::Shell => "Terminal",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SessionExit {
    pub code: Option<i64>,
    pub signal: Option<String>,
    pub abnormal: bool,
}

impl SessionExit {
    pub fn is_normal(&self) -> bool {
        !self.abnormal && self.signal.is_none() && self.code == Some(0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionStatus {
    Running,
    Exited,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostSession {
    pub id: String,
    pub project_root: String,
    pub worktree_path: Option<String>,
    pub saved_session_id: Option<String>,
    pub tool_id: ToolId,
    pub provider_id: Option<String>,
    pub issue_id: Option<i64>,
    pub status: SessionStatus,
    pub exit: Option<SessionExit>,
    pub program: Option<String>,
    pub sent_first_message: Option<bool>,
    pub chat_view: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedSession {
    pub id: String,
    pub tool_id: ToolId,
    pub folder: String,
    pub conversation_id: Option<String>,
    pub title: String,
    pub custom_name: Option<String>,
    pub has_messages: bool,
    pub created_at: f64,
    pub last_opened_at: f64,
    pub provider_id: Option<String>,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub agent_id: Option<String>,
    pub project_root: String,
    pub worktree_path: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    pub path: String,
    pub branch: Option<String>,
    pub display_name: String,
    pub name: Option<String>,
    pub issue_id: Option<i64>,
    pub created_at: f64,
    pub missing: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFolder {
    pub missing: bool,
    pub branch: Option<String>,
    pub display_name: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Agent {
    pub id: String,
    pub harness: ToolId,
    pub name: String,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub is_default: bool,
}

impl Agent {
    /// Its title as the desktop writes it: the model and effort, else the name.
    pub fn title(&self) -> String {
        match &self.model {
            None => self.name.clone(),
            Some(model) => match &self.effort {
                None => model.clone(),
                Some(effort) => format!("{model} · {effort}"),
            },
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NoticeLevel {
    Warning,
    Error,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Notice {
    pub level: NoticeLevel,
    pub text: String,
    pub detail: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ToolUse {
    pub id: String,
    pub name: String,
    pub input: Value,
    pub began: Option<f64>,
    pub ended: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolResult {
    pub id: String,
    pub text: String,
    pub is_error: bool,
    pub result: Option<Value>,
    pub pictures: Option<i64>,
    pub began: Option<f64>,
    pub ended: Option<f64>,
    pub mode: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct QuestionOption {
    pub label: String,
    pub description: String,
    pub preview: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AskedQuestion {
    pub question: String,
    pub header: String,
    pub options: Vec<QuestionOption>,
    pub several: bool,
    pub current: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AnsweredQuestions {
    pub questions: Vec<AskedQuestion>,
    pub answers: Option<Vec<String>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RowRole {
    User,
    Assistant,
    Thought,
    Notice,
    Output,
    Stopped,
    Compacted,
    Ended,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ChatViewRow {
    pub id: String,
    pub role: RowRole,
    #[serde(default)]
    pub text: String,
    pub at: Option<f64>,
    pub rewinds: Option<bool>,
    pub began: Option<f64>,
    pub ended: Option<f64>,
    pub level: Option<NoticeLevel>,
    pub detail: Option<String>,
    pub took: Option<f64>,
    pub asked: Option<AnsweredQuestions>,
    pub uses: Option<Vec<ToolUse>>,
    pub results: Option<Vec<ToolResult>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatViewAsk {
    pub id: i64,
    pub tool: String,
    pub input: Map<String, Value>,
    pub agent: Option<String>,
    pub suggestions: Vec<Value>,
    pub skips: Option<bool>,
    pub edited: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ChatViewSettings {
    pub model: Option<ModelRef>,
    pub effort: Option<String>,
    pub mode: Option<String>,
    pub modes: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ModelRef {
    pub provider: Option<String>,
    pub id: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct ContextFill {
    pub percent: f64,
    pub tokens: f64,
    pub window: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChatViewStatus {
    Busy,
    Waiting,
    Idle,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatViewState {
    pub tool: ToolId,
    pub status: ChatViewStatus,
    pub since: Option<f64>,
    pub waiting_for: Option<String>,
    pub turn: Option<String>,
    pub compacting: Option<bool>,
    pub asks: Vec<ChatViewAsk>,
    pub settings: Option<ChatViewSettings>,
    /// Absent from a host that did not tell; `Some(None)` for a context told as null.
    pub context: Option<Option<ContextFill>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum ChatViewEvent {
    Available {
        tool: Option<ToolId>,
    },
    State {
        status: ChatViewStatus,
        since: Option<f64>,
        #[serde(rename = "waitingFor")]
        waiting_for: Option<String>,
        turn: Option<String>,
        compacting: Option<bool>,
    },
    Rows {
        rows: Vec<ChatViewRow>,
        reset: bool,
        earlier: bool,
    },
    Thought {
        id: Option<String>,
        from: usize,
        text: String,
        began: Option<f64>,
        ended: Option<f64>,
        before: Option<f64>,
    },
    Answer {
        id: Option<i64>,
        from: usize,
        text: String,
    },
    Calls {
        uses: Vec<ToolUse>,
    },
    Queued {
        texts: Vec<String>,
        retractable: Option<usize>,
    },
    Asks {
        asks: Vec<ChatViewAsk>,
    },
    Notices {
        began: Vec<Notice>,
        now: Vec<Notice>,
    },
    Warned {
        row: ChatViewRow,
    },
    Written {
        tokens: f64,
    },
    Offered {
        modes: Vec<String>,
    },
    Settings {
        settings: ChatViewSettings,
    },
    Context {
        context: Option<ContextFill>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ThoughtState {
    pub id: String,
    pub text: String,
    pub began: Option<f64>,
    pub ended: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AnswerState {
    pub id: i64,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BeforeThought {
    pub id: String,
    pub written: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ChatViewContent {
    pub rows: Option<Vec<ChatViewRow>>,
    pub earlier: bool,
    pub thought: Option<ThoughtState>,
    pub answer: Option<AnswerState>,
    pub calls: Vec<ToolUse>,
    pub queued: Vec<String>,
    pub retractable: usize,
    pub status: ChatViewStatus,
    pub since: Option<f64>,
    pub worked: Option<f64>,
    pub waiting_for: Option<String>,
    pub turn: Option<String>,
    pub had_turn: bool,
    pub compacting: bool,
    pub asks: Vec<ChatViewAsk>,
    pub offered: Vec<String>,
    pub began: Vec<Notice>,
    pub now: Vec<Notice>,
    pub written: f64,
    pub before_thought: Option<BeforeThought>,
    pub settings: Option<ChatViewSettings>,
    pub context: Option<ContextFill>,
}

impl Default for ChatViewContent {
    fn default() -> Self {
        Self {
            rows: None,
            earlier: false,
            thought: None,
            answer: None,
            calls: Vec::new(),
            queued: Vec::new(),
            retractable: 0,
            status: ChatViewStatus::Idle,
            since: None,
            worked: Some(0.0),
            waiting_for: None,
            turn: None,
            had_turn: false,
            compacting: false,
            asks: Vec::new(),
            offered: Vec::new(),
            began: Vec::new(),
            now: Vec::new(),
            written: 0.0,
            before_thought: None,
            settings: None,
            context: None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TodoStatus {
    Open,
    Now,
    Done,
    Dropped,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Todo {
    pub text: String,
    pub status: TodoStatus,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FoundPage {
    pub title: String,
    pub address: String,
    pub excerpt: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ShellLanguage {
    Sh,
    Ps1,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ToolPart {
    Command {
        text: String,
        language: ShellLanguage,
        purpose: Option<String>,
    },
    Code {
        text: String,
        name: String,
    },
    Input {
        input: Map<String, Value>,
    },
    Edit {
        name: String,
        before: String,
        after: String,
    },
    Patch {
        patch: String,
    },
    Output {
        text: String,
        failed: bool,
        exit: Option<i64>,
    },
    Prose {
        text: String,
    },
    Todos {
        todos: Vec<Todo>,
    },
    Pages {
        pages: Vec<FoundPage>,
    },
}

impl ToolPart {
    /// The part's text, where it has one, for what a call already said.
    pub fn text(&self) -> Option<&str> {
        match self {
            ToolPart::Command { text, .. }
            | ToolPart::Code { text, .. }
            | ToolPart::Output { text, .. }
            | ToolPart::Prose { text } => Some(text),
            ToolPart::Patch { patch } => Some(patch),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct LineCount {
    pub added: i64,
    pub removed: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToolStatus {
    Running,
    Done,
    Failed,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub subject: String,
    pub file: Option<String>,
    pub lines: Option<LineCount>,
    pub status: ToolStatus,
    #[serde(default)]
    pub writing: bool,
    pub parts: Vec<ToolPart>,
    pub changes: Option<Vec<ToolCall>>,
    pub pictures: Option<i64>,
    pub began: Option<f64>,
    pub ended: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThoughtStatus {
    Running,
    Done,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Thought {
    pub id: String,
    pub text: String,
    pub status: ThoughtStatus,
    pub began: Option<f64>,
    pub ended: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BackgroundState {
    Done,
    Failed,
    Stopped,
    Running,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ChatViewItem {
    Message {
        id: String,
        text: String,
        at: Option<f64>,
        rewinds: Option<bool>,
    },
    Prose {
        id: String,
        text: String,
    },
    Thought {
        id: String,
        text: String,
        status: ThoughtStatus,
        began: Option<f64>,
        ended: Option<f64>,
    },
    Calls {
        id: String,
        calls: Vec<ToolCall>,
    },
    Plan {
        id: String,
        text: String,
        approved: bool,
        writing: Option<bool>,
        mode: Option<String>,
    },
    Questions {
        id: String,
        questions: Vec<AskedQuestion>,
        answers: Option<Vec<String>>,
    },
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
        state: BackgroundState,
        call: Option<Box<ToolCall>>,
        text: String,
    },
    Notice {
        id: String,
        level: NoticeLevel,
        text: String,
        detail: String,
    },
    Ended {
        id: String,
        took: f64,
    },
    Stopped {
        id: String,
        took: Option<f64>,
    },
    Compacted {
        id: String,
        summary: String,
    },
}

impl ChatViewItem {
    pub fn id(&self) -> &str {
        match self {
            ChatViewItem::Message { id, .. }
            | ChatViewItem::Prose { id, .. }
            | ChatViewItem::Thought { id, .. }
            | ChatViewItem::Calls { id, .. }
            | ChatViewItem::Plan { id, .. }
            | ChatViewItem::Questions { id, .. }
            | ChatViewItem::Output { id, .. }
            | ChatViewItem::Note { id, .. }
            | ChatViewItem::Background { id, .. }
            | ChatViewItem::Notice { id, .. }
            | ChatViewItem::Ended { id, .. }
            | ChatViewItem::Stopped { id, .. }
            | ChatViewItem::Compacted { id, .. } => id,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum AlwaysAllowed {
    Edits,
    Files { files: Vec<String> },
    These { these: Vec<String>, session: bool },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum AskCard {
    Approval {
        calls: Vec<ToolCall>,
        always: Option<AlwaysAllowed>,
    },
    Questions {
        questions: Vec<AskedQuestion>,
        #[serde(default)]
        passes: bool,
    },
    Plan {
        plan: Option<String>,
        modes: Vec<String>,
        edited: Option<String>,
        #[serde(default)]
        edits: bool,
        #[serde(default)]
        stops: bool,
        #[serde(rename = "takesWords", default)]
        takes_words: bool,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PlanCall {
    pub text: String,
    pub approved: bool,
    pub mode: Option<String>,
}

/// A `steps` item in the UI projection: consecutive calls and thoughts.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct StepsItem {
    pub id: String,
    pub steps: Vec<Step>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Step {
    Call {
        call: ToolCall,
    },
    Thought {
        id: String,
        text: String,
        status: ThoughtStatus,
        began: Option<f64>,
        ended: Option<f64>,
    },
}

impl Step {
    pub fn is_thought(&self) -> bool {
        matches!(self, Step::Thought { .. })
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ShownItem {
    Steps(StepsItem),
    Item(ChatViewItem),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatViewAnswer {
    pub allow: bool,
    pub always: Option<bool>,
    pub answers: Option<Map<String, Value>>,
    pub mode: Option<String>,
}

impl ChatViewAnswer {
    pub fn to_json(&self) -> Value {
        let mut map = Map::new();
        map.insert("allow".into(), Value::Bool(self.allow));
        if self.allow {
            if let Some(always) = self.always {
                map.insert("always".into(), Value::Bool(always));
            }
            if let Some(answers) = &self.answers {
                map.insert("answers".into(), Value::Object(answers.clone()));
            }
            if let Some(mode) = &self.mode {
                map.insert("mode".into(), Value::String(mode.clone()));
            }
        }
        Value::Object(map)
    }
}

/// A command the agent takes as a message that starts with a slash.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatViewCommand {
    pub name: String,
    pub description: String,
}
