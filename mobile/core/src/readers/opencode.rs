//! OpenCode's conversation as a chat view shows it: the rows Hoot makes of the
//! messages its server keeps, and what those rows and what OpenCode asks are
//! to the reader. Port of `hoot/src/shared/opencode-conversation.ts`.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use serde_json::{json, Value};

use crate::chat::pictures::{is_chat_picture, with_pictures};
use crate::chat::questions::picked_in;
use crate::chat::types::*;
use crate::pairing::address::decode_uri_component;
use crate::readers::parts::*;

/// The names some tools had in earlier versions, which a conversation can still have.
fn tool_of(name: &Value) -> String {
    let text = text_of(name);
    match text.as_str() {
        "bash" => "shell".to_string(),
        "task" => "subagent".to_string(),
        "apply_patch" => "patch".to_string(),
        _ => text,
    }
}

/// The name of an agent as OpenCode shows it: `Build` for `build`.
pub fn opencode_agent_name(agent: &Value) -> String {
    let text = text_of(agent);
    let mut out = String::with_capacity(text.len());
    let mut previous_word = false;
    for ch in text.chars() {
        let is_word = ch.is_ascii_alphanumeric() || ch == '_';
        if is_word && !previous_word {
            out.push(ch.to_ascii_uppercase());
        } else {
            out.push(ch);
        }
        previous_word = is_word;
    }
    out
}

/// The path of a file by its `file:` address; empty for any other.
fn file_path(uri: &str) -> String {
    static WINDOWS_PATH: OnceLock<Regex> = OnceLock::new();
    if !uri.starts_with("file:") {
        return String::new();
    }
    let Ok(parsed) = url::Url::parse(uri) else {
        return String::new();
    };
    let Some(path) = decode_uri_component(parsed.path()) else {
        return String::new();
    };
    let windows = WINDOWS_PATH
        .get_or_init(|| Regex::new(r"(?i)^/[a-z]:").expect("valid regex"))
        .is_match(&path);
    if windows {
        path[1..].replace('/', "\\")
    } else {
        path
    }
}

/// What a message of the user's says, with the pictures it has.
pub fn opencode_message_text(message: &Fields) -> String {
    let mut pictures: Vec<String> = Vec::new();
    let mut names: Vec<String> = Vec::new();
    for file in list_of(message.get("files").unwrap_or(&Value::Null)) {
        let source = fields_of(file.get("source").unwrap_or(&Value::Null));
        let path = file_path(&text_of(source.get("uri").unwrap_or(&Value::Null)));
        if is_chat_picture(&path) {
            pictures.push(path);
        } else {
            names.push(text_of(file.get("name").unwrap_or(&Value::Null)));
        }
    }
    for skill in list_of(message.get("skills").unwrap_or(&Value::Null)) {
        names.push(text_of(skill.get("name").unwrap_or(&Value::Null)));
    }
    let text = text_of(message.get("text").unwrap_or(&Value::Null));
    let trimmed = text.trim();
    let words = if !trimmed.is_empty() {
        trimmed.to_string()
    } else {
        names
            .into_iter()
            .filter(|name| !name.is_empty())
            .collect::<Vec<_>>()
            .join(" ")
    };
    with_pictures(&words, &pictures)
}

fn js_string_of(value: &Value) -> String {
    match value {
        Value::Null => "null".to_string(),
        Value::Bool(flag) => flag.to_string(),
        Value::Number(number) => {
            if let Some(integer) = number.as_i64() {
                integer.to_string()
            } else {
                number.to_string()
            }
        }
        Value::String(text) => text.clone(),
        Value::Array(items) => items
            .iter()
            .map(|item| match item {
                Value::Null => String::new(),
                other => js_string_of(other),
            })
            .collect::<Vec<_>>()
            .join(","),
        Value::Object(_) => "[object Object]".to_string(),
    }
}

/// The row of a text OpenCode wrote, by its message and which of its kind it is there.
pub fn opencode_text_row(message: &str, kind: &str, ordinal: &Value) -> String {
    format!("{message}/{kind}:{}", js_string_of(ordinal))
}

/// The row of a call of a tool's, by its message and its id there.
pub fn opencode_call_row(message: &Value, call: &Value) -> String {
    format!("{}/{}", text_of(message), text_of(call))
}

fn max_change_len() -> usize {
    MAX_CHANGE
}

/// What a tool did to each file, or is to, as OpenCode tells it.
fn changes_of(files: &Value) -> Vec<FileChange> {
    list_of(files)
        .into_iter()
        .map(|file| {
            let status = file.get("status").map(text_of).unwrap_or_default();
            let kind = match status.as_str() {
                "added" => "add",
                "deleted" => "delete",
                _ => "update",
            };
            let patch = text_of(file.get("patch").unwrap_or(&Value::Null));
            let lines: Vec<&str> = patch.split('\n').collect();
            let first = lines.iter().position(|line| line.starts_with("@@"));
            let places: &[&str] = match first {
                Some(index) => &lines[index..],
                None => &[],
            };
            let sign = if kind == "add" { "+" } else { "-" };
            let diff = if kind == "update" {
                places.join("\n")
            } else {
                places
                    .iter()
                    .filter(|line| line.starts_with(sign))
                    .map(|line| &line[1..])
                    .collect::<Vec<_>>()
                    .join("\n")
            };
            let diff = if diff.chars().count() > max_change_len() {
                String::new()
            } else {
                diff
            };
            FileChange {
                path: text_of(file.get("file").unwrap_or(&Value::Null)),
                moved_to: String::new(),
                kind: kind.to_string(),
                added: number_or_zero(file.get("additions")),
                removed: number_or_zero(file.get("deletions")),
                diff,
            }
        })
        .collect()
}

/// JS `Number(value) || 0`, as an integer count.
fn number_or_zero(value: Option<&Value>) -> i64 {
    let number = match value {
        None | Some(Value::Null) => 0.0,
        Some(Value::Bool(flag)) => {
            if *flag {
                1.0
            } else {
                0.0
            }
        }
        Some(Value::Number(number)) => number.as_f64().unwrap_or(0.0),
        Some(Value::String(text)) => text.trim().parse::<f64>().unwrap_or(0.0),
        Some(_) => 0.0,
    };
    if number.is_finite() {
        number as i64
    } else {
        0
    }
}

fn file_change_json(change: &FileChange) -> Value {
    json!({
        "path": change.path,
        "movedTo": change.moved_to,
        "type": change.kind,
        "added": change.added,
        "removed": change.removed,
        "diff": change.diff,
    })
}

/// What a tool was given, without texts longer than a chat view takes.
fn given_to(part: &Fields) -> Fields {
    let state = fields_of(part.get("state").unwrap_or(&Value::Null));
    let input = fields_of(state.get("input").unwrap_or(&Value::Null));
    let mut out = Fields::new();
    for (name, value) in input {
        let value = match value {
            Value::String(ref text) if text.chars().count() > MAX_CHANGE => {
                Value::String(String::new())
            }
            other => other,
        };
        out.insert(name, value);
    }
    out
}

/// The pictures among what a tool gave back.
pub fn opencode_pictures(content: &Value) -> Vec<Fields> {
    list_of(content)
        .into_iter()
        .filter(|item| {
            item.get("type").map(text_of).as_deref() == Some("file")
                && item
                    .get("mime")
                    .map(text_of)
                    .is_some_and(|mime| mime.starts_with("image/"))
        })
        .collect()
}

const NOTHING_FOUND: &str = "No search results found.";

fn search_heading_regex() -> &'static Regex {
    static HEADING: OnceLock<Regex> = OnceLock::new();
    HEADING.get_or_init(|| Regex::new(r"^## \[.*\]\(\S+\)$").expect("valid regex"))
}

fn search_part_regex() -> &'static Regex {
    static PART: OnceLock<Regex> = OnceLock::new();
    PART.get_or_init(|| {
        Regex::new(r"^## \[(.*)\]\((\S+)\)(?:\nPublished: .*)?([\s\S]*)$").expect("valid regex")
    })
}

/// Splits a search's answer where a page's heading starts a part.
fn split_search_parts(text: &str) -> Vec<String> {
    let heading = search_heading_regex();
    let mut parts = Vec::new();
    let mut start = 0usize;
    let mut search_from = 0usize;
    while let Some(rel) = text[search_from..].find("\n\n") {
        let index = search_from + rel;
        let rest = &text[index + 2..];
        let line = rest.split('\n').next().unwrap_or("");
        if heading.is_match(line) {
            parts.push(text[start..index].to_string());
            start = index + 2;
            search_from = index + 2;
        } else {
            search_from = index + 1;
        }
    }
    parts.push(text[start..].to_string());
    parts
}

/// The pages a search found, as OpenCode lists them; `None` for any other text.
fn pages_in(text: &str) -> Option<Vec<FoundPage>> {
    let part_regex = search_part_regex();
    let mut pages = Vec::new();
    for part in split_search_parts(text) {
        let Some(captures) = part_regex.captures(&part) else {
            continue;
        };
        let title = Value::String(
            captures
                .get(1)
                .map(|m| m.as_str().to_string())
                .unwrap_or_default(),
        );
        let address = Value::String(
            captures
                .get(2)
                .map(|m| m.as_str().to_string())
                .unwrap_or_default(),
        );
        let says = Value::String(
            captures
                .get(3)
                .map(|m| m.as_str().to_string())
                .unwrap_or_default(),
        );
        pages.push(found_page(&title, &address, &says));
    }
    if !pages.is_empty() || text.starts_with(NOTHING_FOUND) {
        Some(pages)
    } else {
        None
    }
}

/// Whether the user stopped the agent while it wrote what a tool is to do.
fn is_unwritten(part: &Fields) -> bool {
    let state = fields_of(part.get("state").unwrap_or(&Value::Null));
    let input = fields_of(state.get("input").unwrap_or(&Value::Null));
    let error = fields_of(state.get("error").unwrap_or(&Value::Null));
    let time = fields_of(part.get("time").unwrap_or(&Value::Null));
    input.is_empty()
        && error.get("type").and_then(Value::as_str) == Some("aborted")
        && !time.contains_key("ran")
}

fn fields_at(fields: &Fields, key: &str) -> Fields {
    fields_of(fields.get(key).unwrap_or(&Value::Null))
}

fn state_text(value: Option<&Value>) -> Option<&str> {
    value.and_then(Value::as_str)
}

/// What a chat view is told of a call of a tool's.
fn call_of(part: &Fields) -> Fields {
    if is_unwritten(part) {
        let mut out = Fields::new();
        out.insert("status".to_string(), Value::String("unwritten".to_string()));
        return out;
    }
    let state = fields_at(part, "state");
    let metadata = fields_at(&state, "metadata");
    let content = state.get("content").cloned().unwrap_or(Value::Null);
    let error = fields_of(state.get("error").unwrap_or(&Value::Null));
    let status = state.get("status").cloned();
    let output_parts_text = [
        printed(&content),
        text_of(error.get("message").unwrap_or(&Value::Null)),
    ]
    .into_iter()
    .filter(|text| !text.is_empty())
    .collect::<Vec<_>>()
    .join("\n");
    let pages = if part.get("name").map(text_of).as_deref() == Some("websearch")
        && status.as_ref().and_then(Value::as_str) == Some("completed")
    {
        pages_in(&output_parts_text)
    } else {
        None
    };
    let mut out = Fields::new();
    if let Some(pages) = pages {
        out.insert("status".to_string(), status.unwrap_or(Value::Null));
        out.insert("given".to_string(), Value::Object(given_to(part)));
        out.insert(
            "pages".to_string(),
            serde_json::to_value(pages).unwrap_or(Value::Array(Vec::new())),
        );
        return out;
    }
    out.insert("status".to_string(), status.unwrap_or(Value::Null));
    out.insert("given".to_string(), Value::Object(given_to(part)));
    out.insert(
        "output".to_string(),
        Value::String(shortened(colored(&output_parts_text).trim_end())),
    );
    let pictures = opencode_pictures(&content).len();
    if pictures > 0 {
        out.insert("pictures".to_string(), json!(pictures));
    }
    if let Some(exit) = metadata.get("exit") {
        out.insert("exit".to_string(), exit.clone());
    }
    if metadata.contains_key("signal") || metadata.get("timeout") == Some(&Value::Bool(true)) {
        out.insert("stopped".to_string(), Value::Bool(true));
    }
    if let Some(files) = metadata.get("files") {
        let changes: Vec<Value> = changes_of(files).iter().map(file_change_json).collect();
        out.insert("changes".to_string(), Value::Array(changes));
    }
    if let Some(answers) = metadata.get("answers") {
        out.insert("answers".to_string(), answers.clone());
    }
    if let Some(session_id) = metadata.get("sessionID") {
        out.insert("child".to_string(), session_id.clone());
        out.insert(
            "goesOn".to_string(),
            Value::Bool(state_text(metadata.get("status")) == Some("running")),
        );
    }
    out
}

