//! Codex's conversation as the chat view shows it: the rows Hoot makes of the
//! items its app server tells of, what those rows and what Codex asks are to
//! the reader. Port of `hoot/src/shared/codex-conversation.ts`.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use serde_json::{json, Map, Value};

use crate::chat::pictures::with_pictures;
use crate::chat::types::*;
use crate::readers::parts::*;

static NULL_VALUE: Value = Value::Null;

fn get<'a>(fields: &'a Fields, key: &str) -> &'a Value {
    fields.get(key).unwrap_or(&NULL_VALUE)
}

fn text(fields: &Fields, key: &str) -> String {
    text_of(get(fields, key))
}

fn number(value: &Value) -> Option<f64> {
    value.as_f64().filter(|number| number.is_finite())
}

/// JS `String(value)` for the JSON values that reach it.
fn js_string_of(value: &Value) -> String {
    match value {
        Value::Null => "null".to_string(),
        Value::Bool(flag) => flag.to_string(),
        Value::Number(n) => {
            let f = n.as_f64().unwrap_or(0.0);
            if f.fract() == 0.0 && f.abs() < 1e21 {
                format!("{}", f as i64)
            } else {
                format!("{f}")
            }
        }
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}

/// The words of a command line, as a POSIX shell reads them.
fn shell_words(line: &str) -> Vec<String> {
    let chars: Vec<char> = line.chars().collect();
    let mut words: Vec<String> = Vec::new();
    let mut word: Option<String> = None;
    let mut at = 0usize;
    while at < chars.len() {
        let ch = chars[at];
        if ch.is_whitespace() {
            if let Some(finished) = word.take() {
                words.push(finished);
            }
            at += 1;
            continue;
        }
        let current = word.get_or_insert_with(String::new);
        if ch == '\'' {
            let end = (at + 1..chars.len()).find(|&index| chars[index] == '\'');
            let stop = end.unwrap_or(chars.len());
            for ch in &chars[at + 1..stop] {
                current.push(*ch);
            }
            at = stop + 1;
        } else if ch == '"' {
            at += 1;
            while at < chars.len() && chars[at] != '"' {
                if chars[at] == '\\'
                    && matches!(
                        chars.get(at + 1).copied().unwrap_or(' '),
                        '"' | '\\' | '$' | '`'
                    )
                {
                    at += 1;
                }
                if let Some(ch) = chars.get(at) {
                    current.push(*ch);
                }
                at += 1;
            }
            at += 1;
        } else if ch == '\\' {
            at += 1;
            if let Some(ch) = chars.get(at) {
                current.push(*ch);
            }
            at += 1;
        } else {
            current.push(ch);
            at += 1;
        }
    }
    if let Some(finished) = word.take() {
        words.push(finished);
    }
    words
}

fn script_regex() -> &'static Regex {
    static SCRIPT: OnceLock<Regex> = OnceLock::new();
    SCRIPT.get_or_init(|| Regex::new(r"^\S*sh\s+-l?c\s").expect("valid regex"))
}

/// What a command runs: Codex runs each in a shell, `/bin/zsh -lc 'npm test'`, which goes without saying.
pub fn codex_script(command: &str) -> String {
    if !script_regex().is_match(command) {
        return command.to_string();
    }
    let words = shell_words(command);
    if words.len() == 3 {
        words[2].clone()
    } else {
        command.to_string()
    }
}

/// What the user answers a question that Codex asked while it went on with.
const ANSWERS: &str = "send_user_message_question_reply";

fn answers_regex() -> &'static Regex {
    static PATTERN: OnceLock<Regex> = OnceLock::new();
    PATTERN.get_or_init(|| {
        Regex::new(r"(?s)^<send_user_message_question_reply>(.*)</send_user_message_question_reply>$")
            .expect("valid regex")
    })
}

