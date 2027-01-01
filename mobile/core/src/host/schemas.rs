//! Tolerant deserialization of what the host sends, matching the zod schemas
//! in `mobile/src/remote/host.ts`: what does not read right is left out.

use std::collections::HashMap;
use std::sync::OnceLock;

use regex::Regex;
use serde_json::{Map, Value};

use crate::chat::types::*;
use crate::pairing::address::{parse_relay_address, RemoteAddress};
use crate::protocol::clean_name::clean_name;
use crate::protocol::constants::MAX_LISTED;

const CODING_TOOLS: [&str; 7] = [
    "claude", "codex", "opencode", "antigravity", "pi", "deepseek", "grok",
];
const ALL_TOOLS: [&str; 8] = [
    "claude", "codex", "opencode", "antigravity", "pi", "deepseek", "grok", "shell",
];
const PLAN_MODES: [&str; 4] = ["default", "acceptEdits", "auto", "bypassPermissions"];
const REPORTED_EVENTS: [&str; 9] = [
    "SessionStart",
    "SessionEnd",
    "PermissionRequest",
    "Elicitation",
    "UserPromptSubmit",
    "Stop",
    "StopFailure",
    "ModelSelected",
    "PostModelSwitch",
];

fn obj(value: &Value) -> Option<&Map<String, Value>> {
    value.as_object()
}

fn is_absolute_path(value: &str) -> bool {
    if value.starts_with('/') || value.starts_with("\\\\") {
        return true;
    }
    static DRIVE: OnceLock<Regex> = OnceLock::new();
    DRIVE
        .get_or_init(|| Regex::new(r"^[A-Za-z]:[\\/]").expect("valid regex"))
        .is_match(value)
}

fn host_path(value: &Value) -> Option<String> {
    let text = value.as_str()?;
    let count = text.chars().count();
    ((1..=4_096).contains(&count) && is_absolute_path(text)).then(|| text.to_string())
}

fn bounded(value: &Value, min: usize, max: usize) -> Option<&str> {
    let text = value.as_str()?;
    let count = text.chars().count();
    ((min..=max).contains(&count)).then_some(text)
}

fn id(value: &Value) -> Option<String> {
    bounded(value, 1, 100).map(str::to_string)
}

fn text_max(value: &Value, max: usize) -> Option<String> {
    bounded(value, 0, max).map(str::to_string)
}

fn finite(value: &Value) -> Option<f64> {
    value.as_f64().filter(|number| number.is_finite())
}

fn nullable<T>(value: &Value, parse: impl Fn(&Value) -> Option<T>) -> Option<Option<T>> {
    if value.is_null() {
        Some(None)
    } else {
        parse(value).map(Some)
    }
}

fn nullable_string(value: &Value, max: usize) -> Option<Option<String>> {
    nullable(value, |v| text_max(v, max))
}

fn tool_id_of(value: &Value, coding_only: bool) -> Option<ToolId> {
    let text = value.as_str()?;
    let list: &[&str] = if coding_only { &CODING_TOOLS } else { &ALL_TOOLS };
    if !list.contains(&text) {
        return None;
    }
    ToolId::parse(text)
}

#[derive(Clone, Debug, PartialEq)]
pub struct WindowsPty {
    pub build_number: i64,
}

/// What a computer tells the phone of itself when welcoming it.
#[derive(Clone, Debug, PartialEq)]
pub struct Welcome {
    pub name: String,
    pub addresses: Option<Vec<String>>,
    /// Absent, or null for none, as a Hoot before it said so.
    pub relay: Option<Option<RemoteAddress>>,
    pub platform: String,
    pub windows_pty: Option<WindowsPty>,
}

/// The protocol version in a `welcome` message.
pub fn welcome_version(message: &Value) -> Option<f64> {
    let object = obj(message)?;
    if object.get("type")?.as_str()? != "welcome" {
        return None;
    }
    finite(object.get("protocol")?)
}