/// When something began, and when it was done, as far as OpenCode tells.
fn times_of_values(time: Option<&Value>) -> (Option<f64>, Option<f64>) {
    let fields = fields_of(time.unwrap_or(&Value::Null));
    let number = |key: &str| -> Option<f64> {
        match fields.get(key) {
            Some(Value::Number(number)) => number.as_f64(),
            _ => None,
        }
    };
    (number("created"), number("completed"))
}

fn empty_row(id: &str, role: RowRole, text: &str) -> ChatViewRow {
    ChatViewRow {
        id: id.to_string(),
        role,
        text: text.to_string(),
        at: None,
        rewinds: None,
        began: None,
        ended: None,
        level: None,
        detail: None,
        took: None,
        asked: None,
        uses: None,
        results: None,
    }
}

/// The rows of what the agent did in a step.
fn step_rows(id: &str, message: &Fields) -> Vec<ChatViewRow> {
    let mut written_text = 0i64;
    let mut written_reasoning = 0i64;
    let mut rows: Vec<ChatViewRow> = Vec::new();
    for part in list_of(message.get("content").unwrap_or(&Value::Null)) {
        match part.get("type").map(text_of).as_deref() {
            Some("text") => {
                let row_id = opencode_text_row(id, "text", &json!(written_text));
                written_text += 1;
                rows.push(empty_row(
                    &row_id,
                    RowRole::Assistant,
                    &text_of(part.get("text").unwrap_or(&Value::Null)),
                ));
            }
            Some("reasoning") => {
                let row_id = opencode_text_row(id, "reasoning", &json!(written_reasoning));
                written_reasoning += 1;
                let (began, ended) = times_of_values(part.get("time"));
                let mut row = empty_row(
                    &row_id,
                    RowRole::Thought,
                    &text_of(part.get("text").unwrap_or(&Value::Null)),
                );
                row.began = began;
                row.ended = ended;
                rows.push(row);
            }
            Some("tool") => {
                let name = tool_of(part.get("name").unwrap_or(&Value::Null));
                let use_id = opencode_call_row(
                    &Value::String(id.to_string()),
                    part.get("id").unwrap_or(&Value::Null),
                );
                let (began, ended) = if name == "question" {
                    (None, None)
                } else {
                    times_of_values(part.get("time"))
                };
                let use_ = ToolUse {
                    id: use_id.clone(),
                    name,
                    input: Value::Object(call_of(&part)),
                    began,
                    ended,
                };
                let mut row = empty_row(&use_id, RowRole::Assistant, "");
                row.uses = Some(vec![use_]);
                rows.push(row);
            }
            _ => {}
        }
    }
    // What it tries again after, or gave up on; not that the user stopped it.
    let retry = fields_at(message, "retry");
    let again = fields_of(retry.get("error").unwrap_or(&Value::Null));
    let error = fields_at(message, "error");
    let failure = if text_of(again.get("message").unwrap_or(&Value::Null)).is_empty() {
        &error
    } else {
        &again
    };
    let failure_message = text_of(failure.get("message").unwrap_or(&Value::Null));
    if !failure_message.is_empty() && failure.get("type").and_then(Value::as_str) != Some("aborted")
    {
        let mut row = empty_row(&format!("{id}/error"), RowRole::Notice, &failure_message);
        row.level = Some(NoticeLevel::Error);
        rows.push(row);
    }
    rows
}

fn collapse_spaces(text: &str) -> String {
    static SPACES: OnceLock<Regex> = OnceLock::new();
    let spaces = SPACES.get_or_init(|| Regex::new(r"\s+").expect("valid regex"));
    spaces.replace_all(text, " ").trim().to_string()
}

/// What OpenCode's terminal says of a message that is neither the user's nor the agent's.
fn notice_of(message: &Fields) -> String {
    match message.get("type").map(text_of).as_deref() {
        Some("agent-switched") => {
            let agent = message.get("agent").unwrap_or(&Value::Null);
            let previous = message.get("previous").unwrap_or(&Value::Null);
            if text_of(previous).is_empty() || previous == agent {
                return String::new();
            }
            format!(
                "Switched agent from {} to {}",
                opencode_agent_name(previous),
                opencode_agent_name(agent)
            )
        }
        Some("model-switched") => {
            let model = fields_at(message, "model");
            let previous = fields_at(message, "previous");
            if previous.get("id").is_none() {
                return String::new();
            }
            let variant_raw = text_of(model.get("variant").unwrap_or(&Value::Null));
            let variant = if variant_raw.is_empty() {
                "default".to_string()
            } else {
                variant_raw
            };
            let previous_same_model = previous.get("id") == model.get("id")
                && previous.get("providerID") == model.get("providerID");
            if previous_same_model {
                let previous_variant_raw = text_of(previous.get("variant").unwrap_or(&Value::Null));
                let previous_variant = if previous_variant_raw.is_empty() {
                    "default"
                } else {
                    previous_variant_raw.as_str()
                };
                return if variant == previous_variant {
                    String::new()
                } else {
                    format!("Switched variant to {variant}")
                };
            }
            let named = if variant == "default" {
                String::new()
            } else {
                format!(" ({variant})")
            };
            format!(
                "Switched model to {}{named}",
                text_of(model.get("id").unwrap_or(&Value::Null))
            )
        }
        Some("location-switched") => {
            let location = fields_at(message, "location");
            format!(
                "Moved to {}",
                text_of(location.get("directory").unwrap_or(&Value::Null))
            )
        }
        Some("skill") => format!(
            "Skill {}",
            text_of(message.get("name").unwrap_or(&Value::Null))
        ),
        Some("synthetic") => {
            let about =
                collapse_spaces(&text_of(message.get("description").unwrap_or(&Value::Null)));
            let metadata = fields_at(message, "metadata");
            let source = metadata.get("source").and_then(Value::as_str);
            let who: Option<String> = match source {
                Some("subagent") => {
                    let agent = opencode_agent_name(metadata.get("agent").unwrap_or(&Value::Null));
                    Some(if agent.is_empty() {
                        "Subagent".to_string()
                    } else {
                        agent
                    })
                }
                Some("shell") => Some("Shell".to_string()),
                Some("codemode") => Some("Script".to_string()),
                _ => None,
            };
            let Some(who) = who else {
                return about;
            };
            if about.is_empty() {
                return about;
            }
            let went = match metadata.get("state").and_then(Value::as_str) {
                Some("error") => "failed",
                Some("cancelled") => "cancelled",
                _ => "finished",
            };
            format!("{who} {went} · {about}")
        }
        _ => String::new(),
    }
}

fn text_row(id: &str, role: RowRole, text: &str) -> Vec<ChatViewRow> {
    if text.is_empty() {
        Vec::new()
    } else {
        vec![empty_row(id, role, text)]
    }
}

/// The rows of a message by itself; none for one that shows nothing.
fn own_rows(message: &Fields) -> Vec<ChatViewRow> {
    let id = text_of(message.get("id").unwrap_or(&Value::Null));
    match message.get("type").map(text_of).as_deref() {
        // OpenCode can go back to before any of them.
        Some("user") => {
            let time = fields_at(message, "time");
            let at = match time.get("created") {
                Some(Value::Number(number)) => number.as_f64(),
                _ => None,
            };
            text_row(&id, RowRole::User, &opencode_message_text(message))
                .into_iter()
                .map(|mut row| {
                    row.at = at;
                    row.rewinds = Some(true);
                    row
                })
                .collect()
        }
        Some("assistant") => step_rows(&id, message),
        // A command the user ran themselves.
        Some("shell") => {
            let output_fields = fields_at(message, "output");
            let output = shortened(
                plain(&text_of(
                    output_fields.get("output").unwrap_or(&Value::Null),
                ))
                .trim_end(),
            );
            let mut rows = text_row(
                &id,
                RowRole::User,
                &format!(
                    "! {}",
                    text_of(message.get("command").unwrap_or(&Value::Null))
                ),
            );
            if !output.is_empty() {
                rows.push(empty_row(&format!("{id}/output"), RowRole::Output, &output));
            }
            rows
        }
        Some("compaction") => {
            let error = fields_at(message, "error");
            if message.get("status").and_then(Value::as_str) == Some("completed") {
                return vec![empty_row(
                    &id,
                    RowRole::Compacted,
                    &text_of(message.get("summary").unwrap_or(&Value::Null)),
                )];
            }
            let failed = if error.get("type").and_then(Value::as_str) == Some("aborted") {
                String::new()
            } else {
                text_of(error.get("message").unwrap_or(&Value::Null))
            };
            text_row(&id, RowRole::Notice, &failed)
                .into_iter()
                .map(|mut row| {
                    row.level = Some(NoticeLevel::Error);
                    row
                })
                .collect()
        }
        _ => text_row(&id, RowRole::Notice, &notice_of(message)),
    }
}

/// What a subagent answered, out of what the agent is told of it.
fn background_result(text: &str) -> String {
    static OPEN: OnceLock<Regex> = OnceLock::new();
    static CLOSE: OnceLock<Regex> = OnceLock::new();
    let open =
        OPEN.get_or_init(|| Regex::new(r"^<background-result [^\n]*>\n").expect("valid regex"));
    let close =
        CLOSE.get_or_init(|| Regex::new(r"\n</background-result>\s*$").expect("valid regex"));
    let without_open = open.replace(text, "");
    close.replace(&without_open, "").into_owned()
}

fn value_key(value: &Value) -> String {
    match value {
        Value::Null => "null".to_string(),
        Value::Bool(flag) => format!("b:{flag}"),
        Value::Number(number) => format!("n:{number}"),
        Value::String(text) => format!("s:{text}"),
        other => format!("o:{other}"),
    }
}

/// The rows of a conversation's messages, the first first. A text that
/// `is_being_written` says is still being written is not among them, nor is
/// what comes after it.
pub fn opencode_rows(
    messages: &[Fields],
    is_being_written: Option<&dyn Fn(&str) -> bool>,
) -> Vec<ChatViewRow> {
    let mut rows: Vec<ChatViewRow> = Vec::new();
    let mut subagents: HashMap<String, ToolUse> = HashMap::new();
    let mut failure = String::new();
    for message in messages {
        for row in own_rows(message) {
            if let Some(check) = is_being_written {
                if check(&row.id) {
                    return rows;
                }
            }
            if let Some(uses) = &row.uses {
                for use_ in uses {
                    if let Some(child) = fields_of(&use_.input).get("child") {
                        subagents.insert(value_key(child), use_.clone());
                    }
                }
            }
            let is_text = row.role == RowRole::Thought
                || (row.role == RowRole::Assistant && row.uses.is_none());
            if !is_text || !row.text.trim().is_empty() {
                rows.push(row);
            }
        }
        let id = text_of(message.get("id").unwrap_or(&Value::Null));
        let wrong = text_of(
            fields_at(message, "error")
                .get("message")
                .unwrap_or(&Value::Null),
        );
        let kind = message.get("type").map(text_of).unwrap_or_default();
        if kind == "assistant" || kind == "compaction" {
            failure = wrong.clone();
        }
        if kind == "idle" {
            if message.get("outcome").and_then(Value::as_str) == Some("interrupted") {
                rows.push(empty_row(&id, RowRole::Stopped, ""));
            } else if !wrong.is_empty() && wrong != failure {
                let mut row = empty_row(&id, RowRole::Notice, &wrong);
                row.level = Some(NoticeLevel::Error);
                rows.push(row);
            }
        }
        let metadata = fields_at(message, "metadata");
        let child_id = metadata.get("childID");
        let call = if kind == "synthetic" {
            child_id.and_then(|child| subagents.get(&value_key(child)).cloned())
        } else {
            None
        };
        if let Some(call) = call {
            let result = shortened(&background_result(&text_of(
                message.get("text").unwrap_or(&Value::Null),
            )));
            let mut input = fields_of(&call.input);
            if let Some(state) = metadata.get("state") {
                input.insert("state".to_string(), state.clone());
            }
            input.insert("result".to_string(), Value::String(result));
            let mut use_ = call;
            use_.input = Value::Object(input);
            let mut row = empty_row(&format!("{id}/result"), RowRole::Assistant, "");
            row.uses = Some(vec![use_]);
            rows.push(row);
        }
    }
    rows
}