fn base_row(id: String, role: RowRole, text: String) -> ChatViewRow {
    ChatViewRow {
        id,
        role,
        text,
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

/// The row of a message of the user's; `rewinds` is whether Codex can go back to before it.
fn message_row(id: &str, item: &Fields, rewinds: bool) -> ChatViewRow {
    let content = list_of(get(item, "content"));
    let said = content
        .iter()
        .filter(|part| text(part, "type") == "text")
        .map(|part| text(part, "text"))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string();
    let answers = answers_regex()
        .captures(&said)
        .and_then(|captures| captures.get(1))
        .map(|matched| matched.as_str().to_string());
    let pictures = content
        .iter()
        .filter(|part| text(part, "type") == "localImage")
        .map(|part| text(part, "path"))
        .collect::<Vec<_>>();
    let shown = match &answers {
        Some(reply) => answers_in(reply),
        None => said,
    };
    let mut row = base_row(id.to_string(), RowRole::User, with_pictures(&shown, &pictures));
    row.at = number(get(item, "startedAtMs"));
    // Answers say nothing without their questions, so that they are not to be written anew.
    if rewinds && answers.is_none() {
        row.rewinds = Some(true);
    }
    row
}

/// The answers in a reply to questions, each under its question.
fn answers_in(reply: &str) -> String {
    match serde_json::from_str::<Value>(reply) {
        Ok(parsed) => list_of(&parsed)
            .into_iter()
            .map(|entry| {
                let question = text(&entry, "question");
                let answer = text(&entry, "answer");
                [question, answer]
                    .into_iter()
                    .filter(|part| !part.is_empty())
                    .collect::<Vec<_>>()
                    .join("\n")
            })
            .collect::<Vec<_>>()
            .join("\n\n"),
        Err(_) => reply.trim().to_string(),
    }
}

/// What of an item is told: that it started, that it is done, or all there is of it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CodexItemTold {
    Started,
    Done,
    Whole,
}

/// The items whose text Codex streams.
pub fn is_codex_text(kind: &Value) -> bool {
    matches!(kind.as_str(), Some("agentMessage" | "plan" | "reasoning"))
}

/// What Codex tells of what it thought, in the parts it tells that in.
pub fn codex_thoughts(fields: &Fields) -> Vec<String> {
    let parts = [get(fields, "summary"), get(fields, "content")]
        .into_iter()
        .find(|each| each.as_array().is_some_and(|list| !list.is_empty()));
    match parts {
        Some(Value::Array(list)) => list.iter().map(text_of).collect(),
        _ => Vec::new(),
    }
}

/// The row of a part of what Codex thought, by the row of the item that is.
pub fn codex_thought_row(item: &str, part: usize) -> String {
    format!("{item}/{part}")
}

/// What the terminal has Codex told once the user approved its plan, and Hoot does.
pub const CODEX_IMPLEMENTS: &str = "Implement the plan.";

/// What a chat view is told of a plan, by the id of its row.
pub fn codex_plan(id: &str, plan: &str) -> ToolUse {
    ToolUse {
        id: id.to_string(),
        name: "plan".to_string(),
        input: json!({ "plan": plan }),
        began: None,
        ended: None,
    }
}

/// The row of a plan.
pub fn codex_plan_row(id: &str, plan: &str) -> ChatViewRow {
    let mut row = base_row(id.to_string(), RowRole::Assistant, String::new());
    row.uses = Some(vec![codex_plan(id, plan)]);
    row
}

/// The plans in `rows` that the user approved, each with the row that has Codex go by it.
fn approved_plans(rows: &[ChatViewRow]) -> HashMap<String, String> {
    let mut approved: HashMap<String, String> = HashMap::new();
    let mut last: Option<String> = None;
    for row in rows {
        if let Some(found) = row
            .uses
            .iter()
            .flatten()
            .rev()
            .find(|use_| use_.name == "plan")
        {
            last = Some(found.id.clone());
        }
        if row.role != RowRole::User {
            continue;
        }
        if let Some(plan_id) = last.take() {
            if row.text == CODEX_IMPLEMENTS {
                approved.insert(plan_id, row.id.clone());
            }
        }
    }
    approved
}

/// What a change does to each file, as a `FileChange` JSON object.
fn file_changes_json(changes: &[FileChange]) -> Value {
    Value::Array(
        changes
            .iter()
            .map(|change| {
                json!({
                    "path": change.path,
                    "movedTo": change.moved_to,
                    "type": change.kind,
                    "added": change.added,
                    "removed": change.removed,
                    "diff": change.diff,
                })
            })
            .collect(),
    )
}

/// What a change does to each file.
fn changes_of(changes: &Value) -> Vec<FileChange> {
    list_of(changes)
        .into_iter()
        .map(|change| {
            let kind = fields_of(get(&change, "kind"));
            let kind_type = match text(&kind, "type").as_str() {
                "add" => "add",
                "delete" => "delete",
                _ => "update",
            }
            .to_string();
            // Where the file went is told after its lines.
            let diff = strip_moved_to(&text(&change, "diff"));
            let lines: Vec<&str> = diff.split('\n').collect();
            let count = |sign: &str| -> i64 {
                lines
                    .iter()
                    .filter(|line| line.starts_with(sign))
                    .count() as i64
            };
            let added = match kind_type.as_str() {
                "add" => line_count(&diff),
                "delete" => 0,
                _ => count("+"),
            };
            let removed = match kind_type.as_str() {
                "delete" => line_count(&diff),
                "add" => 0,
                _ => count("-"),
            };
            let shown = if diff.chars().count() > MAX_CHANGE {
                String::new()
            } else {
                diff
            };
            FileChange {
                path: text(&change, "path"),
                moved_to: text(&kind, "move_path"),
                kind: kind_type,
                added,
                removed,
                diff: shown,
            }
        })
        .collect()
}

/// A `diff` without a trailing `\n\nMoved to: …` note.
fn strip_moved_to(diff: &str) -> String {
    static MOVED: OnceLock<Regex> = OnceLock::new();
    let pattern = MOVED.get_or_init(|| Regex::new(r"\n\nMoved to: [^\n]*").expect("valid regex"));
    let mut removed: Option<(usize, usize)> = None;
    for matched in pattern.find_iter(diff) {
        let rest = &diff[matched.end()..];
        if rest.is_empty() || rest == "\n" || rest == "\r\n" {
            removed = Some((matched.start(), matched.end()));
        }
    }
    match removed {
        Some((start, end)) => format!("{}{}", &diff[..start], &diff[end..]),
        None => diff.to_string(),
    }
}

/// What a chat view is told of a call of a tool's; `None` for an item that is none.
fn call_of(item: &Fields) -> Option<Fields> {
    let mut input = Map::new();
    match text(item, "type").as_str() {
        "commandExecution" => {
            let actions = list_of(get(item, "commandActions"))
                .into_iter()
                .map(|action| {
                    json!({
                        "type": get(&action, "type").clone(),
                        "name": get(&action, "name").clone(),
                        "path": get(&action, "path").clone(),
                        "query": get(&action, "query").clone(),
                    })
                })
                .collect();
            input.insert(
                "script".into(),
                Value::String(codex_script(&text(item, "command"))),
            );
            input.insert("actions".into(), Value::Array(actions));
            input.insert("status".into(), get(item, "status").clone());
            input.insert(
                "output".into(),
                Value::String(shortened(
                    colored(&text(item, "aggregatedOutput")).trim_end(),
                )),
            );
            if let Some(exit) = item.get("exitCode") {
                input.insert("exit".into(), exit.clone());
            }
            Some(input)
        }
        "fileChange" => {
            input.insert("status".into(), get(item, "status").clone());
            input.insert(
                "changes".into(),
                file_changes_json(&changes_of(get(item, "changes"))),
            );
            Some(input)
        }
        "mcpToolCall" => {
            input.insert("server".into(), get(item, "server").clone());
            input.insert("tool".into(), get(item, "tool").clone());
            input.insert("arguments".into(), get(item, "arguments").clone());
            input.insert("status".into(), get(item, "status").clone());
            let error_message = text(&fields_of(get(item, "error")), "message");
            let output = if !error_message.is_empty() {
                error_message
            } else {
                printed(get(&fields_of(get(item, "result")), "content"))
            };
            input.insert("output".into(), Value::String(shortened(&output)));
            Some(input)
        }
        "dynamicToolCall" => {
            input.insert("tool".into(), get(item, "tool").clone());
            input.insert("arguments".into(), get(item, "arguments").clone());
            input.insert(
                "status".into(),
                if get(item, "success") == &Value::Bool(false) {
                    Value::String("failed".into())
                } else {
                    get(item, "status").clone()
                },
            );
            input.insert(
                "output".into(),
                Value::String(shortened(&printed(get(item, "contentItems")))),
            );
            Some(input)
        }
        "webSearch" => {
            let action = fields_of(get(item, "action"));
            let searched = match get(&action, "queries") {
                Value::Array(list) => list.iter().map(text_of).collect::<Vec<_>>().join(", "),
                _ => String::new(),
            };
            let url = text(&action, "url");
            let query = text(&action, "query");
            let value = if !url.is_empty() {
                Value::String(url)
            } else if !query.is_empty() {
                Value::String(query)
            } else if !searched.is_empty() {
                Value::String(searched)
            } else {
                get(item, "query").clone()
            };
            input.insert("query".into(), value);
            Some(input)
        }
        "imageView" => {
            input.insert("path".into(), get(item, "path").clone());
            Some(input)
        }
        "imageGeneration" => {
            input.insert("prompt".into(), get(item, "revisedPrompt").clone());
            input.insert("path".into(), get(item, "savedPath").clone());
            input.insert("status".into(), get(item, "status").clone());
            Some(input)
        }
        "collabAgentToolCall" => {
            input.insert("tool".into(), get(item, "tool").clone());
            input.insert("prompt".into(), get(item, "prompt").clone());
            input.insert("status".into(), get(item, "status").clone());
            Some(input)
        }
        "subAgentActivity" => {
            input.insert("kind".into(), get(item, "kind").clone());
            input.insert("agent".into(), get(item, "agentThreadId").clone());
            input.insert("path".into(), get(item, "agentPath").clone());
            Some(input)
        }
        "sleep" => {
            let seconds = match number(get(item, "durationMs")) {
                Some(duration) => json!(duration / 1_000.0),
                None => Value::String("NaN".to_string()),
            };
            input.insert("seconds".into(), seconds);
            Some(input)
        }
        "todoList" => {
            input.insert("steps".into(), get(item, "steps").clone());
            Some(input)
        }
        _ => None,
    }
}

/// When a call began and was done; a command by how long it ran.
fn item_times(item: &Fields) -> (Option<f64>, Option<f64>) {
    let Some(started) = number(get(item, "startedAtMs")) else {
        return (None, None);
    };
    let kind = text(item, "type");
    let status = text(item, "status");
    if kind == "fileChange" || status == "declined" {
        return (None, None);
    }
    let Some(completed) = number(get(item, "completedAtMs")) else {
        return (Some(started), None);
    };
    let began = match number(get(item, "durationMs")) {
        Some(duration) => completed - duration,
        None => started,
    };
    (Some(began), Some(completed))
}

/// A picture an item has: in a `data:` address, or in a file at a moment.
#[derive(Clone, Debug, PartialEq)]
pub enum CodexPicture {
    Uri { uri: String },
    File { path: String, at: f64 },
}

/// The pictures an item gave back, once it is done.
pub fn codex_pictures(item: &Fields) -> Vec<CodexPicture> {
    match text(item, "type").as_str() {
        "mcpToolCall" => list_of(get(&fields_of(get(item, "result")), "content"))
            .into_iter()
            .filter(|part| text(part, "type") == "image")
            .map(|part| CodexPicture::Uri {
                uri: format!(
                    "data:{};base64,{}",
                    text(&part, "mimeType"),
                    text(&part, "data")
                ),
            })
            .collect(),
        "dynamicToolCall" => list_of(get(item, "contentItems"))
            .into_iter()
            .filter(|part| text(part, "type") == "inputImage")
            .map(|part| CodexPicture::Uri {
                uri: text(&part, "imageUrl"),
            })
            .collect(),
        "imageView" => picture_file(get(item, "path"), get(item, "completedAtMs")),
        "imageGeneration" => {
            let data = text(item, "result");
            if data.is_empty() {
                picture_file(get(item, "savedPath"), get(item, "completedAtMs"))
            } else {
                vec![CodexPicture::Uri {
                    uri: format!("data:image/png;base64,{data}"),
                }]
            }
        }
        _ => Vec::new(),
    }
}

fn picture_file(path: &Value, at: &Value) -> Vec<CodexPicture> {
    let path = text_of(path);
    if path.is_empty() {
        return Vec::new();
    }
    match number(at) {
        Some(at) => vec![CodexPicture::File { path, at }],
        None => Vec::new(),
    }
}

/// The rows an item of a turn makes, by the id that `turn` gives them.
pub fn codex_rows(
    turn: &str,
    value: &Value,
    told: CodexItemTold,
    rewinds: bool,
) -> Vec<ChatViewRow> {
    let item = fields_of(value);
    let id = format!("{turn}/{}", text(&item, "id"));
    let done = told != CodexItemTold::Started;
    match text(&item, "type").as_str() {
        "userMessage" => {
            return if done {
                vec![message_row(&id, &item, rewinds)]
            } else {
                Vec::new()
            }
        }
        "agentMessage" => {
            return if done {
                vec![base_row(id, RowRole::Assistant, text(&item, "text"))]
            } else {
                Vec::new()
            }
        }
        "plan" => {
            return if done {
                vec![codex_plan_row(&id, &text(&item, "text"))]
            } else {
                Vec::new()
            }
        }
        "reasoning" => {
            if !done {
                return Vec::new();
            }
            let (began, ended) = item_times(&item);
            return codex_thoughts(&item)
                .into_iter()
                .enumerate()
                .map(|(part, thought)| {
                    let mut row = base_row(codex_thought_row(&id, part), RowRole::Thought, thought);
                    // The first took as long as all of them.
                    if part == 0 {
                        row.began = began;
                        row.ended = ended;
                    }
                    row
                })
                .collect();
        }
        "contextCompaction" => {
            return if done {
                vec![base_row(id, RowRole::Compacted, String::new())]
            } else {
                Vec::new()
            }
        }
        "enteredReviewMode" => {
            let text = format!("Code review started: {}", text(&item, "review"));
            return if done {
                vec![base_row(id, RowRole::Notice, text)]
            } else {
                Vec::new()
            };
        }
        "commandExecution" if text(&item, "source") == "userShell" => {
            let command = format!("! {}", codex_script(&text(&item, "command")));
            let output = shortened(&text(&item, "aggregatedOutput"));
            let mut rows = Vec::new();
            if told != CodexItemTold::Done {
                rows.push(base_row(id.clone(), RowRole::User, command));
            }
            if done && !output.trim().is_empty() {
                rows.push(base_row(
                    format!("{id}/output"),
                    RowRole::Output,
                    output,
                ));
            }
            return rows;
        }
        _ => {}
    }
    let Some(mut input) = call_of(&item) else {
        return Vec::new();
    };
    let pictures = codex_pictures(&item).len();
    if pictures > 0 {
        input.insert("pictures".into(), json!(pictures));
    }
    let (began, ended) = item_times(&item);
    let use_ = ToolUse {
        id: id.clone(),
        name: text(&item, "type"),
        input: Value::Object(input),
        began,
        ended,
    };
    let row_id = if told == CodexItemTold::Done {
        format!("{id}/done")
    } else {
        id
    };
    let mut row = base_row(row_id, RowRole::Assistant, String::new());
    row.uses = Some(vec![use_]);
    vec![row]
}

/// The turn a row is of.
pub fn codex_turn_of(row: &str) -> String {
    row.split('/').next().unwrap_or("").to_string()
}

/// The rows of turns that are over, the first first.
pub fn codex_conversation_rows(turns: &[Fields], rewinds: bool) -> Vec<ChatViewRow> {
    let mut rows = Vec::new();
    for (index, turn) in turns.iter().enumerate() {
        let items = list_of(get(turn, "items"));
        let first = items.first();
        let next_first = turns
            .get(index + 1)
            .and_then(|next| list_of(get(next, "items")).into_iter().next());
        // A review is two turns: one that is what its reviewer is asked and never ends, and its own.
        let asks_reviewer =
            first.is_some_and(|first| text(first, "type") == "userMessage") && items.len() == 1;
        let next_is_review =
            next_first.is_some_and(|next| text(&next, "type") == "enteredReviewMode");
        if asks_reviewer && next_is_review {
            continue;
        }
        rows.extend(turn_rows(turn, rewinds));
    }
    rows
}

/// The rows of a whole turn, in the order things began in it.
fn turn_rows(fields: &Fields, rewinds: bool) -> Vec<ChatViewRow> {
    let turn = text(fields, "id");
    let items = list_of(get(fields, "items"));
    let message_index = items
        .iter()
        .position(|item| text(item, "type") == "userMessage");
    let mut last = 0.0;
    let mut began: Vec<(usize, &Fields, f64)> = Vec::with_capacity(items.len());
    for (index, item) in items.iter().enumerate() {
        if let Some(at) = number(get(item, "startedAtMs")) {
            last = at;
        }
        began.push((index, item, last));
    }
    began.sort_by(|a, b| a.2.partial_cmp(&b.2).unwrap_or(std::cmp::Ordering::Equal));
    let mut rows = Vec::new();
    for (index, item, _) in began {
        let is_message = message_index == Some(index);
        rows.extend(codex_rows(
            &turn,
            &Value::Object(item.clone()),
            CodexItemTold::Whole,
            rewinds && is_message,
        ));
    }
    rows.extend(codex_end_rows(&turn, get(fields, "status"), get(fields, "error")));
    rows
}

/// The rows that tell how a turn ended, where it did not just come to its end.
pub fn codex_end_rows(turn: &str, status: &Value, error: &Value) -> Vec<ChatViewRow> {
    let id = format!("{turn}/end");
    if status.as_str() == Some("interrupted") {
        return vec![base_row(id, RowRole::Stopped, String::new())];
    }
    let message = text(&fields_of(error), "message");
    if status.as_str() != Some("failed") || message.is_empty() {
        return Vec::new();
    }
    let mut row = base_row(id, RowRole::Notice, message);
    row.level = Some(NoticeLevel::Error);
    vec![row]
}

/// What Codex warns of: its first line, and what it says besides.
pub fn codex_warning(message: &Value, details: &Value) -> Notice {
    let all: Vec<String> = [message, details]
        .into_iter()
        .map(|part| text_of(part).trim().to_string())
        .filter(|part| !part.is_empty())
        .collect();
    let joined = all.join("\n");
    let mut lines_iter = joined.split('\n');
    let text = lines_iter.next().unwrap_or("").to_string();
    let lines: Vec<&str> = lines_iter.collect();
    let by = lines
        .iter()
        .filter(|line| !line.trim().is_empty())
        .filter_map(|line| line.chars().position(|ch| !ch.is_whitespace()))
        .min();
    let detail: String = lines
        .iter()
        .map(|line| {
            let cut = match by {
                Some(index) => line.chars().skip(index).collect::<String>(),
                None => String::new(),
            };
            format!("\n{cut}")
        })
        .collect();
    Notice {
        level: NoticeLevel::Warning,
        text,
        detail,
    }
}

/// What went wrong with a hook that ran; `None` for one that went well.
pub fn codex_hook_notice(run: &Value) -> Option<Notice> {
    let fields = fields_of(run);
    let end = match text(&fields, "status").as_str() {
        "failed" => "Hook failed",
        "blocked" => "Blocked by hook",
        "stopped" => "Hook stopped",
        _ => return None,
    };
    // What it gives the agent to know is not for the user.
    let said: Vec<String> = list_of(get(&fields, "entries"))
        .into_iter()
        .filter(|entry| text(entry, "kind") != "context")
        .map(|entry| match entry.get("text") {
            None | Some(Value::Null) => String::new(),
            Some(value) => js_string_of(value),
        })
        .collect();
    let mut notice = codex_warning(
        &Value::String(end.to_string()),
        &Value::String(said.join("\n")),
    );
    notice.level = NoticeLevel::Error;
    Some(notice)
}

/// The reader of Codex's rows as `codex_items` gives it to `items_of`.
struct CodexReader<'a> {
    busy: bool,
    ended: &'a [Value],
    approved: &'a HashMap<String, String>,
    approvals: &'a HashSet<String>,
}