pub fn parse_welcome(message: &Value) -> Option<Welcome> {
    let object = obj(message)?;
    if object.get("type")?.as_str()? != "welcome" {
        return None;
    }
    finite(object.get("protocol")?)?;
    let name = clean_name(bounded(object.get("name")?, 0, 1_000)?);
    let addresses = match object.get("addresses") {
        None => None,
        Some(value) => {
            let list = value.as_array()?;
            if list.len() > 32 {
                return None;
            }
            let hosts: Option<Vec<String>> = list
                .iter()
                .map(|item| {
                    item.as_str()
                        .filter(|host| crate::pairing::address::is_bare_host(host))
                        .map(str::to_string)
                })
                .collect();
            Some(hosts?)
        }
    };
    let relay = match object.get("relay") {
        None => None,
        Some(value) => {
            if value.is_null() {
                Some(None)
            } else {
                let text = bounded(value, 0, 300)?;
                Some(parse_relay_address(text))
            }
        }
    };
    let platform = text_max(object.get("platform")?, 32)?;
    let windows_pty = match object.get("windowsPty")? {
        Value::Null => None,
        value => {
            let pty = obj(value)?;
            if pty.get("backend")?.as_str()? != "conpty" {
                return None;
            }
            let build = pty.get("buildNumber")?;
            let number = finite(build)?;
            if number < 0.0 || number.fract() != 0.0 {
                return None;
            }
            Some(WindowsPty {
                build_number: number as i64,
            })
        }
    };
    Some(Welcome {
        name,
        addresses,
        relay,
        platform,
        windows_pty,
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RefusalReason {
    Unpaired,
    Incompatible,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Refused {
    pub reason: RefusalReason,
    pub protocol: f64,
}

pub fn parse_refused(message: &Value) -> Option<Refused> {
    let object = obj(message)?;
    if object.get("type")?.as_str()? != "refused" {
        return None;
    }
    let reason = match object.get("reason")?.as_str()? {
        "unpaired" => RefusalReason::Unpaired,
        "incompatible" => RefusalReason::Incompatible,
        _ => return None,
    };
    let protocol = finite(object.get("protocol")?)?;
    Some(Refused { reason, protocol })
}

#[derive(Clone, Debug, PartialEq)]
pub struct RemoteProject {
    pub id: f64,
    pub root: String,
    pub name: String,
}

pub fn parse_projects(value: &Value) -> Option<Vec<RemoteProject>> {
    let list = value.as_array()?;
    if list.len() > 1_000 {
        return None;
    }
    let mut out = Vec::with_capacity(list.len());
    for item in list {
        let object = obj(item)?;
        out.push(RemoteProject {
            id: finite(object.get("id")?)?,
            root: text_max(object.get("root")?, 4_096)?,
            name: text_max(object.get("name")?, 1_000)?,
        });
    }
    Some(out)
}

pub fn parse_session(value: &Value) -> Option<HostSession> {
    let object = obj(value)?;
    match object.get("chatId") {
        None => {}
        Some(Value::Null) => {}
        Some(_) => return None,
    }
    let exit = match object.get("exit")? {
        Value::Null => None,
        value => {
            let exit = obj(value)?;
            let code = match exit.get("code")? {
                Value::Null => None,
                value => {
                    let number = finite(value)?;
                    (number.fract() == 0.0).then_some(number as i64)
                }
            };
            let signal = nullable_string(exit.get("signal")?, 100)?;
            let abnormal = exit.get("abnormal")?.as_bool()?;
            Some(SessionExit {
                code,
                signal,
                abnormal,
            })
        }
    };
    let status = match object.get("status")?.as_str()? {
        "running" => SessionStatus::Running,
        "exited" => SessionStatus::Exited,
        _ => return None,
    };
    let issue_id = match object.get("issueId")? {
        Value::Null => None,
        value => {
            let number = finite(value)?;
            (number.fract() == 0.0 && number > 0.0).then_some(number as i64)
        }
    };
    let chat_view = match object.get("chatView") {
        None => None,
        Some(Value::Bool(true)) => Some(true),
        Some(_) => return None,
    };
    let sent_first_message = match object.get("sentFirstMessage") {
        None => None,
        Some(value) => Some(value.as_bool()?),
    };
    Some(HostSession {
        id: id(object.get("id")?)?,
        project_root: host_path(object.get("projectRoot")?)?,
        worktree_path: nullable(object.get("worktreePath")?, host_path)?,
        saved_session_id: nullable(object.get("savedSessionId")?, id)?,
        tool_id: tool_id_of(object.get("toolId")?, false)?,
        provider_id: nullable_string(object.get("providerId")?, 1_000)?,
        issue_id,
        status,
        exit,
        program: nullable_string(object.get("program")?, 1_000)?,
        sent_first_message,
        chat_view,
    })
}

pub fn parse_saved_session(value: &Value) -> Option<SavedSession> {
    let object = obj(value)?;
    let effort = match object.get("effort") {
        None => None,
        Some(value) => nullable_string(value, 100)?,
    };
    Some(SavedSession {
        id: id(object.get("id")?)?,
        tool_id: tool_id_of(object.get("toolId")?, true)?,
        folder: host_path(object.get("folder")?)?,
        conversation_id: nullable_string(object.get("conversationId")?, 1_000)?,
        title: text_max(object.get("title")?, 100_000)?,
        custom_name: nullable_string(object.get("customName")?, 100_000)?,
        has_messages: object.get("hasMessages")?.as_bool()?,
        created_at: finite(object.get("createdAt")?)?,
        last_opened_at: finite(object.get("lastOpenedAt")?)?,
        provider_id: nullable_string(object.get("providerId")?, 1_000)?,
        model: nullable_string(object.get("model")?, 1_000)?,
        effort,
        agent_id: nullable_string(object.get("agentId")?, 1_000)?,
        project_root: host_path(object.get("projectRoot")?)?,
        worktree_path: nullable(object.get("worktreePath")?, host_path)?,
    })
}

pub fn parse_worktree(value: &Value) -> Option<Worktree> {
    let object = obj(value)?;
    let issue_id = match object.get("issueId") {
        None => None,
        Some(Value::Null) => None,
        Some(value) => {
            let number = finite(value)?;
            (number.fract() == 0.0 && number > 0.0).then_some(number as i64)
        }
    };
    Some(Worktree {
        path: host_path(object.get("path")?)?,
        branch: nullable_string(object.get("branch")?, 1_000)?,
        display_name: text_max(object.get("displayName")?, 1_000)?,
        name: nullable_string(object.get("name")?, 1_000)?,
        issue_id,
        created_at: finite(object.get("createdAt")?)?,
        missing: object.get("missing")?.as_bool()?,
    })
}

pub fn parse_project_folder(value: &Value) -> Option<ProjectFolder> {
    let object = obj(value)?;
    Some(ProjectFolder {
        missing: object.get("missing")?.as_bool()?,
        branch: nullable_string(object.get("branch")?, 1_000)?,
        display_name: text_max(object.get("displayName")?, 1_000)?,
    })
}

pub fn parse_agent(value: &Value) -> Option<Agent> {
    let object = obj(value)?;
    let model = match object.get("model") {
        None => None,
        Some(value) => nullable_string(value, 1_000)?,
    };
    let effort = match object.get("effort") {
        None => None,
        Some(value) => nullable_string(value, 200)?,
    };
    Some(Agent {
        id: id(object.get("id")?)?,
        harness: tool_id_of(object.get("harness")?, true)?,
        name: text_max(object.get("name")?, 1_000)?,
        model,
        effort,
        is_default: object.get("isDefault")?.as_bool()?,
    })
}

#[derive(Clone, Debug, PartialEq)]
pub struct HookEventReport {
    pub event: String,
    pub started_at: f64,
    pub subagent: bool,
    pub turn: Option<String>,
}

pub fn parse_hook_event(value: &Value) -> Option<HookEventReport> {
    let object = obj(value)?;
    let event = object.get("event")?.as_str()?;
    if !REPORTED_EVENTS.contains(&event) {
        return None;
    }
    let started_at = finite(object.get("startedAt")?)?;
    let subagent = object.get("subagent")?.as_bool()?;
    let turn = nullable(object.get("turn")?, |v| bounded(v, 1, 1_000).map(str::to_string))?;
    for key in [
        "conversationId",
        "source",
        "reason",
        "provider",
        "model",
    ] {
        if let Some(value) = object.get(key) {
            nullable(value, |v| bounded(v, 1, 1_000).map(str::to_string))?;
        }
    }
    if let Some(value) = object.get("backgroundTasks") {
        if !value.is_null() {
            let list = value.as_array()?;
            if list.len() > 100 {
                return None;
            }
            for item in list {
                bounded(item, 1, 100)?;
            }
        }
    }
    Some(HookEventReport {
        event: event.to_string(),
        started_at,
        subagent,
        turn,
    })
}

/// Reads a list of unknown items, each parsed on its own; `None` when it is not
/// a list within the limit.
pub fn readable<T>(value: &Value, parse: impl Fn(&Value) -> Option<T>) -> Option<Vec<T>> {
    let list = value.as_array()?;
    if list.len() > MAX_LISTED {
        return None;
    }
    Some(list.iter().filter_map(parse).collect())
}

/// The entries of a map whose keys are host paths, each value kept raw.
pub fn by_root(value: &Value) -> Option<Vec<(String, &Value)>> {
    let object = obj(value)?;
    if object.len() > 1_000 {
        return None;
    }
    Some(
        object
            .iter()
            .filter(|(root, _)| host_path(&Value::String((*root).clone())).is_some())
            .map(|(root, value)| (root.clone(), value))
            .collect(),
    )
}

#[derive(Clone, Debug, PartialEq)]
pub struct ListedState<'a> {
    pub sessions: Vec<HostSession>,
    pub saved_sessions: Vec<SavedSession>,
    pub worktrees: HashMap<String, Vec<Worktree>>,
    pub project_folders: HashMap<String, ProjectFolder>,
    pub agents: Option<Vec<Agent>>,
    pub _raw: std::marker::PhantomData<&'a ()>,
}

/// Reads what the host lists of itself once it welcomed the phone.
pub fn parse_host_state(value: &Value) -> Option<ListedState<'static>> {
    let object = obj(value)?;
    let sessions = readable(object.get("sessions")?, parse_session)?;
    let saved_sessions = readable(object.get("savedSessions")?, parse_saved_session)?;
    let worktrees_raw = by_root(object.get("worktrees")?)?;
    let mut worktrees = HashMap::new();
    for (root, list) in worktrees_raw {
        let items = readable(list, parse_worktree).unwrap_or_default();
        worktrees.insert(root, items);
    }
    let folders_raw = by_root(object.get("projectFolders")?)?;
    let mut project_folders = HashMap::new();
    for (root, folder) in folders_raw {
        if let Some(folder) = parse_project_folder(folder) {
            project_folders.insert(root, folder);
        }
    }
    let agents = match object.get("agents")? {
        Value::Null => None,
        value => {
            let list = value.as_array()?;
            if list.len() > 1_000 {
                return None;
            }
            Some(
                list.iter()
                    .filter_map(parse_agent)
                    .collect::<Vec<Agent>>(),
            )
        }
    };
    Some(ListedState {
        sessions,
        saved_sessions,
        worktrees,
        project_folders,
        agents,
        _raw: std::marker::PhantomData,
    })
}

fn parse_chat_notice(value: &Value) -> Option<Notice> {
    let object = obj(value)?;
    let level = match object.get("level")?.as_str()? {
        "warning" => NoticeLevel::Warning,
        "error" => NoticeLevel::Error,
        _ => return None,
    };
    let text = object.get("text")?.as_str()?.to_string();
    let detail = match object.get("detail") {
        Some(Value::String(text)) => text.clone(),
        _ => String::new(),
    };
    Some(Notice { level, text, detail })
}

fn parse_tool_use(value: &Value) -> Option<ToolUse> {
    let object = obj(value)?;
    Some(ToolUse {
        id: object.get("id")?.as_str()?.to_string(),
        name: object.get("name")?.as_str()?.to_string(),
        input: object.get("input").cloned().unwrap_or(Value::Null),
        began: match object.get("began") {
            None => None,
            Some(value) => Some(finite(value)?),
        },
        ended: match object.get("ended") {
            None => None,
            Some(value) => Some(finite(value)?),
        },
    })
}

fn parse_tool_result(value: &Value) -> Option<ToolResult> {
    let object = obj(value)?;
    let pictures = match object.get("pictures") {
        None => None,
        Some(value) => {
            let number = finite(value)?;
            if number.fract() != 0.0 {
                return None;
            }
            Some(number as i64)
        }
    };
    Some(ToolResult {
        id: object.get("id")?.as_str()?.to_string(),
        text: object.get("text")?.as_str()?.to_string(),
        is_error: object.get("isError")?.as_bool()?,
        result: object.get("result").cloned(),
        pictures,
        began: match object.get("began") {
            None => None,
            Some(value) => Some(finite(value)?),
        },
        ended: match object.get("ended") {
            None => None,
            Some(value) => Some(finite(value)?),
        },
        mode: match object.get("mode") {
            None => None,
            Some(value) => Some(value.as_str()?.to_string()),
        },
    })
}

fn parse_question_option(value: &Value) -> Option<QuestionOption> {
    let object = obj(value)?;
    Some(QuestionOption {
        label: object.get("label")?.as_str()?.to_string(),
        description: object.get("description")?.as_str()?.to_string(),
        preview: nullable(object.get("preview")?, |v| v.as_str().map(str::to_string))?,
    })
}

fn parse_asked_question(value: &Value) -> Option<AskedQuestion> {
    let object = obj(value)?;
    let options = object
        .get("options")?
        .as_array()?
        .iter()
        .map(parse_question_option)
        .collect::<Option<Vec<_>>>()?;
    Some(AskedQuestion {
        question: object.get("question")?.as_str()?.to_string(),
        header: object.get("header")?.as_str()?.to_string(),
        options,
        several: object.get("several")?.as_bool()?,
        current: match object.get("current") {
            None => None,
            Some(value) => Some(value.as_str()?.to_string()),
        },
    })
}

fn parse_answered_questions(value: &Value) -> Option<AnsweredQuestions> {
    let object = obj(value)?;
    let questions = object
        .get("questions")?
        .as_array()?
        .iter()
        .map(parse_asked_question)
        .collect::<Option<Vec<_>>>()?;
    let answers = match object.get("answers")? {
        Value::Null => None,
        value => Some(
            value
                .as_array()?
                .iter()
                .map(|item| item.as_str().map(str::to_string))
                .collect::<Option<Vec<_>>>()?,
        ),
    };
    Some(AnsweredQuestions { questions, answers })
}

fn parse_chat_row(value: &Value) -> Option<ChatViewRow> {
    let object = obj(value)?;
    let role = match object.get("role")?.as_str()? {
        "user" => RowRole::User,
        "assistant" => RowRole::Assistant,
        "thought" => RowRole::Thought,
        "notice" => RowRole::Notice,
        "output" => RowRole::Output,
        "stopped" => RowRole::Stopped,
        "compacted" => RowRole::Compacted,
        "ended" => RowRole::Ended,
        _ => return None,
    };
    let optional_time = |key: &str| -> Option<Option<f64>> {
        match object.get(key) {
            None => Some(None),
            Some(value) => finite(value).map(Some),
        }
    };
    let level = match object.get("level") {
        None => None,
        Some(value) => Some(match value.as_str()? {
            "warning" => NoticeLevel::Warning,
            "error" => NoticeLevel::Error,
            _ => return None,
        }),
    };
    let rewinds = match object.get("rewinds") {
        None => None,
        Some(value) => Some(value.as_bool()?),
    };
    let detail = match object.get("detail") {
        None => None,
        Some(value) => Some(value.as_str()?.to_string()),
    };
    let asked = match object.get("asked") {
        None => None,
        Some(value) => Some(parse_answered_questions(value)?),
    };
    let uses = match object.get("uses") {
        None => None,
        Some(value) => Some(
            value
                .as_array()?
                .iter()
                .map(parse_tool_use)
                .collect::<Option<Vec<_>>>()?,
        ),
    };
    let results = match object.get("results") {
        None => None,
        Some(value) => Some(
            value
                .as_array()?
                .iter()
                .map(parse_tool_result)
                .collect::<Option<Vec<_>>>()?,
        ),
    };
    Some(ChatViewRow {
        id: object.get("id")?.as_str()?.to_string(),
        role,
        text: object.get("text")?.as_str()?.to_string(),
        at: optional_time("at")?,
        rewinds,
        began: optional_time("began")?,
        ended: optional_time("ended")?,
        level,
        detail,
        took: optional_time("took")?,
        asked,
        uses,
        results,
    })
}

fn parse_ask(value: &Value) -> Option<ChatViewAsk> {
    let object = obj(value)?;
    let id_raw = finite(object.get("id")?)?;
    if id_raw.fract() != 0.0 {
        return None;
    }
    let input = object.get("input")?.as_object()?.clone();
    let agent = nullable(object.get("agent")?, |v| v.as_str().map(str::to_string))?;
    let suggestions = object.get("suggestions")?.as_array()?.clone();
    let skips = match object.get("skips") {
        None => None,
        Some(value) => Some(value.as_bool()?),
    };
    let edited = match object.get("edited") {
        None => None,
        Some(value) => Some(value.as_str()?.to_string()),
    };
    Some(ChatViewAsk {
        id: id_raw as i64,
        tool: object.get("tool")?.as_str()?.to_string(),
        input,
        agent,
        suggestions,
        skips,
        edited,
    })
}

fn parse_chat_settings(value: &Value) -> Option<ChatViewSettings> {
    let object = obj(value)?;
    let model = match object.get("model")? {
        Value::Null => None,
        value => {
            let model = obj(value)?;
            Some(ModelRef {
                provider: nullable(model.get("provider")?, |v| v.as_str().map(str::to_string))?,
                id: model.get("id")?.as_str()?.to_string(),
            })
        }
    };
    let effort = nullable(object.get("effort")?, |v| v.as_str().map(str::to_string))?;
    let mode = nullable(object.get("mode")?, |v| v.as_str().map(str::to_string))?;
    let modes = object
        .get("modes")?
        .as_array()?
        .iter()
        .map(|item| item.as_str().map(str::to_string))
        .collect::<Option<Vec<_>>>()?;
    Some(ChatViewSettings {
        model,
        effort,
        mode,
        modes,
    })
}

fn parse_context_fill(value: &Value) -> Option<ContextFill> {
    let object = obj(value)?;
    Some(ContextFill {
        percent: finite(object.get("percent")?)?,
        tokens: finite(object.get("tokens")?)?,
        window: match object.get("window")? {
            Value::Null => None,
            value => Some(finite(value)?),
        },
    })
}

fn parse_chat_status(value: Option<&Value>) -> ChatViewStatus {
    match value.and_then(Value::as_str) {
        Some("busy") => ChatViewStatus::Busy,
        Some("waiting") => ChatViewStatus::Waiting,
        Some("idle") => ChatViewStatus::Idle,
        _ => ChatViewStatus::Busy,
    }
}

pub fn parse_chat_view_state(value: &Value) -> Option<ChatViewState> {
    let object = obj(value)?;
    let since = match object.get("since") {
        Some(Value::Number(number)) => number.as_f64().filter(|n| n.is_finite()),
        _ => None,
    };
    let asks = object
        .get("asks")?
        .as_array()?
        .iter()
        .map(parse_ask)
        .collect::<Option<Vec<_>>>()?;
    let settings = match object.get("settings") {
        None => None,
        Some(Value::Null) => None,
        Some(value) => Some(parse_chat_settings(value)?),
    };
    let context = match object.get("context") {
        None => None,
        Some(Value::Null) => Some(None),
        Some(value) => Some(Some(parse_context_fill(value)?)),
    };
    let compacting = match object.get("compacting") {
        None => None,
        Some(value) => Some(value.as_bool()?),
    };
    Some(ChatViewState {
        tool: tool_id_of(object.get("tool")?, true)?,
        status: parse_chat_status(object.get("status")),
        since,
        waiting_for: nullable(object.get("waitingFor")?, |v| v.as_str().map(str::to_string))?,
        turn: nullable(object.get("turn")?, |v| v.as_str().map(str::to_string))?,
        compacting,
        asks,
        settings,
        context,
    })
}

pub fn parse_chat_view_states(value: &Value) -> Option<HashMap<String, ChatViewState>> {
    let object = obj(value)?;
    if object.len() > MAX_LISTED {
        return None;
    }
    let mut out = HashMap::new();
    for (session_id, state) in object {
        if let Some(parsed) = parse_chat_view_state(state) {
            out.insert(session_id.clone(), parsed);
        }
    }
    Some(out)
}

fn optional_finite(object: &Map<String, Value>, key: &str) -> Option<Option<f64>> {
    match object.get(key) {
        None => Some(None),
        Some(value) => finite(value).map(Some),
    }
}

pub fn parse_chat_view_event(value: &Value) -> Option<ChatViewEvent> {
    let object = obj(value)?;
    let kind = object.get("type")?.as_str()?;
    match kind {
        "available" => Some(ChatViewEvent::Available {
            tool: match object.get("tool")? {
                Value::Null => None,
                value => Some(tool_id_of(value, true)?),
            },
        }),
        "state" => {
            let since = match object.get("since") {
                Some(Value::Number(number)) => number.as_f64().filter(|n| n.is_finite()),
                _ => None,
            };
            let compacting = match object.get("compacting") {
                None => None,
                Some(value) => Some(value.as_bool()?),
            };
            Some(ChatViewEvent::State {
                status: parse_chat_status(object.get("status")),
                since,
                waiting_for: nullable(object.get("waitingFor")?, |v| {
                    v.as_str().map(str::to_string)
                })?,
                turn: nullable(object.get("turn")?, |v| v.as_str().map(str::to_string))?,
                compacting,
            })
        }
        "rows" => Some(ChatViewEvent::Rows {
            rows: object
                .get("rows")?
                .as_array()?
                .iter()
                .map(parse_chat_row)
                .collect::<Option<Vec<_>>>()?,
            reset: object.get("reset")?.as_bool()?,
            earlier: object.get("earlier")?.as_bool()?,
        }),
        "thought" => {
            let from = finite(object.get("from")?)?;
            if from < 0.0 || from.fract() != 0.0 {
                return None;
            }
            Some(ChatViewEvent::Thought {
                id: nullable(object.get("id")?, |v| v.as_str().map(str::to_string))?,
                from: from as usize,
                text: object.get("text")?.as_str()?.to_string(),
                began: optional_finite(object, "began")?,
                ended: optional_finite(object, "ended")?,
                before: optional_finite(object, "before")?,
            })
        }
        "answer" => {
            let from = finite(object.get("from")?)?;
            if from < 0.0 || from.fract() != 0.0 {
                return None;
            }
            let id = match object.get("id")? {
                Value::Null => None,
                value => {
                    let number = finite(value)?;
                    if number.fract() != 0.0 {
                        return None;
                    }
                    Some(number as i64)
                }
            };
            Some(ChatViewEvent::Answer {
                id,
                from: from as usize,
                text: object.get("text")?.as_str()?.to_string(),
            })
        }
        "calls" => Some(ChatViewEvent::Calls {
            uses: object
                .get("uses")?
                .as_array()?
                .iter()
                .map(parse_tool_use)
                .collect::<Option<Vec<_>>>()?,
        }),
        "queued" => {
            let texts = object
                .get("texts")?
                .as_array()?
                .iter()
                .map(|item| item.as_str().map(str::to_string))
                .collect::<Option<Vec<_>>>()?;
            let retractable = match object.get("retractable") {
                None => None,
                Some(value) => {
                    let number = finite(value)?;
                    if number < 0.0 || number.fract() != 0.0 {
                        return None;
                    }
                    Some(number as usize)
                }
            };
            Some(ChatViewEvent::Queued { texts, retractable })
        }
        "asks" => Some(ChatViewEvent::Asks {
            asks: object
                .get("asks")?
                .as_array()?
                .iter()
                .map(parse_ask)
                .collect::<Option<Vec<_>>>()?,
        }),
        "notices" => Some(ChatViewEvent::Notices {
            began: object
                .get("began")?
                .as_array()?
                .iter()
                .map(parse_chat_notice)
                .collect::<Option<Vec<_>>>()?,
            now: object
                .get("now")?
                .as_array()?
                .iter()
                .map(parse_chat_notice)
                .collect::<Option<Vec<_>>>()?,
        }),
        "warned" => Some(ChatViewEvent::Warned {
            row: parse_chat_row(object.get("row")?)?,
        }),
        "written" => Some(ChatViewEvent::Written {
            tokens: finite(object.get("tokens")?)?,
        }),
        "offered" => Some(ChatViewEvent::Offered {
            modes: object
                .get("modes")?
                .as_array()?
                .iter()
                .map(|item| {
                    let mode = item.as_str()?;
                    PLAN_MODES.contains(&mode).then(|| mode.to_string())
                })
                .collect::<Option<Vec<_>>>()?,
        }),
        "settings" => Some(ChatViewEvent::Settings {
            settings: parse_chat_settings(object.get("settings")?)?,
        }),
        "context" => Some(ChatViewEvent::Context {
            context: match object.get("context")? {
                Value::Null => None,
                value => Some(parse_context_fill(value)?),
            },
        }),
        _ => None,
    }
}

pub fn parse_chat_view_events(value: &Value) -> Option<Vec<ChatViewEvent>> {
    let list = value.as_array()?;
    if list.len() > MAX_LISTED {
        return None;
    }
    Some(list.iter().filter_map(parse_chat_view_event).collect())
}

pub fn parse_chat_commands(value: &Value) -> Option<Vec<crate::chat::types::ChatViewCommand>> {
    let list = value.as_array()?;
    let mut out = Vec::with_capacity(list.len());
    for item in list {
        let object = obj(item)?;
        let name = object.get("name")?.as_str()?.to_string();
        let description = match object.get("description") {
            Some(Value::String(text)) => text.clone(),
            _ => String::new(),
        };
        out.push(crate::chat::types::ChatViewCommand { name, description });
    }
    Some(out)
}

pub fn parse_chat_send_result(value: &Value) -> Option<ChatViewSendResult> {
    match value.as_str()? {
        "sent" => Some(ChatViewSendResult::Sent),
        "refused" => Some(ChatViewSendResult::Refused),
        "unsent" => Some(ChatViewSendResult::Unsent),
        _ => None,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChatViewSendResult {
    Sent,
    Refused,
    Unsent,
}

pub fn parse_retraction(value: &Value) -> Option<ChatViewRetraction> {
    let object = obj(value)?;
    Some(ChatViewRetraction {
        is_back: object.get("isBack")?.as_bool()?,
        rest: object.get("rest")?.as_str()?.to_string(),
    })
}

#[derive(Clone, Debug, PartialEq)]
pub struct ChatViewRetraction {
    pub is_back: bool,
    pub rest: String,
}

#[derive(Clone, Debug, PartialEq)]
pub enum StartResult {
    Ok { session: HostSession },
    Failed { message: String },
}

pub fn parse_start_result(value: &Value) -> Option<StartResult> {
    let object = obj(value)?;
    match object.get("ok")?.as_bool()? {
        true => Some(StartResult::Ok {
            session: parse_session(object.get("session")?)?,
        }),
        false => Some(StartResult::Failed {
            message: text_max(object.get("message")?, 100_000)?,
        }),
    }
}

#[allow(clippy::large_enum_variant)]
#[derive(Clone, Debug, PartialEq)]
pub enum CreateSavedResult {
    Ok { session: SavedSession },
    Failed { message: String },
}

pub fn parse_create_saved_result(value: &Value) -> Option<CreateSavedResult> {
    let object = obj(value)?;
    match object.get("ok")?.as_bool()? {
        true => Some(CreateSavedResult::Ok {
            session: parse_saved_session(object.get("session")?)?,
        }),
        false => Some(CreateSavedResult::Failed {
            message: text_max(object.get("message")?, 100_000)?,
        }),
    }
}