/// The conversation of `rows`: what the user and OpenCode wrote, and the calls between.
pub fn opencode_items(rows: &[ChatViewRow], busy: bool) -> Vec<ChatViewItem> {
    items_of(rows, &OpenCodeReader { busy })
}

struct OpenCodeReader {
    busy: bool,
}

impl RowReader for OpenCodeReader {
    fn message(&self, id: &str, text: &str) -> Option<ChatViewItem> {
        Some(ChatViewItem::Message {
            id: id.to_string(),
            text: text.to_string(),
            at: None,
            rewinds: None,
        })
    }

    fn calls(&self, use_: &ToolUse, _result: Option<&ToolResult>) -> Vec<ToolCall> {
        let call = fields_of(&use_.input);
        if call.get("status").and_then(Value::as_str) == Some("unwritten") {
            return Vec::new();
        }
        calls_of(&use_.id, &use_.name, &call, self.busy)
    }

    fn questions(&self, use_: &ToolUse, _result: Option<&ToolResult>) -> Option<AnsweredQuestions> {
        if use_.name == "question" {
            questions_of(&fields_of(&use_.input))
        } else {
            None
        }
    }
}

/// How what came of questions reads that the user put away, or stopped OpenCode at.
fn put_away_regex() -> &'static Regex {
    static PUT_AWAY: OnceLock<Regex> = OnceLock::new();
    PUT_AWAY.get_or_init(|| {
        Regex::new(r"(?i)\bdismissed\b|\babort|\binterrupt|\bcancel").expect("valid regex")
    })
}

/// The questions a call asks; `None` before it says what it asks, and for one that went wrong.
fn questions_of(call: &Fields) -> Option<AnsweredQuestions> {
    let given = fields_at(call, "given");
    let questions: Vec<AskedQuestion> = list_of(given.get("questions").unwrap_or(&Value::Null))
        .into_iter()
        .map(|question| AskedQuestion {
            question: text_of(question.get("question").unwrap_or(&Value::Null)),
            header: text_of(question.get("header").unwrap_or(&Value::Null)),
            options: list_of(question.get("options").unwrap_or(&Value::Null))
                .into_iter()
                .map(|option| QuestionOption {
                    label: text_of(option.get("label").unwrap_or(&Value::Null)),
                    description: text_of(option.get("description").unwrap_or(&Value::Null)),
                    preview: None,
                })
                .collect(),
            several: question.get("multiple") == Some(&Value::Bool(true)),
            current: None,
        })
        .collect();
    if questions.is_empty() {
        return None;
    }
    if call.get("status").and_then(Value::as_str) == Some("error") {
        let output = text_of(call.get("output").unwrap_or(&Value::Null));
        return put_away_regex()
            .is_match(&output)
            .then(|| unanswered(&questions));
    }
    let Some(Value::Array(answers)) = call.get("answers") else {
        return Some(AnsweredQuestions {
            questions,
            answers: None,
        });
    };
    let given: Vec<String> = questions
        .iter()
        .enumerate()
        .map(|(index, _question)| match answers.get(index) {
            Some(Value::Array(items)) => items.iter().map(text_of).collect::<Vec<_>>().join(", "),
            _ => String::new(),
        })
        .collect();
    Some(AnsweredQuestions {
        questions,
        answers: Some(given),
    })
}

fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(flag)) => *flag,
        Some(Value::Number(number)) => number
            .as_f64()
            .is_some_and(|number| number != 0.0 && !number.is_nan()),
        Some(Value::String(text)) => !text.is_empty(),
        Some(Value::Array(_)) | Some(Value::Object(_)) => true,
    }
}

/// How a call is doing.
fn status_of(tool: &str, call: &Fields, busy: bool) -> ToolStatus {
    let status = call.get("status").and_then(Value::as_str);
    let state = call.get("state");
    if status == Some("error") || state.and_then(Value::as_str) == Some("error") {
        return ToolStatus::Failed;
    }
    let exit = call.get("exit").and_then(Value::as_f64);
    if tool == "shell" && (truthy(call.get("stopped")) || exit.is_some_and(|code| code != 0.0)) {
        return ToolStatus::Failed;
    }
    let runs = if status == Some("completed") {
        call.get("goesOn") == Some(&Value::Bool(true)) && state.is_none()
    } else {
        true
    };
    if runs && busy {
        ToolStatus::Running
    } else {
        ToolStatus::Done
    }
}

/// Code to see of a call, if any, in the language of the file `name`.
fn code(text: &Value, name: &str) -> Vec<ToolPart> {
    let text = text_of(text);
    if text.is_empty() {
        Vec::new()
    } else {
        vec![ToolPart::Code {
            text,
            name: name.to_string(),
        }]
    }
}

/// Markdown to see of a call, if any.
fn prose(text: &Value) -> Vec<ToolPart> {
    let text = text_of(text);
    if text.is_empty() {
        Vec::new()
    } else {
        vec![ToolPart::Prose { text }]
    }
}

fn read_notes_regex() -> &'static Regex {
    static READ_NOTES: OnceLock<Regex> = OnceLock::new();
    READ_NOTES.get_or_init(|| {
        Regex::new(
            r"^Read (?:file|directory) .*, (?:0 |lines? |entries )\S.*(?:\n|$)|\n\[Output truncated\. Continue reading with offset: \d+\]$",
        )
        .expect("valid regex")
    })
}

fn exit_note_regex() -> &'static Regex {
    static EXIT_NOTE: OnceLock<Regex> = OnceLock::new();
    EXIT_NOTE.get_or_init(|| {
        Regex::new(r"\n*(?:Exit code:|Exited with code) (\d+)(?: \(SIG\w+\))?\s*$")
            .expect("valid regex")
    })
}

fn no_output_regex() -> &'static Regex {
    static NO_OUTPUT: OnceLock<Regex> = OnceLock::new();
    NO_OUTPUT
        .get_or_init(|| Regex::new(r"^\(no output(?:, exit code 0)?\)\s*$").expect("valid regex"))
}

fn patch_file_regex() -> &'static Regex {
    static PATCH_FILE: OnceLock<Regex> = OnceLock::new();
    PATCH_FILE.get_or_init(|| {
        Regex::new(r"(?m)^\*\*\* (?:Add|Update|Delete) File: (.+)$").expect("valid regex")
    })
}

/// What a call shows as, if as anything.
fn calls_of(id: &str, tool: &str, call: &Fields, busy: bool) -> Vec<ToolCall> {
    let given = fields_at(call, "given");
    let told = text_of(call.get("output").unwrap_or(&Value::Null));
    // A command may well say as much of itself, which is its own output.
    let completed = call.get("status").and_then(Value::as_str) == Some("completed");
    let exit_is_zero = call.get("exit").and_then(Value::as_f64) == Some(0.0);
    let is_noted = completed && !exit_is_zero;
    let (ended_output, ended_exit) = if is_noted {
        exit_in(&told, exit_note_regex())
    } else {
        (told.clone(), None)
    };
    let exit = match call.get("exit").and_then(Value::as_f64) {
        Some(number) => Some(number as i64),
        None => ended_exit,
    };
    let mut with_exit = call.clone();
    with_exit.insert(
        "exit".to_string(),
        exit.map(Value::from).unwrap_or(Value::Null),
    );
    let status = status_of(tool, &with_exit, busy);
    let output = output_parts(
        call.get("output").unwrap_or(&Value::Null),
        status == ToolStatus::Failed,
    );
    let streaming = call.get("status").and_then(Value::as_str) == Some("streaming");
    let pictures = pictured(call.get("pictures").unwrap_or(&Value::Null));
    let build = |name: &str,
                 subject: &str,
                 parts: Vec<ToolPart>,
                 file: Option<String>,
                 lines: Option<LineCount>|
     -> ToolCall {
        ToolCall {
            id: id.to_string(),
            name: name.to_string(),
            subject: first_line(subject),
            file,
            lines,
            status,
            writing: status == ToolStatus::Running && streaming,
            parts,
            changes: None,
            pictures,
            began: None,
            ended: None,
        }
    };
    match tool {
        "shell" => {
            let failed = status == ToolStatus::Failed;
            let cleaned = no_output_regex().replace(&ended_output, "");
            let parts = command_parts(
                &given,
                ShellLanguage::Sh,
                &Value::String(cleaned.into_owned()),
                failed,
                exit,
            );
            vec![build(
                "Shell",
                &field_text(&given, "command"),
                parts,
                None,
                None,
            )]
        }
        "execute" => {
            let mut parts = code(given.get("code").unwrap_or(&Value::Null), "script.ts");
            parts.extend(output);
            vec![build(
                "Script",
                &text_of(given.get("code").unwrap_or(&Value::Null)),
                parts,
                None,
                None,
            )]
        }
        "read" => {
            let path = field_text(&given, "path");
            let file = (!path.is_empty()).then(|| path.clone());
            // Of a picture it says no more than that it is one.
            let parts = if call.get("pictures").is_none() {
                let text = read_notes_regex().replace_all(&told, "").into_owned();
                output_parts(&Value::String(text), status == ToolStatus::Failed)
            } else {
                Vec::new()
            };
            vec![build("Read", &path, parts, file, None)]
        }
        "glob" => vec![build(
            "Glob",
            &field_text(&given, "pattern"),
            output,
            None,
            None,
        )],
        "grep" => vec![build(
            "Grep",
            &field_text(&given, "pattern"),
            output,
            None,
            None,
        )],
        "webfetch" => vec![build(
            "WebFetch",
            &field_text(&given, "url"),
            output,
            None,
            None,
        )],
        "websearch" => {
            let parts = match call.get("pages") {
                Some(Value::Array(items)) if !items.is_empty() => {
                    let pages: Vec<FoundPage> = items
                        .iter()
                        .filter_map(|item| serde_json::from_value(item.clone()).ok())
                        .collect();
                    search_parts(&pages, "")
                }
                Some(Value::Array(_)) => search_parts(&[], ""),
                _ => output.clone(),
            };
            vec![build(
                "Web search",
                &field_text(&given, "query"),
                parts,
                None,
                None,
            )]
        }
        "skill" => vec![build(
            "Skill",
            &field_text(&given, "id"),
            output,
            None,
            None,
        )],
        "edit" | "write" | "patch" => {
            let failed = if status == ToolStatus::Failed {
                output.clone()
            } else {
                Vec::new()
            };
            let changes: Vec<ToolCall> = changes_in(call.get("changes").unwrap_or(&Value::Null))
                .iter()
                .map(|change| change_call(id, change, status))
                .collect();
            if !changes.is_empty() {
                return call_of_changes(id, changes, failed);
            }
            if tool == "patch" {
                let patch_text = field_text(&given, "patchText");
                let first = patch_file_regex()
                    .captures(&patch_text)
                    .and_then(|captures| captures.get(1))
                    .map(|m| m.as_str().to_string());
                let mut parts = code(&Value::String(patch_text), "changes.patch");
                parts.extend(failed);
                let subject = first.clone().unwrap_or_default();
                return vec![build("Edit", &subject, parts, first, None)];
            }
            let path = field_text(&given, "path");
            let file = (!path.is_empty()).then(|| path.clone());
            if tool == "write" {
                let mut parts = code(given.get("content").unwrap_or(&Value::Null), &path);
                parts.extend(failed);
                // An older one tells no more of a file that was there before.
                if told.starts_with("Wrote file ") {
                    return vec![build("Edit", &path, parts, file, None)];
                }
                let lines = if completed {
                    new_lines(&text_of(given.get("content").unwrap_or(&Value::Null)))
                } else {
                    None
                };
                return vec![build("Write", &path, parts, file, lines)];
            }
            let before = field_text(&given, "oldString");
            let after = field_text(&given, "newString");
            let mut parts = if before == after {
                Vec::new()
            } else {
                vec![ToolPart::Edit {
                    name: path.clone(),
                    before,
                    after,
                }]
            };
            parts.extend(failed);
            vec![build("Edit", &path, parts, file, None)]
        }
        "todowrite" => {
            let todos: Vec<Todo> = list_of(given.get("todos").unwrap_or(&Value::Null))
                .into_iter()
                .map(|todo| {
                    todo_of(
                        todo.get("content").unwrap_or(&Value::Null),
                        todo.get("status").unwrap_or(&Value::Null),
                    )
                })
                .collect();
            if status == ToolStatus::Failed {
                return vec![build("TodoWrite", "", output, None, None)];
            }
            let (subject, parts) = todo_list(todos);
            vec![build("TodoWrite", &subject, parts, None, None)]
        }
        "question" => {
            let questions = list_of(given.get("questions").unwrap_or(&Value::Null));
            let Some(first) = questions.first() else {
                return Vec::new();
            };
            let question = field_text(first, "question");
            vec![build("AskUserQuestion", &question, output, None, None)]
        }
        "subagent" => {
            // What the call itself gives back of one that goes on is meant for the agent.
            let goes_on = call.get("goesOn") == Some(&Value::Bool(true));
            let result = if goes_on {
                call.get("result").cloned().unwrap_or(Value::Null)
            } else {
                call.get("output").cloned().unwrap_or(Value::Null)
            };
            let result_empty = match &result {
                Value::Null => true,
                Value::String(text) => text.is_empty(),
                _ => false,
            };
            let prompt = given.get("prompt").cloned().unwrap_or(Value::Null);
            let mut parts = prose(&prompt);
            if status == ToolStatus::Failed && result_empty {
                parts.extend(output.clone());
            } else {
                parts.extend(prose(&result));
            }
            let description = field_text(&given, "description");
            let subject = if description.is_empty() {
                text_of(&prompt)
            } else {
                description
            };
            vec![build("Agent", &subject, parts, None, None)]
        }
        _ => {
            let mut parts = if given.is_empty() {
                Vec::new()
            } else {
                vec![input_part(&given)]
            };
            parts.extend(output);
            vec![build(tool, &subject_of(&given), parts, None, None)]
        }
    }
}