impl RowReader for CodexReader<'_> {
    fn message(&self, id: &str, text: &str) -> Option<ChatViewItem> {
        if self.approvals.contains(id) {
            None
        } else {
            Some(ChatViewItem::Message {
                id: id.to_string(),
                text: text.to_string(),
                at: None,
                rewinds: None,
            })
        }
    }

    fn calls(&self, use_: &ToolUse, _result: Option<&ToolResult>) -> Vec<ToolCall> {
        calls_of(
            &use_.id,
            &use_.name,
            &fields_of(&use_.input),
            self.busy,
            self.ended,
        )
    }

    fn plan(&self, use_: &ToolUse, _result: Option<&ToolResult>) -> Option<PlanCall> {
        if use_.name != "plan" {
            return None;
        }
        let input = fields_of(&use_.input);
        Some(PlanCall {
            text: text(&input, "plan"),
            approved: self.approved.contains_key(&use_.id),
            mode: None,
        })
    }
}

/// The conversation of `rows`: what the user and Codex wrote, and the tool calls in between.
pub fn codex_items(rows: &[ChatViewRow], busy: bool) -> Vec<ChatViewItem> {
    let mut ended: Vec<Value> = Vec::new();
    for row in rows {
        for use_ in row.uses.iter().flatten() {
            if use_.name != "subAgentActivity" {
                continue;
            }
            let input = fields_of(&use_.input);
            let agent = get(&input, "agent").clone();
            if has_agent_ended(get(&input, "kind")) {
                if !ended.contains(&agent) {
                    ended.push(agent);
                }
            } else {
                ended.retain(|each| each != &agent);
            }
        }
    }
    let approved = approved_plans(rows);
    let approvals: HashSet<String> = approved.values().cloned().collect();
    let reader = CodexReader {
        busy,
        ended: &ended,
        approved: &approved,
        approvals: &approvals,
    };
    items_of(rows, &reader)
}

/// Whether a subagent came to its end by an activity of its of this kind.
pub fn has_agent_ended(kind: &Value) -> bool {
    matches!(kind.as_str(), Some("completed" | "interrupted"))
}

/// How a call is doing, by Codex's word for it.
fn status_of(status: &Value, busy: bool) -> ToolStatus {
    if status.as_str() == Some("inProgress") {
        return if busy {
            ToolStatus::Running
        } else {
            ToolStatus::Done
        };
    }
    if matches!(status.as_str(), Some("failed" | "declined")) {
        ToolStatus::Failed
    } else {
        ToolStatus::Done
    }
}

fn call_base(
    id: &str,
    name: &str,
    subject: &str,
    status: ToolStatus,
    pictures: Option<i64>,
) -> ToolCall {
    ToolCall {
        id: id.to_string(),
        name: name.to_string(),
        subject: first_line(subject),
        file: None,
        lines: None,
        status,
        writing: false,
        parts: Vec::new(),
        changes: None,
        pictures,
        began: None,
        ended: None,
    }
}

/// What a call shows as, if as anything.
fn calls_of(
    id: &str,
    kind: &str,
    input: &Fields,
    busy: bool,
    ended: &[Value],
) -> Vec<ToolCall> {
    let status = status_of(get(input, "status"), busy);
    let pictures = pictured(get(input, "pictures"));
    match kind {
        "commandExecution" => {
            let script = text(input, "script");
            let mut call = call_base(id, "Shell", &script, status, pictures);
            let hint = gist(&list_of(get(input, "actions")));
            if let Some(name) = hint.name {
                call.name = name;
            }
            if let Some(subject) = hint.subject {
                call.subject = subject;
            }
            if let Some(file) = hint.file {
                call.file = Some(file);
            }
            let exit = number(get(input, "exit"))
                .filter(|value| value.fract() == 0.0)
                .map(|value| value as i64);
            let mut fields = Map::new();
            fields.insert("command".into(), Value::String(script));
            call.parts = command_parts(
                &fields,
                ShellLanguage::Sh,
                get(input, "output"),
                status == ToolStatus::Failed,
                exit,
            );
            vec![call]
        }
        "fileChange" => {
            let changes = changes_in(get(input, "changes"))
                .iter()
                .map(|change| change_call(id, change, status))
                .collect();
            call_of_changes(id, changes, Vec::new())
        }
        "mcpToolCall" | "dynamicToolCall" => {
            let given = fields_of(get(input, "arguments"));
            let server = text(input, "server");
            let tool = text(input, "tool");
            let name = if server.is_empty() {
                tool
            } else {
                format!("{server}: {tool}")
            };
            let subject = subject_of(&given);
            let mut call = call_base(id, &name, &subject, status, pictures);
            if !given.is_empty() {
                call.parts.push(input_part(&given));
            }
            call.parts
                .extend(output_parts(get(input, "output"), status == ToolStatus::Failed));
            vec![call]
        }
        "webSearch" => vec![call_base(
            id,
            "Web search",
            &text(input, "query"),
            status,
            pictures,
        )],
        "imageView" => {
            let path = text(input, "path");
            let mut call = call_base(id, "View image", &path, status, pictures);
            call.file = Some(path);
            vec![call]
        }
        "imageGeneration" => {
            let path = text(input, "path");
            let parts = if path.is_empty() {
                Vec::new()
            } else {
                vec![ToolPart::Output {
                    text: path,
                    failed: false,
                    exit: None,
                }]
            };
            let mut call = call_base(id, "Generate image", &text(input, "prompt"), status, pictures);
            call.parts = parts;
            vec![call]
        }
        "collabAgentToolCall" => {
            let prompt = text(input, "prompt");
            let parts = if prompt.is_empty() {
                Vec::new()
            } else {
                vec![ToolPart::Prose {
                    text: prompt.clone(),
                }]
            };
            let subject = if prompt.is_empty() {
                text(input, "tool")
            } else {
                prompt
            };
            let mut call = call_base(id, "Agent", &subject, status, pictures);
            call.parts = parts;
            vec![call]
        }
        "subAgentActivity" => {
            let activity = text(input, "kind");
            if activity != "started" && activity != "interacted" {
                return Vec::new();
            }
            let agent = get(input, "agent");
            let call_status = if busy && !ended.iter().any(|each| each == agent) {
                ToolStatus::Running
            } else {
                ToolStatus::Done
            };
            let subject = codex_agent_name(get(input, "path")).unwrap_or_default();
            vec![call_base(id, "Agent", &subject, call_status, pictures)]
        }
        "sleep" => vec![call_base(
            id,
            "Wait",
            &format!("{} s", js_string_of(get(input, "seconds"))),
            status,
            pictures,
        )],
        "todoList" => {
            let todos = list_of(get(input, "steps"))
                .into_iter()
                .map(|each| todo_of(get(&each, "step"), get(&each, "status")))
                .collect();
            let (subject, parts) = todo_list(todos);
            let mut call = call_base(id, "Plan", "", status, pictures);
            call.subject = subject;
            call.parts = parts;
            vec![call]
        }
        _ => Vec::new(),
    }
}

/// The fields a gist of a command's actions overrides in its call.
#[derive(Default)]
struct Gist {
    name: Option<String>,
    subject: Option<String>,
    file: Option<String>,
}

/// What a command that only looks at files looks for, as Codex tells it.
fn gist(actions: &[Fields]) -> Gist {
    let empty = Gist::default();
    let Some(first) = actions.first() else {
        return empty;
    };
    let first_type = get(first, "type");
    if actions.iter().any(|action| get(action, "type") != first_type) {
        return empty;
    }
    let all = |key: &str| -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for action in actions {
            let value = text(action, key);
            if !value.is_empty() && !out.contains(&value) {
                out.push(value);
            }
        }
        out
    };
    match text_of(first_type).as_str() {
        "read" => {
            let paths = all("path");
            if paths.len() == 1 {
                let path = paths[0].clone();
                Gist {
                    name: Some("Read".into()),
                    subject: Some(path.clone()),
                    file: Some(path),
                }
            } else {
                Gist {
                    name: Some("Read".into()),
                    subject: Some(all("name").join(", ")),
                    file: None,
                }
            }
        }
        "search" => {
            let sought = all("query").join(", ");
            if sought.is_empty() {
                empty
            } else {
                Gist {
                    name: Some("Search".into()),
                    subject: Some(first_line(&sought)),
                    file: None,
                }
            }
        }
        "listFiles" => Gist {
            name: Some("List".into()),
            subject: Some(all("path").join(", ")),
            file: None,
        },
        _ => empty,
    }
}

/// A subagent's name: the last of the path that says whose it is.
pub fn codex_agent_name(path: &Value) -> Option<String> {
    let text = text_of(path);
    let last = text.split('/').next_back().unwrap_or("");
    if last.is_empty() {
        None
    } else {
        Some(last.to_string())
    }
}

/// A request of Codex's app server that waits for the user, by what it is about.
fn ask_tool(method: &str) -> Option<&'static str> {
    match method {
        "item/commandExecution/requestApproval" => Some("commandExecution"),
        "item/fileChange/requestApproval" => Some("fileChange"),
        "item/tool/requestUserInput" => Some("questions"),
        "mcpServer/elicitation/request" => Some("mcpToolCall"),
        _ => None,
    }
}