/// What of OpenCode's questions the answers need besides what the window shows.
#[derive(Clone, Debug, PartialEq)]
struct FormOption {
    label: String,
    description: String,
    value: String,
}

#[derive(Clone, Debug, PartialEq)]
struct FormQuestion {
    key: String,
    header: String,
    question: String,
    options: Vec<FormOption>,
    several: bool,
}

/// What OpenCode asks, before it has a number.
#[derive(Clone, Debug, PartialEq)]
pub struct CameAsk {
    pub tool: String,
    pub input: Fields,
    pub suggestions: Vec<Value>,
}

fn form_question_json(question: &FormQuestion) -> Value {
    json!({
        "key": question.key,
        "header": question.header,
        "question": question.question,
        "options": question
            .options
            .iter()
            .map(|option| json!({
                "label": option.label,
                "description": option.description,
                "value": option.value,
            }))
            .collect::<Vec<_>>(),
        "several": question.several,
    })
}

fn questions_in(input: &Fields) -> Vec<FormQuestion> {
    let Some(Value::Array(items)) = input.get("questions") else {
        return Vec::new();
    };
    items
        .iter()
        .map(|item| {
            let fields = fields_of(item);
            FormQuestion {
                key: text_of(fields.get("key").unwrap_or(&Value::Null)),
                header: text_of(fields.get("header").unwrap_or(&Value::Null)),
                question: text_of(fields.get("question").unwrap_or(&Value::Null)),
                options: list_of(fields.get("options").unwrap_or(&Value::Null))
                    .into_iter()
                    .map(|option| FormOption {
                        label: text_of(option.get("label").unwrap_or(&Value::Null)),
                        description: text_of(option.get("description").unwrap_or(&Value::Null)),
                        value: text_of(option.get("value").unwrap_or(&Value::Null)),
                    })
                    .collect(),
                several: fields.get("several") == Some(&Value::Bool(true)),
            }
        })
        .collect()
}

/// What a request for a permission asks, for a chat view to answer.
pub fn opencode_permission(request: &Fields, part: Option<&Fields>) -> CameAsk {
    let metadata = fields_at(request, "metadata");
    let mut about = Fields::new();
    for (name, value) in &metadata {
        if name != "files" && name != "diff" {
            about.insert(name.clone(), value.clone());
        }
    }
    let call = match part {
        None => Value::Null,
        Some(part) => json!({
            "tool": tool_of(part.get("name").unwrap_or(&Value::Null)),
            "given": Value::Object(given_to(part)),
        }),
    };
    let changes: Vec<Value> = changes_of(metadata.get("files").unwrap_or(&Value::Null))
        .iter()
        .map(file_change_json)
        .collect();
    let resources: Vec<Value> = match request.get("resources") {
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| Value::String(text_of(item)))
            .collect(),
        _ => Vec::new(),
    };
    let suggestions = match request.get("save") {
        Some(Value::Array(items)) => items.clone(),
        _ => Vec::new(),
    };
    let mut input = Fields::new();
    input.insert("call".to_string(), call);
    input.insert("changes".to_string(), Value::Array(changes));
    input.insert("resources".to_string(), Value::Array(resources));
    input.insert("about".to_string(), Value::Object(about));
    input.insert(
        "message".to_string(),
        Value::String(text_of(request.get("message").unwrap_or(&Value::Null))),
    );
    CameAsk {
        tool: tool_of(request.get("action").unwrap_or(&Value::Null)),
        input,
        suggestions,
    }
}

/// The questions a form asks, for a chat view to answer; `None` for any other form.
pub fn opencode_questions(metadata: &Value, fields: &Value) -> Option<CameAsk> {
    if fields_of(metadata).get("kind").and_then(Value::as_str) != Some("question") {
        return None;
    }
    let questions: Vec<FormQuestion> = list_of(fields)
        .into_iter()
        .map(|field| {
            let title = text_of(field.get("title").unwrap_or(&Value::Null));
            let description = text_of(field.get("description").unwrap_or(&Value::Null));
            FormQuestion {
                key: text_of(field.get("key").unwrap_or(&Value::Null)),
                header: title.clone(),
                question: if description.is_empty() {
                    title
                } else {
                    description
                },
                options: list_of(field.get("options").unwrap_or(&Value::Null))
                    .into_iter()
                    .map(|option| {
                        let label = text_of(option.get("label").unwrap_or(&Value::Null));
                        let value = text_of(option.get("value").unwrap_or(&Value::Null));
                        FormOption {
                            description: text_of(option.get("description").unwrap_or(&Value::Null)),
                            value: if value.is_empty() {
                                label.clone()
                            } else {
                                value
                            },
                            label,
                        }
                    })
                    .collect(),
                several: field.get("type").and_then(Value::as_str) == Some("multiselect"),
            }
        })
        .collect();
    if questions.is_empty() {
        return None;
    }
    let mut input = Fields::new();
    input.insert(
        "questions".to_string(),
        Value::Array(questions.iter().map(form_question_json).collect()),
    );
    Some(CameAsk {
        tool: "questions".to_string(),
        input,
        suggestions: Vec::new(),
    })
}

/// What a call is to do beyond what its line and its parts say, as `unsaidParts` in
/// `conversation-parts.ts` has it (commands and code parts say their text too).
fn unsaid_parts_for(call: &ToolCall, input: &Fields) -> Vec<ToolPart> {
    let mut said: HashSet<Value> = HashSet::new();
    said.insert(Value::String(call.subject.clone()));
    if let Some(file) = &call.file {
        said.insert(Value::String(file.clone()));
    }
    for part in &call.parts {
        match part {
            ToolPart::Input { .. } => return Vec::new(),
            ToolPart::Edit { before, after, .. } => {
                said.insert(Value::String(before.clone()));
                said.insert(Value::String(after.clone()));
            }
            ToolPart::Command { purpose, text, .. } => {
                if let Some(purpose) = purpose {
                    said.insert(Value::String(purpose.clone()));
                }
                said.insert(Value::String(text.clone()));
            }
            ToolPart::Code { text, .. }
            | ToolPart::Output { text, .. }
            | ToolPart::Prose { text } => {
                said.insert(Value::String(text.clone()));
            }
            ToolPart::Patch { .. } | ToolPart::Todos { .. } | ToolPart::Pages { .. } => {}
        }
    }
    let mut others = Fields::new();
    for (name, value) in input {
        if name == "timeout" || value == &Value::Bool(false) || said.contains(value) {
            continue;
        }
        others.insert(name.clone(), value.clone());
    }
    if others.is_empty() {
        Vec::new()
    } else {
        vec![input_part(&others)]
    }
}

/// The tools that are told by what they are given.
fn told_by_input() -> &'static HashSet<&'static str> {
    static TOLD: OnceLock<HashSet<&'static str>> = OnceLock::new();
    TOLD.get_or_init(|| {
        [
            "shell",
            "read",
            "glob",
            "grep",
            "webfetch",
            "websearch",
            "skill",
            "subagent",
        ]
        .into_iter()
        .collect()
    })
}

/// The calls a permission is asked for, with all they are to do.
fn asked_calls(id: &str, tool: &str, input: &Fields) -> Vec<ToolCall> {
    let made = fields_at(input, "call");
    let given = fields_at(&made, "given");
    let resources: Vec<String> = match input.get("resources") {
        Some(Value::Array(items)) => items.iter().map(text_of).collect(),
        _ => Vec::new(),
    };
    let calls = |call_id: &str, name: &str, of: &Fields| -> Vec<ToolCall> {
        let mut call_fields = Fields::new();
        call_fields.insert("status".to_string(), Value::String("completed".to_string()));
        call_fields.insert("given".to_string(), Value::Object(of.clone()));
        calls_of(call_id, name, &call_fields, false)
            .into_iter()
            .map(|call| {
                let unsaid = unsaid_parts_for(&call, of);
                let subject = if call.subject.is_empty() {
                    resources.join(", ")
                } else {
                    call.subject.clone()
                };
                let mut parts = call.parts.clone();
                parts.extend(unsaid);
                ToolCall {
                    subject,
                    lines: None,
                    parts,
                    ..call
                }
            })
            .collect()
    };
    if tool == "edit" {
        let changes = changes_in(input.get("changes").unwrap_or(&Value::Null));
        if changes.is_empty() {
            let made_tool = text_of(made.get("tool").unwrap_or(&Value::Null));
            let name = if made_tool.is_empty() {
                tool.to_string()
            } else {
                made_tool
            };
            return calls(id, &name, &given);
        }
        return changes
            .iter()
            .enumerate()
            .map(|(index, change)| change_call(&format!("{id}/{index}"), change, ToolStatus::Done))
            .collect();
    }
    // A folder outside the project, and the call that needs it.
    if tool == "external_directory" {
        let folder = ToolCall {
            id: id.to_string(),
            name: "External directory".to_string(),
            subject: resources.join(", "),
            file: None,
            lines: None,
            status: ToolStatus::Done,
            writing: false,
            parts: Vec::new(),
            changes: None,
            pictures: None,
            began: None,
            ended: None,
        };
        return if input.get("call") == Some(&Value::Null) {
            vec![folder]
        } else {
            let mut all = vec![folder];
            all.extend(calls(
                &format!("{id}/call"),
                &text_of(made.get("tool").unwrap_or(&Value::Null)),
                &given,
            ));
            all
        };
    }
    // One that a script makes is told by what it needs.
    let own = if text_of(made.get("tool").unwrap_or(&Value::Null)) == tool {
        given
    } else {
        Fields::new()
    };
    let known = told_by_input().contains(tool) && !own.is_empty();
    if known {
        return calls(id, tool, &own);
    }
    if tool == "shell" {
        let mut fields = Fields::new();
        fields.insert("command".to_string(), Value::String(resources.join("\n")));
        return calls(id, tool, &fields);
    }
    let mut fields = fields_at(input, "about");
    for (name, value) in own {
        fields.insert(name, value);
    }
    calls(id, tool, &fields)
}

/// What OpenCode asks, as the chat view shows it.
pub fn opencode_ask_card(ask: &ChatViewAsk) -> AskCard {
    if ask.tool == "questions" {
        let questions = questions_in(&ask.input)
            .into_iter()
            .map(|question| AskedQuestion {
                question: question.question,
                header: question.header,
                options: question
                    .options
                    .into_iter()
                    .map(|option| QuestionOption {
                        label: option.label,
                        description: option.description,
                        preview: None,
                    })
                    .collect(),
                several: question.several,
                current: None,
            })
            .collect();
        return AskCard::Questions {
            questions,
            passes: false,
        };
    }
    let asked = asked_calls(&ask.id.to_string(), &ask.tool, &ask.input);
    let message = text_of(ask.input.get("message").unwrap_or(&Value::Null));
    let said: Vec<ToolPart> = if message.is_empty() {
        Vec::new()
    } else {
        vec![ToolPart::Prose { text: message }]
    };
    let calls = match asked.split_first() {
        None => Vec::new(),
        Some((first, others)) => {
            let mut first = first.clone();
            let mut parts = said;
            parts.extend(first.parts);
            first.parts = parts;
            let mut all = vec![first];
            all.extend_from_slice(others);
            all
        }
    };
    // Everything of the kind goes by its name.
    let kind = if ask.tool == "edit" {
        "Edit".to_string()
    } else {
        asked
            .first()
            .map(|call| call.name.clone())
            .unwrap_or_else(|| ask.tool.clone())
    };
    let these: Vec<String> = ask
        .suggestions
        .iter()
        .map(text_of)
        .map(|each| if each == "*" { kind.clone() } else { each })
        .collect();
    let always = if these.is_empty() {
        None
    } else {
        Some(AlwaysAllowed::These {
            these,
            session: false,
        })
    };
    AskCard::Approval { calls, always }
}