/// Whether a request of Codex's app server waits for the user.
pub fn asks_user(method: &str) -> bool {
    ask_tool(method).is_some() || method == "item/permissions/requestApproval"
}

/// What Codex's app server asks, without its id or agent: what the phone adds.
#[derive(Clone, Debug, PartialEq)]
pub struct CodexAsk {
    pub tool: String,
    pub input: Fields,
    pub suggestions: Vec<Value>,
}

/// What a request of Codex's app server asks, for a chat view to answer.
pub fn codex_ask(
    method: &str,
    value: &Value,
    changes: &Value,
    folder: &str,
) -> Option<CodexAsk> {
    let params = fields_of(value);
    let tool = ask_tool(method)?;
    match tool {
        "commandExecution" => {
            let cwd = text(&params, "cwd");
            let mut more = Map::new();
            if !cwd.is_empty() && cwd != folder {
                more.insert("cwd".into(), Value::String(cwd));
            }
            if let Some(permissions) = params.get("additionalPermissions") {
                if !permissions.is_null() {
                    more.insert("permissions".into(), permissions.clone());
                }
            }
            let mut input = Map::new();
            input.insert(
                "script".into(),
                Value::String(codex_script(&text(&params, "command"))),
            );
            input.insert("reason".into(), Value::String(text(&params, "reason")));
            input.insert(
                "host".into(),
                Value::String(text(
                    &fields_of(get(&params, "networkApprovalContext")),
                    "host",
                )),
            );
            input.insert("more".into(), Value::Object(more));
            let decisions: Vec<Value> = match params.get("availableDecisions") {
                Some(Value::Array(list)) => list.clone(),
                _ => Vec::new(),
            };
            let lasting = decisions
                .iter()
                .find(|decision| lasting_of(decision, &input).is_some());
            Some(CodexAsk {
                tool: tool.to_string(),
                input,
                suggestions: lasting.into_iter().cloned().collect(),
            })
        }
        "fileChange" => {
            let changed = changes_of(changes);
            // Not one that cannot say what it is about.
            if changed.is_empty() {
                return None;
            }
            let mut input = Map::new();
            input.insert("changes".into(), file_changes_json(&changed));
            input.insert("reason".into(), Value::String(text(&params, "reason")));
            input.insert(
                "root".into(),
                Value::String(text(&params, "grantRoot")),
            );
            Some(CodexAsk {
                tool: tool.to_string(),
                input,
                suggestions: vec![json!("acceptForSession")],
            })
        }
        "mcpToolCall" => {
            let about = fields_of(get(&params, "_meta"));
            if text(&about, "codex_approval_kind") != "mcp_tool_call" {
                return None;
            }
            let lasts = matches!(get(&about, "persist"), Value::Array(list) if list.iter().any(|each| each.as_str() == Some("session")));
            let mut input = Map::new();
            for (key, source) in [
                ("server", get(&params, "serverName")),
                ("tool", get(&about, "tool_name")),
                ("arguments", get(&about, "tool_params")),
            ] {
                if !source.is_null() {
                    input.insert(key.into(), source.clone());
                }
            }
            Some(CodexAsk {
                tool: tool.to_string(),
                input,
                suggestions: if lasts {
                    vec![json!("session")]
                } else {
                    Vec::new()
                },
            })
        }
        "questions" => {
            let questions = list_of(get(&params, "questions"));
            if questions.is_empty()
                || questions
                    .iter()
                    .any(|question| get(question, "isSecret") == &Value::Bool(true))
            {
                return None;
            }
            let mut input = Map::new();
            input.insert(
                "questions".into(),
                Value::Array(questions.into_iter().map(Value::Object).collect()),
            );
            Some(CodexAsk {
                tool: tool.to_string(),
                input,
                suggestions: Vec::new(),
            })
        }
        _ => None,
    }
}

/// What a decision on a command allows from now on.
fn lasting_of(decision: &Value, input: &Fields) -> Option<AlwaysAllowed> {
    if decision.as_str() == Some("acceptForSession") {
        let host = text(input, "host");
        let script = text(input, "script");
        let that = if host.is_empty() { script } else { host };
        return if that.is_empty() {
            None
        } else {
            Some(AlwaysAllowed::These {
                these: vec![that],
                session: true,
            })
        };
    }
    let fields = fields_of(decision);
    let amendment = fields_of(get(&fields, "acceptWithExecpolicyAmendment"));
    if let Value::Array(words) = get(&amendment, "execpolicy_amendment") {
        if !words.is_empty() {
            // Every command that starts so.
            let start = words.iter().map(text_of).collect::<Vec<_>>().join(" ");
            return if start.contains('\n') {
                None
            } else {
                Some(AlwaysAllowed::These {
                    these: vec![format!("{start} *")],
                    session: false,
                })
            };
        }
    }
    let rule = fields_of(get(
        &fields_of(get(&fields, "applyNetworkPolicyAmendment")),
        "network_policy_amendment",
    ));
    if text(&rule, "action") == "allow" {
        Some(AlwaysAllowed::These {
            these: vec![text(&rule, "host")],
            session: false,
        })
    } else {
        None
    }
}

/// What Codex asks, as the chat view shows it.
pub fn codex_ask_card(ask: &ChatViewAsk) -> AskCard {
    let lasting = ask.suggestions.first();
    let reason = text(&ask.input, "reason");
    match ask.tool.as_str() {
        "plan" => AskCard::Plan {
            plan: None,
            modes: Vec::new(),
            edited: None,
            edits: false,
            stops: false,
            takes_words: false,
        },
        "questions" => {
            let questions = list_of(get(&ask.input, "questions"))
                .into_iter()
                .map(|entry| AskedQuestion {
                    question: text(&entry, "question"),
                    header: text(&entry, "header"),
                    options: list_of(get(&entry, "options"))
                        .into_iter()
                        .map(|option| QuestionOption {
                            label: text(&option, "label"),
                            description: text(&option, "description"),
                            preview: None,
                        })
                        .collect(),
                    several: false,
                    current: None,
                })
                .collect();
            AskCard::Questions {
                questions,
                // Those it asks while it goes on are answered in a message.
                passes: ask.input.contains_key("item"),
            }
        }
        "commandExecution" => {
            let script = text(&ask.input, "script");
            let host = text(&ask.input, "host");
            let more = fields_of(get(&ask.input, "more"));
            let about = if host.is_empty() {
                script.clone()
            } else {
                host.clone()
            };
            let mut parts = Vec::new();
            if !reason.is_empty() {
                parts.push(ToolPart::Prose {
                    text: reason.clone(),
                });
            }
            let mut command = Map::new();
            command.insert("command".into(), Value::String(script));
            parts.extend(command_parts(
                &command,
                ShellLanguage::Sh,
                &Value::String(String::new()),
                false,
                None,
            ));
            if !more.is_empty() {
                parts.push(input_part(&more));
            }
            let call = ToolCall {
                id: ask.id.to_string(),
                name: if host.is_empty() {
                    "Shell".to_string()
                } else {
                    "Network".to_string()
                },
                subject: first_line(&about),
                file: None,
                lines: None,
                status: ToolStatus::Done,
                writing: false,
                parts,
                changes: None,
                pictures: None,
                began: None,
                ended: None,
            };
            let always = lasting.and_then(|decision| lasting_of(decision, &ask.input));
            AskCard::Approval {
                calls: vec![call],
                always,
            }
        }
        "fileChange" => {
            let mut calls: Vec<ToolCall> =
                calls_of(&ask.id.to_string(), "fileChange", &ask.input, false, &[])
                    .iter()
                    .flat_map(per_file)
                    .collect();
            let root = text(&ask.input, "root");
            let mut said: Vec<ToolPart> = Vec::new();
            if !reason.is_empty() {
                said.push(ToolPart::Prose { text: reason });
            }
            // Codex may write anywhere in it once it is allowed.
            if !root.is_empty() {
                let mut given = Map::new();
                given.insert("root".into(), Value::String(root));
                said.push(input_part(&given));
            }
            if let Some(first) = calls.first_mut() {
                let mut parts = said;
                parts.append(&mut first.parts);
                first.parts = parts;
            }
            let mut files: Vec<String> = Vec::new();
            for change in changes_in(get(&ask.input, "changes")) {
                if !files.contains(&change.path) {
                    files.push(change.path);
                }
            }
            let always = AlwaysAllowed::Files { files };
            AskCard::Approval {
                calls,
                always: lasting.map(|_| always),
            }
        }
        _ => {
            let calls = calls_of(&ask.id.to_string(), &ask.tool, &ask.input, false, &[]);
            let these: Vec<String> = calls.iter().map(|call| call.name.clone()).collect();
            let always = AlwaysAllowed::These {
                these,
                session: true,
            };
            AskCard::Approval {
                calls,
                always: lasting.map(|_| always),
            }
        }
    }
}

fn coalesce_string(value: Option<&Value>) -> String {
    match value {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(text)) => text.clone(),
        Some(other) => js_string_of(other),
    }
}

/// What Codex's app server is answered to a request of its own.
pub fn codex_reply(ask: &ChatViewAsk, answer: &ChatViewAnswer) -> Value {
    let lasting: Option<&Value> = if answer.allow && answer.always == Some(true) {
        ask.suggestions.first()
    } else {
        None
    };
    match ask.tool.as_str() {
        "questions" => {
            if !answer.allow {
                return Value::Null;
            }
            let mut replies = Map::new();
            for entry in list_of(get(&ask.input, "questions")) {
                let entry_id = text(&entry, "id");
                let question = text(&entry, "question");
                let given = coalesce_string(answer.answers.as_ref().and_then(|map| map.get(&question)));
                let offered = list_of(get(&entry, "options"))
                    .iter()
                    .any(|option| option.get("label") == Some(&Value::String(given.clone())));
                let said = if offered {
                    given.clone()
                } else {
                    format!("user_note: {given}")
                };
                let answers = if given.is_empty() {
                    Vec::new()
                } else {
                    vec![Value::String(said)]
                };
                replies.insert(entry_id, json!({ "answers": answers }));
            }
            json!({ "answers": replies })
        }
        "mcpToolCall" => {
            let meta = match lasting {
                Some(value) => json!({ "persist": value }),
                None => Value::Null,
            };
            let action = if answer.allow { "accept" } else { "cancel" };
            json!({
                "action": action,
                "content": Value::Null,
                "_meta": meta,
            })
        }
        _ => {
            let decision = if answer.allow {
                lasting.cloned().unwrap_or_else(|| Value::String("accept".into()))
            } else {
                Value::String("cancel".into())
            };
            json!({ "decision": decision })
        }
    }
}

/// The questions Codex asks while it goes on, which it takes the answers to as a message.
pub fn codex_questions(value: &Value) -> Option<CodexAsk> {
    let item = fields_of(value);
    let questions: Vec<Value> = list_of(get(&item, "questions"))
        .into_iter()
        .map(|entry| {
            let options: Vec<Value> = match entry.get("options") {
                Some(Value::Array(list)) => list
                    .iter()
                    .map(|label| json!({ "label": text_of(label), "description": "" }))
                    .collect(),
                _ => Vec::new(),
            };
            json!({
                "question": text(&entry, "title"),
                "header": "",
                "options": options,
            })
        })
        .collect();
    if text(&item, "type") != "agentMessage" || questions.is_empty() {
        return None;
    }
    let mut input = Map::new();
    if let Some(id) = item.get("id") {
        input.insert("item".into(), id.clone());
    }
    input.insert("questions".into(), Value::Array(questions));
    Some(CodexAsk {
        tool: "questions".into(),
        input,
        suggestions: Vec::new(),
    })
}

/// The message that answers questions Codex asked while it went on.
pub fn codex_answers(ask: &ChatViewAsk, answers: &HashMap<String, String>) -> String {
    let item = ask.input.get("item").cloned().unwrap_or(Value::Null);
    let replies: Vec<Value> = list_of(get(&ask.input, "questions"))
        .into_iter()
        .enumerate()
        .map(|(index, entry)| {
            let question = entry.get("question").cloned().unwrap_or(Value::Null);
            let given = answers
                .get(&text_of(&question))
                .cloned()
                .unwrap_or_default();
            let item_id = json!(["request_user_input_async", item.clone(), index]);
            let item_id = serde_json::to_string(&item_id).unwrap_or_default();
            json!({
                "answer": given,
                "question": question,
                "questionItemId": item_id,
            })
        })
        .collect();
    let body = serde_json::to_string(&Value::Array(replies)).unwrap_or_default();
    format!("<{ANSWERS}>\n{body}\n</{ANSWERS}>")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn f(value: Value) -> Fields {
        fields_of(&value)
    }

    fn turn(id: &str, items: Vec<Value>, extra: Value) -> Fields {
        let mut map = Map::new();
        map.insert("id".into(), json!(id));
        map.insert("status".into(), json!("completed"));
        map.insert("items".into(), Value::Array(items));
        if let Value::Object(more) = extra {
            for (key, value) in more {
                map.insert(key, value);
            }
        }
        map
    }

    fn user(text: &str, more: Option<Value>) -> Value {
        let mut content = vec![json!({ "type": "text", "text": text })];
        if let Some(Value::Object(fields)) = more {
            content.push(Value::Object(fields));
        }
        json!({ "type": "userMessage", "id": "m", "content": content })
    }

    fn wrote(text: &str, more: Value) -> Value {
        let mut value = json!({ "type": "agentMessage", "id": "w", "text": text });
        if let Value::Object(fields) = more {
            for (key, field) in fields {
                value[key] = field;
            }
        }
        value
    }

    fn ran(command: &str, more: Value) -> Value {
        let mut value = json!({
            "type": "commandExecution",
            "id": "c",
            "command": command,
            "status": "completed",
            "aggregatedOutput": "",
            "commandActions": [],
        });
        if let Value::Object(fields) = more {
            for (key, field) in fields {
                value[key] = field;
            }
        }
        value
    }

    fn shown_of(turns: &[Fields]) -> Vec<String> {
        shown(&codex_items(&codex_conversation_rows(turns, false), false))
    }

    fn shown(items: &[ChatViewItem]) -> Vec<String> {
        items
            .iter()
            .map(|item| match item {
                ChatViewItem::Calls { calls, .. } => calls
                    .iter()
                    .map(|call| format!("{} {}", call.name, call.subject))
                    .collect::<Vec<_>>()
                    .join("\n"),
                ChatViewItem::Notice { level, text, .. } => format!(
                    "{}: {}",
                    if *level == NoticeLevel::Error {
                        "error"
                    } else {
                        "warning"
                    },
                    text
                ),
                ChatViewItem::Questions { answers, .. } => format!(
                    "asked: {}",
                    answers
                        .as_ref()
                        .map(|answers| answers.join(","))
                        .unwrap_or_default()
                ),
                ChatViewItem::Stopped { .. } => "stopped".into(),
                ChatViewItem::Compacted { .. } => "compacted".into(),
                ChatViewItem::Ended { .. } => "ended".into(),
                ChatViewItem::Message { text, .. }
                | ChatViewItem::Prose { text, .. }
                | ChatViewItem::Note { text, .. }
                | ChatViewItem::Output { text, .. }
                | ChatViewItem::Plan { text, .. }
                | ChatViewItem::Thought { text, .. }
                | ChatViewItem::Background { text, .. } => text.clone(),
            })
            .collect()
    }

    fn calls_in(items: &[Value], busy: bool) -> Vec<ToolCall> {
        let rows: Vec<ChatViewRow> = items
            .iter()
            .flat_map(|item| codex_rows("u1", item, CodexItemTold::Whole, false))
            .collect();
        codex_items(&rows, busy)
            .into_iter()
            .flat_map(|shown| match shown {
                ChatViewItem::Calls { calls, .. } => calls,
                _ => Vec::new(),
            })
            .collect()
    }

    fn calls_of(item: &Value, busy: bool) -> Vec<ToolCall> {
        calls_in(std::slice::from_ref(item), busy)
    }

    fn ask_of(ask: &CodexAsk) -> ChatViewAsk {
        ChatViewAsk {
            id: 7,
            tool: ask.tool.clone(),
            input: ask.input.clone(),
            agent: None,
            suggestions: ask.suggestions.clone(),
            skips: None,
            edited: None,
        }
    }

    #[test]
    fn takes_a_command_out_of_the_shell_codex_runs_it_in() {
        assert_eq!(
            codex_script("/bin/zsh -lc 'echo \"it'\\''s\"; ls'"),
            "echo \"it's\"; ls"
        );
        assert_eq!(
            codex_script("/bin/bash -c \"echo \\\"$HOME\\\" a\\ b\""),
            "echo \"$HOME\" a\\ b"
        );
        assert_eq!(codex_script("bash -lc npm\\ test"), "npm test");
        for command in ["npm test", "/bin/zsh -lc 'ls' name", "python -c 1"] {
            assert_eq!(codex_script(command), command);
        }
    }

    #[test]
    fn conversation_is_what_was_written_thought_and_calls_in_between() {
        let plan = json!({ "type": "plan", "id": "p", "text": "# Plan" });
        let thought = json!({ "type": "reasoning", "id": "r", "summary": ["Hm."] });
        let kept = json!({ "type": "reasoning", "id": "k", "summary": [], "content": [] });
        let items = vec![
            user(
                "Look at it.",
                Some(json!({ "type": "localImage", "path": "/me/a shot.png" })),
            ),
            thought,
            wrote("I look.", json!({})),
            kept,
            ran("ls", json!({})),
            ran("npm test", json!({ "id": "d" })),
            plan,
        ];
        let turns = vec![
            turn("u1", items, json!({})),
            turn("u2", vec![user("Go on.", None)], json!({})),
        ];
        assert_eq!(
            shown_of(&turns),
            vec![
                "Look at it. @\"/me/a shot.png\"",
                "Hm.",
                "I look.",
                "Shell ls\nShell npm test",
                "# Plan",
                "Go on.",
            ]
        );
    }

    #[test]
    fn plan_says_approved_where_codex_is_told_to_implement_it() {
        let planned = turn(
            "u1",
            vec![
                user("Plan it", None),
                json!({ "type": "plan", "id": "p", "text": "# Plan" }),
            ],
            json!({}),
        );
        let check = |text: &str| -> Vec<ChatViewItem> {
            let after = turn(
                "u2",
                vec![
                    user(text, None),
                    wrote("Done.", json!({})),
                ],
                json!({}),
            );
            codex_items(
                &codex_conversation_rows(&[planned.clone(), after], false),
                false,
            )
            .into_iter()
            .skip(1)
            .collect()
        };
        let approved = check("Implement the plan.");
        assert_eq!(
            approved[0],
            ChatViewItem::Plan {
                id: "u1/p".into(),
                text: "# Plan".into(),
                approved: true,
                writing: None,
                mode: None,
            }
        );
        assert_eq!(
            approved[1],
            ChatViewItem::Prose {
                id: "u2/w".into(),
                text: "Done.".into()
            }
        );
        let smaller = check("Smaller steps");
        assert_eq!(
            smaller[0],
            ChatViewItem::Plan {
                id: "u1/p".into(),
                text: "# Plan".into(),
                approved: false,
                writing: None,
                mode: None,
            }
        );
        assert_eq!(
            smaller[1],
            ChatViewItem::Message {
                id: "u2/m".into(),
                text: "Smaller steps".into(),
                at: None,
                rewinds: None,
            }
        );
        let plain_only = codex_items(
            &codex_conversation_rows(&[turn("u1", vec![user("Implement the plan.", None)], json!({}))], false),
            false,
        );
        assert!(matches!(plain_only[0], ChatViewItem::Message { .. }));
    }

    #[test]
    fn thoughts_come_in_parts_with_times_on_the_first() {
        let thought = json!({
            "type": "reasoning",
            "id": "r",
            "content": ["We need"],
            "startedAtMs": 10,
            "completedAtMs": 90,
        });
        let rows = |summary: Value| {
            let mut item = thought.clone();
            item["summary"] = summary;
            codex_rows("u1", &item, CodexItemTold::Whole, false)
        };
        let two = rows(json!(["**One**", "**Two**"]));
        assert_eq!(two.len(), 2);
        assert_eq!(two[0].id, "u1/r/0");
        assert_eq!(two[0].text, "**One**");
        assert_eq!(two[0].began, Some(10.0));
        assert_eq!(two[0].ended, Some(90.0));
        assert_eq!(two[1].id, "u1/r/1");
        assert_eq!(two[1].text, "**Two**");
        assert_eq!(two[1].began, None);
        assert_eq!(two[1].ended, None);
        let fallback = rows(json!([]));
        assert_eq!(fallback[0].text, "We need");
        let started = codex_rows("u1", &thought, CodexItemTold::Started, false);
        assert!(started.is_empty());
    }

    #[test]
    fn things_come_in_the_order_they_began() {
        let items = vec![
            user("first", None),
            wrote("last", json!({ "startedAtMs": 30 })),
            ran("second", json!({ "startedAtMs": 20 })),
            wrote("third", json!({})),
        ];
        let turns = vec![turn("u1", items, json!({}))];
        assert_eq!(
            shown_of(&turns),
            vec!["first", "Shell second", "third", "last"]
        );
    }

    #[test]
    fn messages_have_when_sent_and_whether_codex_can_rewind() {
        let questions = codex_questions(&wrote(
            "",
            json!({ "questions": [{ "title": "Why?" }] }),
        ))
        .unwrap();
        let ask = ask_of(&questions);
        let answer = codex_answers(
            &ask,
            &HashMap::from([("Why?".to_string(), "So".to_string())]),
        );
        let turns = vec![
            turn(
                "u1",
                vec![
                    json!({
                        "type": "userMessage", "id": "m",
                        "content": [{ "type": "text", "text": "Go." }],
                        "startedAtMs": 5,
                    }),
                    wrote("I go.", json!({ "startedAtMs": 6 })),
                    json!({
                        "type": "userMessage", "id": "n",
                        "content": [{ "type": "text", "text": "That way." }],
                        "startedAtMs": 7,
                    }),
                ],
                json!({}),
            ),
            turn("u2", vec![user(&answer, None)], json!({})),
            turn(
                "u3",
                vec![ran("ls", json!({ "source": "userShell" }))],
                json!({}),
            ),
        ];
        let messages: Vec<ChatViewRow> = codex_conversation_rows(&turns, true)
            .into_iter()
            .filter(|row| row.role == RowRole::User)
            .collect();
        assert_eq!(messages[0].text, "Go.");
        assert_eq!(messages[0].at, Some(5.0));
        assert_eq!(messages[0].rewinds, Some(true));
        assert_eq!(messages[1].text, "That way.");
        assert_eq!(messages[1].at, Some(7.0));
        assert_eq!(messages[1].rewinds, None);
        assert_eq!(messages[2].text, "Why?\nSo");
        assert_eq!(messages[2].rewinds, None);
        assert_eq!(messages[3].text, "! ls");
        assert_eq!(messages[3].at, None);
        let turn_ids: Vec<String> = messages.iter().map(|row| codex_turn_of(&row.id)).collect();
        assert_eq!(turn_ids, vec!["u1", "u1", "u2", "u3"]);
        let no_rewind = codex_conversation_rows(&turns, false);
        assert!(no_rewind
            .iter()
            .filter(|row| row.role == RowRole::User)
            .all(|row| row.rewinds.is_none()));
    }

    #[test]
    fn calls_have_when_they_began_and_ended_by_how_long_they_ran() {
        let times = |more: Value| {
            let mut item = ran("ls", json!({}));
            if let Value::Object(fields) = more {
                for (key, value) in fields {
                    item[key] = value;
                }
            }
            let call = calls_of(&item, false).remove(0);
            (call.began, call.ended)
        };
        assert_eq!(times(json!({})), (None, None));
        assert_eq!(
            times(json!({ "startedAtMs": 10, "status": "inProgress" })),
            (Some(10.0), None)
        );
        assert_eq!(
            times(json!({ "startedAtMs": 10, "completedAtMs": 90 })),
            (Some(10.0), Some(90.0))
        );
        assert_eq!(
            times(json!({
                "startedAtMs": 10, "completedAtMs": 90, "durationMs": 20,
            })),
            (Some(70.0), Some(90.0))
        );
        assert_eq!(
            times(json!({
                "startedAtMs": 10, "completedAtMs": 90, "durationMs": null,
                "status": "declined",
            })),
            (None, None)
        );
        let change = json!({
            "type": "fileChange", "id": "f", "status": "completed",
            "changes": [{ "path": "a", "kind": { "type": "add" }, "diff": "x\n" }],
            "startedAtMs": 10, "completedAtMs": 90,
        });
        let call = calls_of(&change, false).remove(0);
        assert_eq!((call.began, call.ended), (None, None));
    }

    #[test]
    fn says_how_a_turn_ended() {
        assert!(codex_end_rows("u1", &json!("completed"), &Value::Null).is_empty());
        let interrupted = vec![turn(
            "u1",
            vec![user("Go.", None)],
            json!({ "status": "interrupted" }),
        )];
        assert_eq!(shown_of(&interrupted), vec!["Go.", "stopped"]);
        let failed = vec![turn(
            "u1",
            vec![user("Go.", None)],
            json!({ "status": "failed", "error": { "message": "The model is overloaded." } }),
        )];
        assert_eq!(
            shown_of(&failed),
            vec!["Go.", "error: The model is overloaded."]
        );
        assert!(codex_end_rows("u1", &json!("failed"), &Value::Null).is_empty());
    }

    #[test]
    fn a_command_of_the_users_own_shows_as_typed_with_its_output() {
        let own = ran(
            "/bin/zsh -lc 'git status'",
            json!({ "source": "userShell", "aggregatedOutput": "clean\n" }),
        );
        let turns = vec![turn("u1", vec![own.clone()], json!({}))];
        assert_eq!(shown_of(&turns), vec!["! git status", "clean"]);
        let started = codex_rows("u1", &own, CodexItemTold::Started, false);
        assert_eq!(started[0].role, RowRole::User);
        let done = codex_rows("u1", &own, CodexItemTold::Done, false);
        assert_eq!(done.len(), 1);
        assert_eq!(done[0].role, RowRole::Output);
        assert_eq!(done[0].text, "clean\n");
    }

    #[test]
    fn shows_compaction_and_review() {
        let compacted = vec![turn(
            "u1",
            vec![json!({ "type": "contextCompaction", "id": "x" })],
            json!({}),
        )];
        assert_eq!(shown_of(&compacted), vec!["compacted"]);
        let asked = turn(
            "u1",
            vec![user("Review the current code changes.", None)],
            json!({ "status": "interrupted" }),
        );
        let review = turn(
            "u2",
            vec![
                json!({ "type": "enteredReviewMode", "id": "e", "review": "current changes" }),
                json!({ "type": "exitedReviewMode", "id": "x", "review": "All is well." }),
                wrote("All is well.", json!({})),
            ],
            json!({}),
        );
        assert_eq!(
            shown_of(&[asked.clone(), review.clone()]),
            vec!["Code review started: current changes", "All is well."]
        );
        assert_eq!(shown_of(&[asked.clone(), asked.clone(), review]).len(), 4);
        assert_eq!(
            shown_of(&[asked]),
            vec!["Review the current code changes.", "stopped"]
        );
    }

    #[test]
    fn answers_to_questions_show_under_each_question() {
        let ask = codex_questions(&wrote(
            "",
            json!({
                "questions": [
                    { "title": "Which color?", "options": ["Red"] },
                    { "title": "Why?" },
                ],
            }),
        ))
        .unwrap();
        let ask = ask_of(&ask);
        let text = codex_answers(
            &ask,
            &HashMap::from([
                ("Which color?".to_string(), "Blue".to_string()),
                ("Why?".to_string(), "So".to_string()),
            ]),
        );
        let turns = vec![turn("u1", vec![user(&text, None)], json!({}))];
        assert_eq!(shown_of(&turns), vec!["Which color?\nBlue\n\nWhy?\nSo"]);
        let broken = "<send_user_message_question_reply>Blue</send_user_message_question_reply>";
        let turns = vec![turn("u1", vec![user(broken, None)], json!({}))];
        assert_eq!(shown_of(&turns), vec!["Blue"]);
    }

    #[test]
    fn calls_of_a_command_show_its_parts_and_output() {
        let item = ran(
            "/bin/zsh -lc 'npm test'",
            json!({ "aggregatedOutput": "\u{1b}[32mok\u{1b}[0m\n", "exitCode": 0 }),
        );
        let call = calls_of(&item, false).remove(0);
        assert_eq!(call.name, "Shell");
        assert_eq!(call.subject, "npm test");
        assert_eq!(call.status, ToolStatus::Done);
        assert_eq!(
            call.parts,
            vec![
                ToolPart::Command {
                    text: "npm test".into(),
                    language: ShellLanguage::Sh,
                    purpose: None,
                },
                ToolPart::Output {
                    text: "\u{1b}[32mok\u{1b}[0m".into(),
                    failed: false,
                    exit: None,
                },
            ]
        );
        let failed_item = ran("false", json!({ "status": "failed", "aggregatedOutput": "no", "exitCode": 2 }));
        let failed = calls_of(&failed_item, false).remove(0);
        assert_eq!(failed.status, ToolStatus::Failed);
        assert_eq!(
            failed.parts[1],
            ToolPart::Output {
                text: "no".into(),
                failed: true,
                exit: Some(2),
            }
        );
        let declined = calls_of(&ran("x", json!({ "status": "declined" })), false).remove(0);
        assert_eq!(declined.status, ToolStatus::Failed);

        let running_item = ran("make", json!({ "status": "inProgress", "aggregatedOutput": null }));
        assert_eq!(calls_of(&running_item, true)[0].status, ToolStatus::Running);
        assert_eq!(calls_of(&running_item, false)[0].status, ToolStatus::Done);

        let long_output = format!("first{}last", "x".repeat(50_000));
        let long = calls_of(&ran("cat", json!({ "aggregatedOutput": long_output })), false).remove(0);
        let text = match &long.parts[1] {
            ToolPart::Output { text, .. } => text.clone(),
            other => panic!("unexpected part: {other:?}"),
        };
        assert!(text.chars().count() < 20_010);
        assert!(text.starts_with("first"));
        assert!(text.ends_with("last"));
    }

    #[test]
    fn calls_that_only_look_at_files_say_what_they_look_for() {
        let looks = |actions: Vec<Value>| {
            let call = calls_of(&ran("rg x", json!({ "commandActions": actions })), false).remove(0);
            (call.name, call.subject, call.file)
        };
        let read = json!({ "type": "read", "name": "a.ts", "path": "/work/a.ts" });
        assert_eq!(
            looks(vec![read.clone()]),
            (
                "Read".to_string(),
                "/work/a.ts".to_string(),
                Some("/work/a.ts".to_string())
            )
        );
        assert_eq!(
            looks(vec![
                read.clone(),
                json!({ "type": "read", "name": "b.ts", "path": "/work/b.ts" }),
            ]),
            ("Read".to_string(), "a.ts, b.ts".to_string(), None)
        );
        assert_eq!(
            looks(vec![json!({ "type": "search", "query": "Button", "path": null })]),
            ("Search".to_string(), "Button".to_string(), None)
        );
        assert_eq!(
            looks(vec![json!({ "type": "listFiles", "path": "src" })]),
            ("List".to_string(), "src".to_string(), None)
        );
        assert_eq!(
            looks(vec![read, json!({ "type": "unknown" })]),
            ("Shell".to_string(), "rg x".to_string(), None)
        );
    }

    #[test]
    fn file_changes_show_what_changed_in_each_file() {
        let changes = json!([
            {
                "path": "/a.ts",
                "kind": { "type": "update", "move_path": null },
                "diff": "@@ -1 +1,2 @@\n+one\n two\n",
            },
            { "path": "/b.ts", "kind": { "type": "add" }, "diff": "one\ntwo\n" },
            { "path": "/c.ts", "kind": { "type": "delete" }, "diff": "gone\n" },
            {
                "path": "/d.ts",
                "kind": { "type": "update", "move_path": "/e.ts" },
                "diff": "@@ -1 +1 @@\n-x\n+y\n\nMoved to: /e.ts",
            },
        ]);
        let item = json!({ "type": "fileChange", "id": "f", "status": "completed", "changes": changes });
        let all = calls_of(&item, false);
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, "u1/f");
        assert_eq!(all[0].name, "Edit");
        assert_eq!(all[0].file, None);
        assert_eq!(all[0].lines, Some(LineCount { added: 4, removed: 2 }));
        assert!(all[0].parts.is_empty());
        let calls: Vec<ToolCall> = all.iter().flat_map(per_file).collect();
        assert_eq!(calls.len(), 4);
        let summary: Vec<(String, String, Option<String>, Option<LineCount>)> = calls
            .iter()
            .map(|call| {
                (
                    call.name.clone(),
                    call.subject.clone(),
                    call.file.clone(),
                    call.lines,
                )
            })
            .collect();
        assert_eq!(
            summary,
            vec![
                (
                    "Edit".to_string(),
                    "/a.ts".to_string(),
                    Some("/a.ts".to_string()),
                    Some(LineCount { added: 1, removed: 0 })
                ),
                (
                    "Write".to_string(),
                    "/b.ts".to_string(),
                    Some("/b.ts".to_string()),
                    Some(LineCount { added: 2, removed: 0 })
                ),
                (
                    "Delete".to_string(),
                    "/c.ts".to_string(),
                    Some("/c.ts".to_string()),
                    Some(LineCount { added: 0, removed: 1 })
                ),
                (
                    "Edit".to_string(),
                    "/d.ts → /e.ts".to_string(),
                    Some("/e.ts".to_string()),
                    Some(LineCount { added: 1, removed: 1 })
                ),
            ]
        );
        assert_eq!(
            calls[0].parts,
            vec![ToolPart::Patch {
                patch: "--- a//a.ts\n+++ b//a.ts\n@@ -1 +1,2 @@\n+one\n two\n".into(),
            }]
        );
        assert_eq!(
            calls[1].parts,
            vec![ToolPart::Code {
                text: "one\ntwo\n".into(),
                name: "/b.ts".into(),
            }]
        );
        assert_eq!(
            calls[3].parts,
            vec![ToolPart::Patch {
                patch: "--- a//d.ts\n+++ b//e.ts\n@@ -1 +1 @@\n-x\n+y\n".into(),
            }]
        );
        let failed_item = json!({ "type": "fileChange", "id": "f", "status": "failed", "changes": changes });
        let failed = calls_of(&failed_item, false);
        assert_eq!(failed[0].status, ToolStatus::Failed);
        assert_eq!(failed[0].lines, None);
        let single = json!({
            "type": "fileChange", "id": "f", "status": "completed",
            "changes": [{ "path": "/a.ts", "kind": { "type": "update", "move_path": null }, "diff": "@@ -1 +1 @@\n+a\n" }],
        });
        let one = calls_of(&single, false);
        assert_eq!(one.len(), 1);
        assert_eq!(one[0].id, "u1/f");
        assert_eq!(one[0].name, "Edit");
        assert_eq!(one[0].file.as_deref(), Some("/a.ts"));
        assert!(one[0].changes.is_none());
    }

    #[test]
    fn other_tools_show_which_and_what_for() {
        let mcp = json!({
            "type": "mcpToolCall", "id": "t", "server": "notes", "tool": "add",
            "status": "completed",
            "arguments": { "title": "Milk" },
            "result": { "content": [{ "type": "text", "text": "added" }] },
        });
        let call = calls_of(&mcp, false).remove(0);
        assert_eq!(call.name, "notes: add");
        assert_eq!(call.subject, "Milk");
        assert!(matches!(call.parts[0], ToolPart::Input { .. }));
        assert_eq!(
            call.parts[1],
            ToolPart::Output {
                text: "added".into(),
                failed: false,
                exit: None,
            }
        );
        let error = json!({
            "type": "mcpToolCall", "id": "t", "server": "notes", "tool": "add",
            "status": "failed", "arguments": {}, "error": { "message": "no such note" },
        });
        let failed = calls_of(&error, false).remove(0);
        assert_eq!(failed.status, ToolStatus::Failed);
        assert_eq!(
            failed.parts,
            vec![ToolPart::Output {
                text: "no such note".into(),
                failed: true,
                exit: None,
            }]
        );
        let others: Vec<(Value, &str)> = vec![
            (
                json!({ "type": "webSearch", "query": "q", "action": { "type": "search", "query": "tides" } }),
                "Web search tides",
            ),
            (
                json!({ "type": "webSearch", "query": "", "action": { "type": "search", "queries": ["a", "b"] } }),
                "Web search a, b",
            ),
            (
                json!({ "type": "webSearch", "action": { "type": "openPage", "url": "https://a.b" } }),
                "Web search https://a.b",
            ),
            (json!({ "type": "imageView", "path": "/a.png" }), "View image /a.png"),
            (
                json!({ "type": "imageGeneration", "revisedPrompt": "A cat", "status": "completed" }),
                "Generate image A cat",
            ),
            (json!({ "type": "sleep", "durationMs": 1_500 }), "Wait 1.5 s"),
            (
                json!({ "type": "dynamicToolCall", "tool": "open", "arguments": { "url": "x" }, "success": true }),
                "open x",
            ),
            (
                json!({
                    "type": "todoList",
                    "steps": [
                        { "step": "Look", "status": "completed" },
                        { "step": "Change", "status": "inProgress" },
                    ],
                }),
                "Plan Change",
            ),
        ];
        for (item, expected) in others {
            let mut value = item;
            value["id"] = json!("o");
            let turns = vec![turn("u1", vec![value], json!({}))];
            assert_eq!(shown_of(&turns), vec![expected]);
        }
    }

    #[test]
    fn pictures_of_calls_are_told_by_their_number_alone() {
        let png = "data:image/png;base64,AAEC";
        let image = json!({ "type": "image", "mimeType": "image/png", "data": "AAEC" });
        let items: Vec<(Value, Vec<CodexPicture>)> = vec![
            (
                json!({
                    "type": "mcpToolCall", "id": "o",
                    "result": { "content": [{ "type": "text", "text": "Here." }, image, image] },
                }),
                vec![
                    CodexPicture::Uri { uri: png.into() },
                    CodexPicture::Uri { uri: png.into() },
                ],
            ),
            (
                json!({
                    "type": "dynamicToolCall", "id": "o",
                    "contentItems": [{ "type": "inputText" }, { "type": "inputImage", "imageUrl": png }],
                }),
                vec![CodexPicture::Uri { uri: png.into() }],
            ),
            (
                json!({ "type": "imageView", "id": "o", "path": "/a.png", "completedAtMs": 5 }),
                vec![CodexPicture::File {
                    path: "/a.png".into(),
                    at: 5.0,
                }],
            ),
            (
                json!({
                    "type": "imageGeneration", "id": "o", "result": "AAEC",
                    "savedPath": "/b.png", "completedAtMs": 5,
                }),
                vec![CodexPicture::Uri { uri: png.into() }],
            ),
            (
                json!({
                    "type": "imageGeneration", "id": "o", "result": "",
                    "savedPath": "/b.png", "completedAtMs": 5,
                }),
                vec![CodexPicture::File {
                    path: "/b.png".into(),
                    at: 5.0,
                }],
            ),
        ];
        for (item, pictures) in items {
            let fields = f(item.clone());
            assert_eq!(codex_pictures(&fields), pictures);
            let rows = codex_rows("u1", &item, CodexItemTold::Whole, false);
            let serialized = serde_json::to_string(&rows).unwrap();
            assert!(!serialized.contains("AAEC"));
            let call = calls_of(&item, false).remove(0);
            assert_eq!(call.pictures, Some(pictures.len() as i64));
        }
        for item in [
            json!({ "type": "imageView", "id": "o", "path": "/a.png" }),
            json!({ "type": "mcpToolCall", "id": "o", "result": null }),
            json!({ "type": "imageGeneration", "id": "o", "result": "", "savedPath": null, "completedAtMs": 5 }),
            ran("ls", json!({ "id": "o" })),
        ] {
            assert!(codex_pictures(&f(item.clone())).is_empty());
            let call = calls_of(&item, false).remove(0);
            assert_eq!(call.pictures, None);
        }
    }

    #[test]
    fn subagent_calls_run_until_it_ended() {
        let agent_calls = |kinds: &[&str]| -> Vec<ToolCall> {
            let items: Vec<Value> = kinds
                .iter()
                .enumerate()
                .map(|(at, kind)| {
                    json!({
                        "type": "subAgentActivity", "agentThreadId": "a1",
                        "agentPath": "/root/helper", "id": at.to_string(), "kind": kind,
                    })
                })
                .collect();
            calls_in(&items, true)
        };
        let started = agent_calls(&["started"]);
        assert_eq!(started[0].name, "Agent");
        assert_eq!(started[0].subject, "helper");
        assert_eq!(started[0].status, ToolStatus::Running);
        let completed = agent_calls(&["started", "completed"]);
        assert_eq!(completed[0].status, ToolStatus::Done);
        let again = agent_calls(&["started", "completed", "interacted"]);
        assert_eq!(again.last().unwrap().status, ToolStatus::Running);
    }

    const COMMAND: &str = "item/commandExecution/requestApproval";
    const FILES: &str = "item/fileChange/requestApproval";
    const QUESTIONS: &str = "item/tool/requestUserInput";
    const TOOL: &str = "mcpServer/elicitation/request";

    fn asking(method: &str, params: Value, changes: Value) -> Option<ChatViewAsk> {
        codex_ask(method, &params, &changes, "/work").map(|ask| ask_of(&ask))
    }

    fn ask_ok(method: &str, params: Value, changes: Value) -> ChatViewAsk {
        asking(method, params, changes).unwrap()
    }

    #[test]
    fn ask_is_to_run_a_command_with_why_and_permissions() {
        let ask = ask_ok(
            COMMAND,
            json!({
                "command": "/bin/zsh -lc 'npm publish'",
                "cwd": "/work",
                "reason": "May I publish it?",
                "availableDecisions": ["accept", "cancel"],
            }),
            Value::Null,
        );
        let card = codex_ask_card(&ask);
        let AskCard::Approval { calls, always } = card else {
            panic!("not approval");
        };
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].name, "Shell");
        assert_eq!(calls[0].subject, "npm publish");
        assert_eq!(
            calls[0].parts,
            vec![
                ToolPart::Prose {
                    text: "May I publish it?".into()
                },
                ToolPart::Command {
                    text: "npm publish".into(),
                    language: ShellLanguage::Sh,
                    purpose: None,
                },
            ]
        );
        assert_eq!(always, None);
        let answer = |allow: bool| ChatViewAnswer {
            allow,
            always: None,
            answers: None,
            mode: None,
        };
        assert_eq!(codex_reply(&ask, &answer(true)), json!({ "decision": "accept" }));
        assert_eq!(codex_reply(&ask, &answer(false)), json!({ "decision": "cancel" }));
        let elsewhere = ask_ok(
            COMMAND,
            json!({
                "command": "ls",
                "cwd": "/etc",
                "additionalPermissions": { "network": true },
            }),
            Value::Null,
        );
        let AskCard::Approval { calls, .. } = codex_ask_card(&elsewhere) else {
            panic!("not approval");
        };
        assert_eq!(
            calls[0].parts,
            vec![
                ToolPart::Command {
                    text: "ls".into(),
                    language: ShellLanguage::Sh,
                    purpose: None,
                },
                ToolPart::Input {
                    input: f(json!({ "cwd": "/etc", "permissions": { "network": true } })),
                },
            ]
        );
    }

    #[test]
    fn lasting_commands_say_what_allowing_them_from_now_takes_in() {
        let lasting = |decision: Value, more: Value| {
            let mut params = json!({
                "command": "touch a",
                "availableDecisions": ["accept", decision.clone(), "cancel"],
            });
            if let Value::Object(fields) = more {
                for (key, value) in fields {
                    params[key] = value;
                }
            }
            let ask = ask_ok(COMMAND, params, Value::Null);
            let AskCard::Approval { always, .. } = codex_ask_card(&ask) else {
                panic!("not approval");
            };
            let reply = codex_reply(
                &ask,
                &ChatViewAnswer {
                    allow: true,
                    always: Some(true),
                    answers: None,
                    mode: None,
                },
            );
            (always, reply)
        };
        let (always, reply) = lasting(json!("acceptForSession"), json!({}));
        assert_eq!(
            always,
            Some(AlwaysAllowed::These {
                these: vec!["touch a".into()],
                session: true,
            })
        );
        assert_eq!(reply, json!({ "decision": "acceptForSession" }));
        let rule = json!({ "acceptWithExecpolicyAmendment": { "execpolicy_amendment": ["npm", "run"] } });
        let (always, reply) = lasting(rule.clone(), json!({}));
        assert_eq!(
            always,
            Some(AlwaysAllowed::These {
                these: vec!["npm run *".into()],
                session: false,
            })
        );
        assert_eq!(reply, json!({ "decision": rule }));
        let host = json!({ "networkApprovalContext": { "host": "npmjs.org", "protocol": "https" } });
        let network = json!({
            "applyNetworkPolicyAmendment": {
                "network_policy_amendment": { "host": "npmjs.org", "action": "allow" },
            },
        });
        let (always, _) = lasting(network, host.clone());
        assert_eq!(
            always,
            Some(AlwaysAllowed::These {
                these: vec!["npmjs.org".into()],
                session: false,
            })
        );
        let mut params = json!({ "command": "npm i" });
        for (key, value) in host.as_object().unwrap() {
            params[key] = value.clone();
        }
        let ask = ask_ok(COMMAND, params, Value::Null);
        let AskCard::Approval { calls, .. } = codex_ask_card(&ask) else {
            panic!("not approval");
        };
        assert_eq!(calls[0].name, "Network");
        assert_eq!(calls[0].subject, "npmjs.org");
        let several = json!({ "acceptWithExecpolicyAmendment": { "execpolicy_amendment": ["a\nb"] } });
        for decision in [several, json!("somethingNew"), json!({ "somethingNew": {} })] {
            let (always, reply) = lasting(decision, json!({}));
            assert_eq!(always, None);
            assert_eq!(reply, json!({ "decision": "accept" }));
        }
    }

    #[test]
    fn ask_is_to_change_files_each_a_call() {
        let changes = json!([
            { "path": "/work/a.ts", "kind": { "type": "add" }, "diff": "one\n" },
            { "path": "/work/b.ts", "kind": { "type": "delete" }, "diff": "two\n" },
        ]);
        let ask = ask_ok(
            FILES,
            json!({ "reason": "Outside.", "grantRoot": "/work" }),
            changes,
        );
        let AskCard::Approval { calls, always } = codex_ask_card(&ask) else {
            panic!("not approval");
        };
        assert_eq!(calls.len(), 2);
        assert_eq!(calls[0].name, "Write");
        assert_eq!(
            calls[0].parts[0],
            ToolPart::Prose {
                text: "Outside.".into()
            }
        );
        assert_eq!(
            calls[0].parts[1],
            ToolPart::Input {
                input: f(json!({ "root": "/work" })),
            }
        );
        assert_eq!(
            calls[0].parts[2],
            ToolPart::Code {
                text: "one\n".into(),
                name: "/work/a.ts".into(),
            }
        );
        assert_eq!(calls[1].name, "Delete");
        assert_eq!(
            calls[1].parts,
            vec![ToolPart::Code {
                text: "two\n".into(),
                name: "/work/b.ts".into(),
            }]
        );
        assert_eq!(
            always,
            Some(AlwaysAllowed::Files {
                files: vec!["/work/a.ts".into(), "/work/b.ts".into()],
            })
        );
        let reply = codex_reply(
            &ask,
            &ChatViewAnswer {
                allow: true,
                always: Some(true),
                answers: None,
                mode: None,
            },
        );
        assert_eq!(reply, json!({ "decision": "acceptForSession" }));
        assert!(asking(FILES, json!({}), Value::Null).is_none());
    }

    #[test]
    fn ask_is_to_call_an_mcp_tool_but_no_form() {
        let about = json!({
            "codex_approval_kind": "mcp_tool_call",
            "tool_name": "add",
            "tool_params": { "text": "milk" },
            "persist": ["session", "always"],
        });
        let ask = ask_ok(
            TOOL,
            json!({ "serverName": "notes", "_meta": about }),
            Value::Null,
        );
        let AskCard::Approval { calls, always } = codex_ask_card(&ask) else {
            panic!("not approval");
        };
        assert_eq!(calls[0].name, "notes: add");
        assert_eq!(
            calls[0].parts,
            vec![ToolPart::Input {
                input: f(json!({ "text": "milk" })),
            }]
        );
        assert_eq!(
            always,
            Some(AlwaysAllowed::These {
                these: vec!["notes: add".into()],
                session: true,
            })
        );
        let answer = |allow: bool, always: Option<bool>| ChatViewAnswer {
            allow,
            always,
            answers: None,
            mode: None,
        };
        assert_eq!(
            codex_reply(&ask, &answer(true, None)),
            json!({ "action": "accept", "content": null, "_meta": null })
        );
        assert_eq!(
            codex_reply(&ask, &answer(true, Some(true)))["_meta"],
            json!({ "persist": "session" })
        );
        assert_eq!(
            codex_reply(&ask, &answer(false, None))["action"],
            json!("cancel")
        );
        assert!(asking(
            TOOL,
            json!({ "serverName": "notes", "requestedSchema": {} }),
            Value::Null,
        )
        .is_none());
    }

    #[test]
    fn ask_is_questions_whose_other_answers_are_the_users_words() {
        let questions = json!([
            {
                "id": "q1", "header": "Color", "question": "Which?",
                "options": [{ "label": "Red", "description": "r" }],
            },
            { "id": "q2", "header": "Size", "question": "How big?", "options": null },
        ]);
        let ask = ask_ok(QUESTIONS, json!({ "questions": questions }), Value::Null);
        assert_eq!(
            codex_ask_card(&ask),
            AskCard::Questions {
                questions: vec![
                    AskedQuestion {
                        question: "Which?".into(),
                        header: "Color".into(),
                        options: vec![QuestionOption {
                            label: "Red".into(),
                            description: "r".into(),
                            preview: None,
                        }],
                        several: false,
                        current: None,
                    },
                    AskedQuestion {
                        question: "How big?".into(),
                        header: "Size".into(),
                        options: Vec::new(),
                        several: false,
                        current: None,
                    },
                ],
                passes: false,
            }
        );
        let reply = codex_reply(
            &ask,
            &ChatViewAnswer {
                allow: true,
                always: None,
                answers: Some(f(json!({ "Which?": "Red", "How big?": "medium" }))),
                mode: None,
            },
        );
        assert_eq!(
            reply,
            json!({
                "answers": {
                    "q1": { "answers": ["Red"] },
                    "q2": { "answers": ["user_note: medium"] },
                },
            })
        );
        assert_eq!(
            codex_reply(
                &ask,
                &ChatViewAnswer {
                    allow: false,
                    always: None,
                    answers: None,
                    mode: None,
                }
            ),
            Value::Null
        );
        let secret = json!({
            "questions": [{
                "id": "q1", "header": "Color", "question": "Which?",
                "options": [{ "label": "Red", "description": "r" }],
                "isSecret": true,
            }],
        });
        assert!(asking(QUESTIONS, secret, Value::Null).is_none());
    }

    #[test]
    fn ask_plan_and_requests_that_wait_for_the_user() {
        let ask = ChatViewAsk {
            id: 7,
            tool: "plan".into(),
            input: Map::new(),
            agent: None,
            suggestions: Vec::new(),
            skips: None,
            edited: None,
        };
        assert_eq!(
            codex_ask_card(&ask),
            AskCard::Plan {
                plan: None,
                modes: Vec::new(),
                edited: None,
                edits: false,
                stops: false,
                takes_words: false,
            }
        );
        for method in [COMMAND, FILES, QUESTIONS, TOOL] {
            assert!(asks_user(method));
        }
        assert!(asks_user("item/permissions/requestApproval"));
        assert!(asking("item/permissions/requestApproval", json!({}), Value::Null).is_none());
        assert!(!asks_user("item/tool/call"));
    }

    #[test]
    fn questions_it_goes_on_without_are_answered_in_a_message() {
        assert!(codex_questions(&wrote("Which?", json!({}))).is_none());
        let ask = ask_of(
            &codex_questions(&wrote(
                "",
                json!({ "questions": [{ "title": "Which?", "options": ["Red"] }] }),
            ))
            .unwrap(),
        );
        assert_eq!(
            codex_ask_card(&ask),
            AskCard::Questions {
                questions: vec![AskedQuestion {
                    question: "Which?".into(),
                    header: String::new(),
                    options: vec![QuestionOption {
                        label: "Red".into(),
                        description: String::new(),
                        preview: None,
                    }],
                    several: false,
                    current: None,
                }],
                passes: true,
            }
        );
        let message = codex_answers(
            &ask,
            &HashMap::from([("Which?".to_string(), "Blue".to_string())]),
        );
        let lines: Vec<&str> = message.split('\n').collect();
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0], "<send_user_message_question_reply>");
        assert_eq!(lines[2], "</send_user_message_question_reply>");
        let replies: Value = serde_json::from_str(lines[1]).unwrap();
        assert_eq!(
            replies,
            json!([{
                "answer": "Blue",
                "question": "Which?",
                "questionItemId": JSON_TEST_ITEM,
            }])
        );
    }

    const JSON_TEST_ITEM: &str = "[\"request_user_input_async\",\"w\",0]";

    #[test]
    fn warning_and_hook_notice_split_a_first_line_from_details() {
        let notice = codex_warning(&json!("First line"), &json!("  detail one\n  detail two"));
        assert_eq!(notice.level, NoticeLevel::Warning);
        assert_eq!(notice.text, "First line");
        assert_eq!(notice.detail, "\ndetail one\n  detail two");
        let hook = codex_hook_notice(&json!({
            "status": "blocked",
            "entries": [
                { "kind": "context", "text": "secret" },
                { "kind": "error", "text": "  blocked by rule" },
            ],
        }))
        .unwrap();
        assert_eq!(hook.level, NoticeLevel::Error);
        assert_eq!(hook.text, "Blocked by hook");
        assert_eq!(hook.detail, "\nblocked by rule");
        assert!(codex_hook_notice(&json!({ "status": "ok" })).is_none());
        assert_eq!(codex_agent_name(&json!("/root/helper")).as_deref(), Some("helper"));
        assert_eq!(codex_agent_name(&json!("")), None);
        assert!(has_agent_ended(&json!("completed")));
        assert!(has_agent_ended(&json!("interrupted")));
        assert!(!has_agent_ended(&json!("started")));
    }
}