/// The answers to the questions of a form, as OpenCode takes them.
pub fn opencode_answers(input: &Fields, answers: &Fields) -> Fields {
    let mut out = Fields::new();
    for question in questions_in(input) {
        let answer = text_of(answers.get(&question.question).unwrap_or(&Value::Null));
        let asked = AskedQuestion {
            question: question.question.clone(),
            header: question.header.clone(),
            options: question
                .options
                .iter()
                .map(|option| QuestionOption {
                    label: option.label.clone(),
                    description: option.description.clone(),
                    preview: None,
                })
                .collect(),
            several: question.several,
            current: None,
        };
        let picked = picked_in(&asked, &answer);
        let mut given: Vec<String> = picked
            .labels
            .iter()
            .map(|label| {
                let label = label.as_str();
                question
                    .options
                    .iter()
                    .find(|option| option.label == label)
                    .map(|option| option.value.clone())
                    .unwrap_or_default()
            })
            .collect();
        if !picked.own.is_empty() {
            given.push(picked.own);
        }
        if given.is_empty() {
            continue;
        }
        let value = if question.several {
            Value::Array(given.into_iter().map(Value::String).collect())
        } else {
            Value::String(given.into_iter().next().unwrap_or_default())
        };
        out.insert(question.key, value);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn message(id: &str, kind: &str, more: Value) -> Fields {
        let mut base = fields_of(&json!({ "id": id, "type": kind }));
        for (key, value) in fields_of(&more) {
            base.insert(key, value);
        }
        base
    }

    fn user(id: &str, text: &str, more: Value) -> Fields {
        let mut more = fields_of(&more);
        more.insert("text".to_string(), Value::String(text.to_string()));
        message(id, "user", Value::Object(more))
    }

    fn step(id: &str, content: Vec<Value>, more: Value) -> Fields {
        let mut base = fields_of(&json!({ "agent": "build", "content": content }));
        let mut more = fields_of(&more);
        more.insert("agent".to_string(), Value::String("build".to_string()));
        more.insert("content".to_string(), Value::Array(content));
        let _ = &mut base;
        message(id, "assistant", Value::Object(more))
    }

    fn text_part(text: &str) -> Value {
        json!({ "type": "text", "text": text })
    }

    fn tool(id: &str, name: &str, input: Value, more: Value) -> Value {
        let mut state = fields_of(&json!({
            "status": "completed",
            "input": input,
            "content": [],
            "metadata": {},
        }));
        for (key, value) in fields_of(&more) {
            state.insert(key, value);
        }
        json!({
            "type": "tool",
            "id": id,
            "name": name,
            "state": Value::Object(state),
        })
    }

    fn says(text: &str) -> Value {
        json!({ "content": [text_part(text)] })
    }

    fn idle(id: &str, outcome: &str) -> Fields {
        message(id, "idle", json!({ "outcome": outcome }))
    }

    fn shown(messages: &[Fields]) -> Vec<Value> {
        let rows = opencode_rows(messages, None);
        opencode_items(&rows, false)
            .into_iter()
            .map(|item| match item {
                ChatViewItem::Calls { calls, .. } => Value::String(
                    calls
                        .iter()
                        .map(|call| format!("{} {}", call.name, call.subject))
                        .collect::<Vec<_>>()
                        .join(" | "),
                ),
                ChatViewItem::Notice { level, text, .. } => Value::String(format!(
                    "{}: {}",
                    match level {
                        NoticeLevel::Warning => "warning",
                        NoticeLevel::Error => "error",
                    },
                    text
                )),
                ChatViewItem::Questions { answers, .. } => {
                    Value::String(format!("asked: {}", answers.unwrap_or_default().join(",")))
                }
                ChatViewItem::Stopped { .. } => Value::String("stopped".to_string()),
                ChatViewItem::Compacted { .. } => Value::String("compacted".to_string()),
                ChatViewItem::Ended { .. } => Value::String("ended".to_string()),
                other => match other {
                    ChatViewItem::Message { text, .. }
                    | ChatViewItem::Prose { text, .. }
                    | ChatViewItem::Thought { text, .. }
                    | ChatViewItem::Note { text, .. }
                    | ChatViewItem::Output { text, .. } => Value::String(text),
                    ChatViewItem::Plan { text, .. } => Value::String(text),
                    ChatViewItem::Background { text, .. } => Value::String(text),
                    _ => Value::String(String::new()),
                },
            })
            .collect()
    }

    fn calls_in(messages: &[Fields], busy: bool) -> Vec<ToolCall> {
        let rows = opencode_rows(messages, None);
        opencode_items(&rows, busy)
            .into_iter()
            .flat_map(|item| match item {
                ChatViewItem::Calls { calls, .. } => calls,
                _ => Vec::new(),
            })
            .collect()
    }

    fn calls_of_part(part: Value, busy: bool) -> Vec<ToolCall> {
        calls_in(&[step("msg_1", vec![part], json!({}))], busy)
    }

    fn file(uri: &str, name: &str) -> Value {
        json!({
            "mime": "image/png",
            "name": name,
            "source": { "type": "uri", "uri": uri },
        })
    }

    #[test]
    fn conversation_is_text_thought_and_calls_in_a_row() {
        let thought = json!({ "type": "reasoning", "text": "Hm." });
        let kept = json!({ "type": "reasoning", "text": "" });
        let messages = vec![
            user("m1", "Look at it.", json!({})),
            step(
                "m2",
                vec![
                    thought,
                    text_part("I look."),
                    tool("c1", "read", json!({ "path": "a.txt" }), json!({})),
                    tool("c2", "glob", json!({ "pattern": "*" }), json!({})),
                ],
                json!({}),
            ),
            step(
                "m3",
                vec![
                    kept,
                    tool("c3", "shell", json!({ "command": "npm test" }), json!({})),
                ],
                json!({}),
            ),
            step("m4", vec![text_part("  "), text_part("Done.")], json!({})),
            idle("m5", "succeeded"),
            user("m6", "Go on.", json!({})),
        ];
        assert_eq!(
            shown(&messages),
            vec![
                json!("Look at it."),
                json!("Hm."),
                json!("I look."),
                json!("Read a.txt | Glob * | Shell npm test"),
                json!("Done."),
                json!("Go on."),
            ]
        );
    }

    #[test]
    fn rows_carry_when_sent_and_can_rewind() {
        let own = message(
            "m3",
            "shell",
            json!({ "command": "ls", "time": { "created": 7 } }),
        );
        let rows = opencode_rows(
            &[
                user("m1", "Look.", json!({ "time": { "created": 5 } })),
                user("m2", "Go on.", json!({})),
                own,
            ],
            None,
        );
        let pairs: Vec<(Option<f64>, Option<bool>)> =
            rows.iter().map(|row| (row.at, row.rewinds)).collect();
        assert_eq!(
            pairs,
            vec![(Some(5.0), Some(true)), (None, Some(true)), (None, None)]
        );
    }

    #[test]
    fn calls_and_thoughts_carry_times() {
        let thought = json!({ "type": "reasoning", "text": "Hm.", "time": { "created": 5, "completed": 90 } });
        let messages = vec![step("m1", vec![thought], json!({}))];
        let rows = opencode_rows(&messages, None);
        let items = opencode_items(&rows, false);
        match &items[0] {
            ChatViewItem::Thought { began, ended, .. } => {
                assert_eq!((*began, *ended), (Some(5.0), Some(90.0)));
            }
            other => panic!("expected thought, got {other:?}"),
        }
        let times = [
            json!({ "created": 5 }),
            json!({ "created": 5, "ran": 10 }),
            json!({ "created": 5, "ran": 10, "completed": 90 }),
        ];
        let results: Vec<(Option<f64>, Option<f64>)> = times
            .into_iter()
            .map(|time| {
                let mut part = tool("c1", "shell", json!({ "command": "ls" }), json!({}));
                part.as_object_mut().unwrap().insert("time".into(), time);
                let calls = calls_of_part(part, false);
                (calls[0].began, calls[0].ended)
            })
            .collect();
        assert_eq!(
            results,
            vec![
                (Some(5.0), None),
                (Some(5.0), None),
                (Some(5.0), Some(90.0)),
            ]
        );
    }

    #[test]
    fn message_text_names_pictures_after_it() {
        let files = json!([
            file("file:///me/a%20shot.png", "a shot.png"),
            file("file:///me/notes.txt", "notes.txt"),
        ]);
        assert_eq!(
            opencode_message_text(
                &json!({ "text": "Look.", "files": files })
                    .as_object()
                    .unwrap()
                    .clone()
            ),
            "Look. @\"/me/a shot.png\""
        );
        assert_eq!(
            opencode_message_text(
                &json!({ "text": "", "files": [file("file:///C:/me/shot.png", "shot.png")] })
                    .as_object()
                    .unwrap()
                    .clone()
            ),
            "@C:\\me\\shot.png"
        );
        let pasted =
            json!({ "mime": "image/png", "name": "clipboard", "source": { "type": "inline" } });
        assert_eq!(
            opencode_message_text(
                &json!({ "text": "", "files": [pasted], "skills": [{ "name": "tidy" }] })
                    .as_object()
                    .unwrap()
                    .clone()
            ),
            "clipboard tidy"
        );
        assert_eq!(shown(&[user("m1", " ", json!({}))]), Vec::<Value>::new());
    }

    #[test]
    fn waits_with_what_comes_after_a_text_until_it_is_written() {
        let writing = step(
            "msg_w",
            vec![
                text_part("Once."),
                text_part("upon"),
                tool("c1", "read", json!({ "path": "a.txt" }), json!({})),
            ],
            json!({}),
        );
        let messages = vec![
            user("m1", "Tell.", json!({})),
            writing.clone(),
            user("m3", "More.", json!({})),
        ];
        let target = opencode_text_row("msg_w", "text", &json!(1));
        let check = |row: &str| row == target;
        let rows = opencode_rows(&messages, Some(&check));
        let texts: Vec<String> = rows.iter().map(|row| row.text.clone()).collect();
        assert_eq!(texts, vec!["Tell.".to_string(), "Once.".to_string()]);
        assert_eq!(opencode_rows(&messages, None).len(), 5);

        let thinks = step(
            "msg_t",
            vec![
                text_part("So."),
                json!({ "type": "reasoning", "text": "Hm" }),
                text_part("Done."),
            ],
            json!({}),
        );
        let target = opencode_text_row("msg_t", "reasoning", &json!(0));
        let check = |row: &str| row == target;
        let rows = opencode_rows(&[thinks], Some(&check));
        let texts: Vec<String> = rows.iter().map(|row| row.text.clone()).collect();
        assert_eq!(texts, vec!["So.".to_string()]);
    }

    #[test]
    fn says_how_a_turn_ended_and_what_went_wrong_once() {
        let stopped = json!({ "type": "aborted", "message": "Step interrupted" });
        assert_eq!(
            shown(&[
                step("m1", vec![text_part("So")], json!({ "error": stopped })),
                idle("m2", "interrupted"),
            ]),
            vec![json!("So"), json!("stopped")]
        );
        let error = json!({ "type": "api", "message": "The model is overloaded." });
        assert_eq!(
            shown(&[
                step("m1", vec![], json!({ "error": error })),
                message("m2", "idle", json!({ "outcome": "failed", "error": error })),
            ]),
            vec![json!("error: The model is overloaded.")]
        );
        assert_eq!(
            shown(&[
                user("m0", "Go.", json!({})),
                message("m1", "idle", json!({ "outcome": "failed", "error": error })),
            ]),
            vec![json!("Go."), json!("error: The model is overloaded.")]
        );
        assert_eq!(
            shown(&[step(
                "m1",
                vec![],
                json!({ "retry": { "attempt": 1, "error": error } })
            )]),
            vec![json!("error: The model is overloaded.")]
        );
    }

    #[test]
    fn shows_user_commands_and_their_output() {
        let own = message(
            "m1",
            "shell",
            json!({ "command": "git status", "output": { "output": "clean\n" } }),
        );
        let told = message(
            "m2",
            "synthetic",
            json!({ "text": "The following…", "metadata": { "source": "shell" } }),
        );
        assert_eq!(
            shown(&[own, told]),
            vec![json!("! git status"), json!("clean")]
        );
        assert_eq!(
            shown(&[message("m1", "shell", json!({ "command": "sleep 9" }))]),
            vec![json!("! sleep 9")]
        );
    }

    #[test]
    fn shows_compaction() {
        let done = message(
            "m1",
            "compaction",
            json!({ "status": "completed", "summary": "## Objective" }),
        );
        let rows = opencode_rows(&[done], None);
        let items = opencode_items(&rows, false);
        assert!(matches!(
            &items[0],
            ChatViewItem::Compacted { summary, .. } if summary == "## Objective"
        ));
        let failed = |kind: &str| {
            message(
                "m1",
                "compaction",
                json!({ "status": "failed", "error": { "type": kind, "message": "It is too long." } }),
            )
        };
        assert_eq!(
            shown(&[failed("compaction.failed")]),
            vec![json!("error: It is too long.")]
        );
        assert_eq!(
            shown(&[
                failed("aborted"),
                message("m2", "compaction", json!({ "status": "running" })),
            ]),
            Vec::<Value>::new()
        );
    }

    #[test]
    fn says_what_else_happened_in_the_words_of_opencode() {
        let sonnet = json!({ "providerID": "p", "id": "sonnet" });
        let opus = json!({ "providerID": "p", "id": "opus" });
        let high = json!({ "providerID": "p", "id": "opus", "variant": "high" });
        let ended = |source: &str, state: &str| {
            message(
                "m1",
                "synthetic",
                json!({
                    "description": "npm  run\nbuild",
                    "text": "x",
                    "metadata": { "source": source, "state": state },
                }),
            )
        };
        let messages = vec![
            message(
                "m1",
                "agent-switched",
                json!({ "agent": "plan", "previous": "build" }),
            ),
            message(
                "m2",
                "model-switched",
                json!({ "model": high, "previous": sonnet }),
            ),
            message(
                "m3",
                "model-switched",
                json!({ "model": opus, "previous": high }),
            ),
            message(
                "m4",
                "location-switched",
                json!({ "location": { "directory": "/other" } }),
            ),
            message("m5", "skill", json!({ "name": "tidy", "text": "Tidy." })),
            ended("shell", "completed"),
            ended("codemode", "error"),
            ended("goal", "completed"),
        ];
        assert_eq!(
            shown(&messages),
            vec![
                json!("Switched agent from Build to Plan"),
                json!("Switched model to opus (high)"),
                json!("Switched variant to default"),
                json!("Moved to /other"),
                json!("Skill tidy"),
                json!("Shell finished · npm run build"),
                json!("Script failed · npm run build"),
                json!("npm run build"),
            ]
        );
        let ignored = vec![
            message("m1", "agent-switched", json!({ "agent": "build" })),
            message("m2", "model-switched", json!({ "model": opus })),
            message(
                "m3",
                "model-switched",
                json!({ "model": { "providerID": "p", "id": "opus", "variant": "default" }, "previous": opus }),
            ),
            message(
                "m4",
                "system",
                json!({ "text": "New skills.", "description": "Instructions updated" }),
            ),
        ];
        assert_eq!(shown(&ignored), Vec::<Value>::new());
    }

    fn ended(texts: Vec<&str>, metadata: Value) -> ToolCall {
        let content: Vec<Value> = texts.into_iter().map(text_part).collect();
        let part = tool(
            "c1",
            "shell",
            json!({ "command": "x" }),
            json!({ "content": content, "metadata": metadata }),
        );
        calls_of_part(part, false).remove(0)
    }

    fn ran(exit: i64) -> ToolCall {
        let part = tool(
            "c1",
            "shell",
            json!({ "command": "npm test\n" }),
            json!({
                "content": [text_part("\u{1b}[32mok\u{1b}[0m\n")],
                "metadata": { "exit": exit },
            }),
        );
        calls_of_part(part, false).remove(0)
    }

    #[test]
    fn a_command_shows_what_it_printed_and_failed_where_that_did() {
        let ok = ran(0);
        assert_eq!(ok.name, "Shell");
        assert_eq!(ok.subject, "npm test");
        assert_eq!(ok.status, ToolStatus::Done);
        assert_eq!(
            ok.parts,
            vec![
                ToolPart::Command {
                    text: "npm test\n".to_string(),
                    language: ShellLanguage::Sh,
                    purpose: None,
                },
                ToolPart::Output {
                    text: "\u{1b}[32mok\u{1b}[0m".to_string(),
                    failed: false,
                    exit: None,
                },
            ]
        );
        let failed = ran(2);
        assert_eq!(failed.status, ToolStatus::Failed);
        assert_eq!(
            failed.parts[1],
            ToolPart::Output {
                text: "\u{1b}[32mok\u{1b}[0m".to_string(),
                failed: true,
                exit: Some(2),
            }
        );
    }

    #[test]
    fn a_command_has_what_it_ended_with() {
        let one = ended(vec!["1 failed\n", "Exit code: 3"], json!({ "exit": 3 }));
        assert_eq!(one.status, ToolStatus::Failed);
        assert_eq!(
            one.parts[1],
            ToolPart::Output {
                text: "1 failed".to_string(),
                failed: true,
                exit: Some(3),
            }
        );
        let none = ended(vec!["(no output)", "Exit code: 1"], json!({ "exit": 1 }));
        assert_eq!(none.status, ToolStatus::Failed);
        assert_eq!(
            none.parts[1],
            ToolPart::Output {
                text: String::new(),
                failed: true,
                exit: Some(1),
            }
        );
        let zero = ended(vec!["(no output, exit code 0)"], json!({ "exit": 0 }));
        assert_eq!(zero.status, ToolStatus::Done);
        assert_eq!(zero.parts.len(), 1);
        assert!(matches!(zero.parts[0], ToolPart::Command { .. }));

        let stopped = ended(
            vec![
                "half\n",
                "Command timed out after 2 seconds.\nExit code: 143 (SIGTERM)",
            ],
            json!({ "signal": "SIGTERM" }),
        );
        assert_eq!(stopped.status, ToolStatus::Failed);
        assert_eq!(
            stopped.parts[1],
            ToolPart::Output {
                text: "half\n\nCommand timed out after 2 seconds.".to_string(),
                failed: true,
                exit: Some(143),
            }
        );
        let older = ended(
            vec!["1 failed\n", "Exited with code 3"],
            json!({ "exit": 3 }),
        );
        assert_eq!(
            older.parts[1],
            ToolPart::Output {
                text: "1 failed".to_string(),
                failed: true,
                exit: Some(3),
            }
        );
        let killed = ended(
            vec!["half\n", "Killed by SIGTERM"],
            json!({ "signal": "SIGTERM" }),
        );
        assert_eq!(killed.status, ToolStatus::Failed);
        let timed = ended(
            vec!["Timed out before completion"],
            json!({ "timeout": true }),
        );
        assert_eq!(timed.status, ToolStatus::Failed);
        let own = ended(vec!["Exit code: 2"], json!({ "exit": 0 }));
        assert_eq!(own.status, ToolStatus::Done);
        assert_eq!(
            own.parts[1],
            ToolPart::Output {
                text: "Exit code: 2".to_string(),
                failed: false,
                exit: None,
            }
        );
        let running = tool(
            "c2",
            "shell",
            json!({ "command": "x" }),
            json!({ "status": "running", "content": [text_part("Exit code: 2")] }),
        );
        let running_calls = calls_of_part(running, true);
        assert_eq!(running_calls[0].status, ToolStatus::Running);
        assert_eq!(
            running_calls[0].parts[1],
            ToolPart::Output {
                text: "Exit code: 2".to_string(),
                failed: false,
                exit: None,
            }
        );
    }

    #[test]
    fn runs_only_while_busy_and_shows_before_written_in_full() {
        let running = tool(
            "c1",
            "shell",
            json!({ "command": "sleep 9" }),
            json!({ "status": "running" }),
        );
        assert_eq!(
            calls_of_part(running.clone(), true)[0].status,
            ToolStatus::Running
        );
        assert_eq!(calls_of_part(running, false)[0].status, ToolStatus::Done);
        let begun = tool(
            "c2",
            "write",
            json!("{\"path\":\"a"),
            json!({ "status": "streaming" }),
        );
        let calls = calls_of_part(begun, true);
        assert_eq!(calls[0].name, "Write");
        assert_eq!(calls[0].subject, "");
        assert_eq!(calls[0].status, ToolStatus::Running);
        assert!(calls[0].writing);
        assert!(calls[0].parts.is_empty());
    }

    #[test]
    fn failed_calls_say_why_and_unwritten_calls_show_nothing() {
        let error = json!({ "type": "aborted", "message": "Tool execution interrupted" });
        let failed = tool(
            "c1",
            "shell",
            json!({ "command": "x" }),
            json!({ "status": "error", "content": [text_part("half")], "error": error }),
        );
        let calls = calls_of_part(failed, false);
        assert_eq!(calls[0].status, ToolStatus::Failed);
        assert_eq!(
            calls[0].parts[1],
            ToolPart::Output {
                text: "half\nTool execution interrupted".to_string(),
                failed: true,
                exit: None,
            }
        );
        let stopped = tool(
            "c1",
            "shell",
            json!({}),
            json!({ "status": "error", "error": error }),
        );
        assert!(calls_of_part(stopped, false).is_empty());
        let none = tool(
            "c1",
            "list",
            json!({}),
            json!({ "status": "error", "error": { "type": "other", "message": "No" } }),
        );
        assert_eq!(calls_of_part(none, false)[0].status, ToolStatus::Failed);
    }

    #[test]
    fn a_patch_shows_what_changed_in_each_file() {
        let patch = "Index: a.txt\n====\n--- a.txt\n+++ a.txt\n@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n";
        let files = json!([
            { "file": "a.txt", "patch": patch, "status": "modified", "additions": 1, "deletions": 1 },
            { "file": "b.txt", "patch": "@@ -0,0 +1,2 @@\n+x\n+y\n", "status": "added", "additions": 2, "deletions": 0 },
            { "file": "c.txt", "patch": "@@ -1,1 +0,0 @@\n-z\n", "status": "deleted", "additions": 0, "deletions": 1 },
        ]);
        let part = tool(
            "c1",
            "patch",
            json!({ "patchText": "…" }),
            json!({ "metadata": { "files": files } }),
        );
        let all = calls_of_part(part, false);
        assert_eq!(all[0].name, "Edit");
        assert!(all[0].file.is_none());
        assert_eq!(
            all[0].lines,
            Some(LineCount {
                added: 3,
                removed: 2
            })
        );
        let per: Vec<ToolCall> = all.iter().flat_map(per_file).collect();
        assert_eq!(per[0].name, "Edit");
        assert_eq!(per[0].file.as_deref(), Some("a.txt"));
        assert_eq!(
            per[0].lines,
            Some(LineCount {
                added: 1,
                removed: 1
            })
        );
        assert_eq!(
            per[0].parts,
            vec![ToolPart::Patch {
                patch: "--- a/a.txt\n+++ b/a.txt\n@@ -1,2 +1,2 @@\n one\n-two\n+TWO\n".to_string(),
            }]
        );
        assert_eq!(per[1].name, "Write");
        assert_eq!(
            per[1].parts,
            vec![ToolPart::Code {
                text: "x\ny".to_string(),
                name: "b.txt".to_string(),
            }]
        );
        assert_eq!(per[2].name, "Delete");
        assert_eq!(
            per[2].lines,
            Some(LineCount {
                added: 0,
                removed: 1
            })
        );
    }

    #[test]
    fn a_file_change_shows_what_it_is_to_change_until_then() {
        let running = |name: &str, input: Value| {
            let part = tool("c1", name, input, json!({ "status": "running" }));
            calls_of_part(part, true).remove(0)
        };
        let edit = running(
            "edit",
            json!({ "path": "a.txt", "oldString": "two", "newString": "TWO" }),
        );
        assert_eq!(edit.name, "Edit");
        assert_eq!(edit.subject, "a.txt");
        assert_eq!(
            edit.parts,
            vec![ToolPart::Edit {
                name: "a.txt".to_string(),
                before: "two".to_string(),
                after: "TWO".to_string(),
            }]
        );
        let patch_text = "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-a\n+b\n*** End Patch";
        let patch = running("patch", json!({ "patchText": patch_text }));
        assert_eq!(patch.name, "Edit");
        assert_eq!(patch.file.as_deref(), Some("src/a.ts"));
        let write = calls_of_part(
            tool(
                "c1",
                "write",
                json!({ "path": "b.txt", "content": "x\ny\n" }),
                json!({}),
            ),
            false,
        )
        .remove(0);
        assert_eq!(write.name, "Write");
        assert_eq!(
            write.lines,
            Some(LineCount {
                added: 2,
                removed: 0
            })
        );
        assert_eq!(
            write.parts,
            vec![ToolPart::Code {
                text: "x\ny\n".to_string(),
                name: "b.txt".to_string(),
            }]
        );
        let over = calls_of_part(
            tool(
                "c1",
                "write",
                json!({ "path": "b.txt", "content": "x" }),
                says("Wrote file successfully: b.txt"),
            ),
            false,
        )
        .remove(0);
        assert_eq!(over.name, "Edit");
        assert_eq!(over.file.as_deref(), Some("b.txt"));
        assert!(over.lines.is_none());
        assert_eq!(
            over.parts,
            vec![ToolPart::Code {
                text: "x".to_string(),
                name: "b.txt".to_string(),
            }]
        );
    }

    #[test]
    fn other_tools_show_which_and_what_for() {
        let todos = json!([
            { "content": "Look", "status": "completed" },
            { "content": "Build", "status": "in_progress" },
        ]);
        let messages = vec![step(
            "m1",
            vec![
                tool(
                    "c1",
                    "grep",
                    json!({ "pattern": "TODO", "path": "src" }),
                    json!({}),
                ),
                tool(
                    "c2",
                    "webfetch",
                    json!({ "url": "https://hoot.dev" }),
                    json!({}),
                ),
                tool("c3", "websearch", json!({ "query": "owls" }), json!({})),
                tool("c4", "skill", json!({ "id": "tidy" }), json!({})),
                tool(
                    "c5",
                    "execute",
                    json!({ "code": "const a = 1\nreturn a" }),
                    json!({}),
                ),
                tool("c6", "todowrite", json!({ "todos": todos }), json!({})),
                tool(
                    "c7",
                    "linear_get_issue",
                    json!({ "id": 7, "title": "Seven" }),
                    json!({}),
                ),
                tool("c8", "bash", json!({ "command": "ls" }), json!({})),
            ],
            json!({}),
        )];
        assert_eq!(
            shown(&messages),
            vec![json!(
                "Grep TODO | WebFetch https://hoot.dev | Web search owls | Skill tidy | Script const a = 1 | TodoWrite Build | linear_get_issue Seven | Shell ls"
            )]
        );
        let dropped = json!({ "content": "Ship", "status": "cancelled" });
        let with_dropped = json!([
            { "content": "Look", "status": "completed" },
            { "content": "Build", "status": "in_progress" },
            dropped,
        ]);
        let calls = calls_of_part(
            tool(
                "c1",
                "todowrite",
                json!({ "todos": with_dropped }),
                json!({}),
            ),
            false,
        );
        assert_eq!(
            calls[0].parts,
            vec![ToolPart::Todos {
                todos: vec![
                    Todo {
                        text: "Look".into(),
                        status: TodoStatus::Done
                    },
                    Todo {
                        text: "Build".into(),
                        status: TodoStatus::Now
                    },
                    Todo {
                        text: "Ship".into(),
                        status: TodoStatus::Dropped
                    },
                ],
            }]
        );
        let mut input = Fields::new();
        input.insert("id".into(), json!(7));
        let calls = calls_of_part(
            tool("c1", "linear_get_issue", json!({ "id": 7 }), says("Seven")),
            false,
        );
        assert_eq!(
            calls[0].parts,
            vec![
                ToolPart::Input { input },
                ToolPart::Output {
                    text: "Seven".into(),
                    failed: false,
                    exit: None
                },
            ]
        );
    }

    #[test]
    fn a_search_has_the_pages_it_found() {
        let found = [
            "## [Owls [birds]](https://a.dev/Owl_(bird))\nPublished: 2026-07-25T00:00:00.000Z\n\nAn owl\n\nhunts.",
            "## [https://b.dev](https://b.dev)",
            "## [Bats](https://c.dev)\n\nA bat",
        ]
        .join("\n\n");
        let search = |text: &str| {
            calls_of_part(
                tool("c1", "websearch", json!({ "query": "owls" }), says(text)),
                false,
            )
        };
        let calls = search(&found);
        assert_eq!(calls[0].name, "Web search");
        assert_eq!(calls[0].subject, "owls");
        assert_eq!(
            calls[0].parts,
            vec![ToolPart::Pages {
                pages: vec![
                    FoundPage {
                        title: "Owls [birds]".into(),
                        address: "https://a.dev/Owl_(bird)".into(),
                        excerpt: "An owl\n\nhunts.".into(),
                    },
                    FoundPage {
                        title: "https://b.dev".into(),
                        address: "https://b.dev".into(),
                        excerpt: String::new(),
                    },
                    FoundPage {
                        title: "Bats".into(),
                        address: "https://c.dev".into(),
                        excerpt: "A bat".into(),
                    },
                ],
            }]
        );
        assert_eq!(
            search("No search results found. Please try a different query.")[0].parts,
            vec![ToolPart::Pages { pages: Vec::new() }]
        );
        assert_eq!(
            search("Title: Owls")[0].parts,
            vec![ToolPart::Output {
                text: "Title: Owls".into(),
                failed: false,
                exit: None,
            }]
        );
    }

    #[test]
    fn a_read_file_has_its_lines_without_the_notes_around_them() {
        let read = |more: Value| {
            calls_of_part(tool("c1", "read", json!({ "path": "a.ts" }), more), false)
                .first()
                .map(|call| call.parts.clone())
        };
        let read_says = |text: &str| read(says(text)).unwrap();
        assert_eq!(
            read_says("Read file a.ts, lines 1-2\n1: const a = 1\n2: "),
            vec![ToolPart::Output {
                text: "1: const a = 1\n2:".into(),
                failed: false,
                exit: None,
            }]
        );
        assert_eq!(
            read_says(
                "Read file a.ts, lines 9-9\n9: const a = 1\n[Output truncated. Continue reading with offset: 10]"
            ),
            vec![ToolPart::Output {
                text: "9: const a = 1".into(),
                failed: false,
                exit: None,
            }]
        );
        assert_eq!(
            read(json!({ "status": "error", "error": { "message": "File not found: a.ts" } }))
                .unwrap(),
            vec![ToolPart::Output {
                text: "File not found: a.ts".into(),
                failed: true,
                exit: None,
            }]
        );
        for (said, text) in [
            ("Read directory src, entries 1-1\na.ts", "a.ts"),
            (
                "Read file a.ts, lines 3-3 (offset 9 is past the end; the file has 3 lines)\n3: a",
                "3: a",
            ),
            (
                "Read file a.js, line 1\n1: [line 1 is 2.0 MB; only …]\nvar a",
                "1: [line 1 is 2.0 MB; only …]\nvar a",
            ),
            (
                "Read file about, and more\n1: a",
                "Read file about, and more\n1: a",
            ),
        ] {
            assert_eq!(
                read_says(said),
                vec![ToolPart::Output {
                    text: text.to_string(),
                    failed: false,
                    exit: None,
                }]
            );
        }
        assert!(read_says("Read file a.ts, 0 lines").is_empty());
        assert!(read_says("Read directory src, 0 entries").is_empty());
    }

    #[test]
    fn pictures_come_by_their_count_alone() {
        let image = json!({ "type": "file", "mime": "image/png", "name": "a.png" });
        let text = json!({ "type": "text", "text": "Image read successfully" });
        let pdf = json!({ "type": "file", "mime": "application/pdf" });
        let shots = tool(
            "c1",
            "shots_take",
            json!({}),
            json!({ "content": [text.clone(), image.clone(), pdf.clone(), image.clone()] }),
        );
        let calls = calls_of_part(shots, false);
        assert_eq!(calls[0].pictures, Some(2));
        assert_eq!(
            calls[0].parts,
            vec![ToolPart::Output {
                text: "Image read successfully".into(),
                failed: false,
                exit: None,
            }]
        );
        let read_image = tool(
            "c2",
            "read",
            json!({ "path": "a.png" }),
            json!({ "content": [text.clone(), image.clone()] }),
        );
        let calls = calls_of_part(read_image, false);
        assert_eq!(calls[0].name, "Read");
        assert_eq!(calls[0].file.as_deref(), Some("a.png"));
        assert_eq!(calls[0].pictures, Some(1));
        assert!(calls[0].parts.is_empty());
        let read_pdf = tool(
            "c3",
            "read",
            json!({ "path": "a.pdf" }),
            json!({ "content": [text, pdf] }),
        );
        let calls = calls_of_part(read_pdf, false);
        assert!(calls[0].pictures.is_none());
        assert!(matches!(calls[0].parts[0], ToolPart::Output { .. }));
    }

    #[test]
    fn asking_tools_are_their_questions_with_answers() {
        let questions = json!([
            { "question": "Which color?", "header": "Color", "options": [{ "label": "Red" }] },
            { "question": "Which sizes?", "options": [], "multiple": true },
        ]);
        let asked = |more: Value| {
            let mut state = fields_of(&json!({
                "status": "completed",
                "input": { "questions": questions },
                "content": [],
                "metadata": {},
            }));
            for (key, value) in fields_of(&more) {
                state.insert(key, value);
            }
            let part = json!({ "type": "tool", "id": "c1", "name": "question", "state": Value::Object(state) });
            let messages = vec![step("m1", vec![part], json!({}))];
            let rows = opencode_rows(&messages, None);
            opencode_items(&rows, false)
        };
        let running = asked(json!({ "status": "running" }));
        match &running[0] {
            ChatViewItem::Questions {
                questions, answers, ..
            } => {
                assert_eq!(questions[0].question, "Which color?");
                assert_eq!(questions[0].header, "Color");
                assert_eq!(questions[0].options[0].label, "Red");
                assert!(questions[1].several);
                assert_eq!(answers.clone(), None::<Vec<String>>);
            }
            other => panic!("expected questions, got {other:?}"),
        }
        let answered = asked(json!({ "metadata": { "answers": [["Red"], ["S", "other"]] } }));
        match &answered[0] {
            ChatViewItem::Questions { answers, .. } => assert_eq!(
                answers.clone(),
                Some(vec!["Red".to_string(), "S, other".to_string()])
            ),
            other => panic!("expected questions, got {other:?}"),
        }
        let failed = |why: &str| asked(json!({ "status": "error", "error": { "message": why } }));
        match &failed("The user dismissed this question")[0] {
            ChatViewItem::Questions { answers, .. } => {
                assert_eq!(answers.clone(), Some(vec!["".to_string(), "".to_string()]))
            }
            other => panic!("expected questions, got {other:?}"),
        }
        match &failed("Too many questions")[0] {
            ChatViewItem::Calls { calls, .. } => {
                assert_eq!(calls[0].status, ToolStatus::Failed);
                assert_eq!(calls[0].subject, "Which color?");
            }
            other => panic!("expected calls, got {other:?}"),
        }
        let streaming = tool(
            "c1",
            "question",
            json!("{\"ques"),
            json!({ "status": "streaming" }),
        );
        let rows = opencode_rows(&[step("m1", vec![streaming], json!({}))], None);
        assert!(opencode_items(&rows, false).is_empty());
    }

    #[test]
    fn a_subagent_runs_until_it_answered_and_shows_with_it() {
        let input =
            json!({ "agent": "general", "description": "Make a file", "prompt": "Make it." });
        let began = step(
            "m1",
            vec![tool(
                "c1",
                "subagent",
                input.clone(),
                json!({
                    "content": [text_part("The subagent is working in the background.")],
                    "metadata": { "sessionID": "ses_child", "status": "running" },
                }),
            )],
            json!({}),
        );
        let prompt = ToolPart::Prose {
            text: "Make it.".into(),
        };
        let running = calls_in(std::slice::from_ref(&began), true);
        assert_eq!(running[0].name, "Agent");
        assert_eq!(running[0].subject, "Make a file");
        assert_eq!(running[0].status, ToolStatus::Running);
        assert_eq!(running[0].parts, vec![prompt.clone()]);

        let answered = message(
            "m3",
            "synthetic",
            json!({
                "description": "Make a file",
                "text": "<background-result kind=\"subagent\" state=\"completed\">\nIt is **there**.\n</background-result>",
                "metadata": { "source": "subagent", "childID": "ses_child", "agent": "General", "state": "completed" },
            }),
        );
        let after = vec![
            began.clone(),
            idle("m2", "succeeded"),
            answered.clone(),
            step("m4", vec![text_part("Good.")], json!({})),
        ];
        let done = calls_in(&after, true);
        assert_eq!(done[0].status, ToolStatus::Done);
        assert_eq!(
            done[0].parts,
            vec![
                prompt.clone(),
                ToolPart::Prose {
                    text: "It is **there**.".into()
                }
            ]
        );
        assert_eq!(
            shown(&after),
            vec![
                json!("Agent Make a file"),
                json!("General finished · Make a file"),
                json!("Good."),
            ]
        );
        let mut failed_answered = answered.clone();
        failed_answered
            .get_mut("metadata")
            .unwrap()
            .as_object_mut()
            .unwrap()
            .insert("state".into(), json!("error"));
        let failed_calls = calls_in(&[began.clone(), failed_answered], true);
        assert_eq!(failed_calls[0].status, ToolStatus::Failed);

        let waited = tool(
            "c2",
            "subagent",
            input,
            json!({ "content": [text_part("There.")], "metadata": { "sessionID": "c" } }),
        );
        let calls = calls_of_part(waited, false);
        assert_eq!(calls[0].status, ToolStatus::Done);
        assert_eq!(
            calls[0].parts,
            vec![
                prompt,
                ToolPart::Prose {
                    text: "There.".into()
                }
            ]
        );
    }

    fn ask(request: Value, part: Option<Value>) -> ChatViewAsk {
        let request = fields_of(&request);
        let part = part.map(|value| fields_of(&value));
        let came = opencode_permission(&request, part.as_ref());
        ChatViewAsk {
            id: 1,
            tool: came.tool,
            input: came.input,
            agent: None,
            suggestions: came.suggestions,
            skips: None,
            edited: None,
        }
    }

    fn approval(ask: &ChatViewAsk) -> (Vec<ToolCall>, Option<AlwaysAllowed>) {
        match opencode_ask_card(ask) {
            AskCard::Approval { calls, always } => (calls, always),
            other => panic!("expected approval, got {other:?}"),
        }
    }

    #[test]
    fn permission_shell_has_all_of_it_and_what_else() {
        let input = json!({ "command": "echo hi; ls\n", "workdir": "src", "background": false, "timeout": 9 });
        let request = json!({ "action": "shell", "resources": ["echo hi", "ls"], "save": ["echo *", "ls *"] });
        let part = tool("c1", "shell", input.clone(), json!({ "status": "running" }));
        let asked = ask(request.clone(), Some(part));
        let (calls, always) = approval(&asked);
        let mut extra = Fields::new();
        extra.insert("workdir".into(), json!("src"));
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].id, "1");
        assert_eq!(calls[0].name, "Shell");
        assert_eq!(calls[0].subject, "echo hi; ls");
        assert_eq!(calls[0].status, ToolStatus::Done);
        assert_eq!(
            calls[0].parts,
            vec![
                ToolPart::Command {
                    text: "echo hi; ls\n".into(),
                    language: ShellLanguage::Sh,
                    purpose: None,
                },
                ToolPart::Input { input: extra },
            ]
        );
        assert_eq!(
            always,
            Some(AlwaysAllowed::These {
                these: vec!["echo *".into(), "ls *".into()],
                session: false,
            })
        );
        let script = tool(
            "c2",
            "execute",
            json!({ "code": "await tools.shell({})" }),
            json!({ "status": "running" }),
        );
        let mut no_save = fields_of(&request);
        no_save.remove("save");
        let asked = ask(Value::Object(no_save), Some(script));
        let (calls, always) = approval(&asked);
        assert_eq!(calls[0].name, "Shell");
        assert!(
            matches!(&calls[0].parts[0], ToolPart::Command { text, .. } if text == "echo hi\nls")
        );
        assert!(always.is_none());
    }

    #[test]
    fn permission_edit_is_each_file_a_call() {
        let files = json!([
            { "file": "a.txt", "patch": "@@ -1 +1 @@\n-a\n+b\n", "status": "modified", "additions": 1, "deletions": 1 },
            { "file": "b.txt", "patch": "@@ -0,0 +1 @@\n+x\n", "status": "added", "additions": 1, "deletions": 0 },
        ]);
        let metadata = json!({ "filepath": "a.txt, b.txt", "diff": "…", "files": files });
        let request = json!({ "action": "edit", "resources": ["a.txt", "b.txt"], "save": ["*"], "metadata": metadata });
        let part = tool(
            "c1",
            "patch",
            json!({ "patchText": "…" }),
            json!({ "status": "running" }),
        );
        let asked = ask(request, Some(part));
        let (calls, always) = approval(&asked);
        assert_eq!(calls[0].name, "Edit");
        assert_eq!(calls[0].subject, "a.txt");
        assert_eq!(
            calls[0].lines,
            Some(LineCount {
                added: 1,
                removed: 1
            })
        );
        assert_eq!(calls[1].name, "Write");
        assert_eq!(
            calls[1].parts,
            vec![ToolPart::Code {
                text: "x".into(),
                name: "b.txt".into()
            }]
        );
        assert_eq!(
            always,
            Some(AlwaysAllowed::These {
                these: vec!["Edit".into()],
                session: false
            })
        );
        let about = asked.input.get("about").unwrap().as_object().unwrap();
        assert!(!about.contains_key("diff"));
        assert!(!about.contains_key("files"));
    }

    #[test]
    fn permission_external_directory_has_the_call_that_needs_it() {
        let request =
            json!({ "action": "external_directory", "resources": ["/etc/*"], "save": ["/etc/*"] });
        let part = tool(
            "c1",
            "read",
            json!({ "path": "/etc/hosts" }),
            json!({ "status": "running" }),
        );
        let asked = ask(request.clone(), Some(part));
        let (calls, always) = approval(&asked);
        assert_eq!(calls[0].name, "External directory");
        assert_eq!(calls[0].subject, "/etc/*");
        assert_eq!(calls[1].name, "Read");
        assert_eq!(calls[1].subject, "/etc/hosts");
        assert_eq!(
            always,
            Some(AlwaysAllowed::These {
                these: vec!["/etc/*".into()],
                session: false
            })
        );
        let asked = ask(request, None);
        assert_eq!(approval(&asked).0.len(), 1);
    }

    #[test]
    fn permission_other_tools_go_by_what_is_known_of_them() {
        let part = tool(
            "c1",
            "linear_get_issue",
            json!({ "id": 7 }),
            json!({ "status": "running" }),
        );
        let request = json!({ "action": "linear_get_issue", "resources": ["*"], "save": ["*"] });
        let asked = ask(request, Some(part));
        let (calls, always) = approval(&asked);
        assert_eq!(calls[0].name, "linear_get_issue");
        let mut extra = Fields::new();
        extra.insert("id".into(), json!(7));
        assert_eq!(calls[0].parts, vec![ToolPart::Input { input: extra }]);
        assert_eq!(
            always,
            Some(AlwaysAllowed::These {
                these: vec!["linear_get_issue".into()],
                session: false
            })
        );

        let publish = json!({
            "action": "artifact_publish",
            "resources": ["*"],
            "metadata": { "title": "Report", "visibility": "public" },
            "message": "It is for all to see.",
        });
        let part = tool(
            "c2",
            "artifact_publish",
            json!({ "path": "a.html" }),
            json!({}),
        );
        let asked = ask(publish, Some(part));
        let (calls, always) = approval(&asked);
        let mut expected = Fields::new();
        expected.insert("title".into(), json!("Report"));
        expected.insert("visibility".into(), json!("public"));
        expected.insert("path".into(), json!("a.html"));
        assert_eq!(calls[0].subject, "Report");
        assert_eq!(
            calls[0].parts,
            vec![
                ToolPart::Prose {
                    text: "It is for all to see.".into()
                },
                ToolPart::Input { input: expected },
            ]
        );
        assert!(always.is_none());

        let request = json!({ "action": "webfetch", "resources": ["https://hoot.dev"] });
        let asked = ask(request, None);
        let (calls, _) = approval(&asked);
        assert_eq!(calls[0].name, "WebFetch");
        assert_eq!(calls[0].subject, "https://hoot.dev");
    }

    #[test]
    fn permission_questions_go_by_the_keys_of_their_form() {
        let option = |label: &str| json!({ "value": label, "label": label, "description": format!("{label}!") });
        let form = json!({
            "metadata": { "kind": "question" },
            "fields": [
                {
                    "key": "q0",
                    "type": "string",
                    "title": "Color",
                    "description": "Which color?",
                    "options": [option("Red"), option("Blue")],
                },
                {
                    "key": "q1",
                    "type": "multiselect",
                    "title": "Sizes",
                    "description": "Which sizes?",
                    "options": [option("S"), option("M, tall"), option("L")],
                },
            ],
        });
        let metadata = form.get("metadata").unwrap().clone();
        let fields = form.get("fields").unwrap().clone();
        let came = opencode_questions(&metadata, &fields).unwrap();
        assert_eq!(came.tool, "questions");
        let ask = ChatViewAsk {
            id: 1,
            tool: came.tool,
            input: came.input,
            agent: None,
            suggestions: came.suggestions,
            skips: None,
            edited: None,
        };
        match opencode_ask_card(&ask) {
            AskCard::Questions { questions, .. } => {
                assert_eq!(questions[0].question, "Which color?");
                assert_eq!(questions[0].header, "Color");
                assert_eq!(questions[0].options[0].label, "Red");
                assert_eq!(questions[0].options[0].description, "Red!");
                assert_eq!(questions[0].options[0].preview, None);
                assert!(!questions[0].several);
                assert_eq!(questions[1].question, "Which sizes?");
                assert!(questions[1].several);
            }
            other => panic!("expected questions, got {other:?}"),
        }
        let answers = |color: &str, sizes: &str| {
            let mut map = Fields::new();
            map.insert("Which color?".into(), json!(color));
            map.insert("Which sizes?".into(), json!(sizes));
            opencode_answers(&ask.input, &map)
        };
        let a = answers("Red", "S");
        assert_eq!(a.get("q0"), Some(&json!("Red")));
        assert_eq!(a.get("q1"), Some(&json!(["S"])));
        let b = answers("My own", "M, tall, L");
        assert_eq!(b.get("q0"), Some(&json!("My own")));
        assert_eq!(b.get("q1"), Some(&json!(["M, tall", "L"])));
        let c = answers("", "S, some, others");
        assert!(c.get("q0").is_none());
        assert_eq!(c.get("q1"), Some(&json!(["S", "some, others"])));
        // Any other form is the terminal's to answer.
        assert!(opencode_questions(&json!({ "kind": "websearch.provider" }), &fields).is_none());
    }
}
