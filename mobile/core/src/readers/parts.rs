//! What the agents' conversations have in common, port of
//! `hoot/src/shared/conversation-parts.ts`.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use serde_json::{Map, Value};

use crate::chat::types::*;

pub type Fields = Map<String, Value>;

pub fn fields_of(value: &Value) -> Fields {
    match value {
        Value::Object(map) => map.clone(),
        _ => Map::new(),
    }
}

pub fn list_of(value: &Value) -> Vec<Fields> {
    match value {
        Value::Array(items) => items.iter().map(fields_of).collect(),
        _ => Vec::new(),
    }
}

pub fn text_of(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        _ => String::new(),
    }
}

pub fn field_text(fields: &Fields, key: &str) -> String {
    fields.get(key).map(text_of).unwrap_or_default()
}

fn sequence_regex() -> &'static Regex {
    static SEQUENCE: OnceLock<Regex> = OnceLock::new();
    SEQUENCE.get_or_init(|| Regex::new(r"\x1b\[[0-9;?<=>]*[ -/]*[@-~]").expect("valid regex"))
}

fn sgr_regex() -> &'static Regex {
    static SGR: OnceLock<Regex> = OnceLock::new();
    SGR.get_or_init(|| Regex::new(r"^\x1b\[[\d;]*m$").expect("valid regex"))
}

/// What a terminal would show of `text`: without the sequences that color it.
pub fn plain(text: &str) -> String {
    sequence_regex().replace_all(text, "").into_owned()
}

/// What a terminal would show of `text`, with the sequences that color it.
pub fn colored(text: &str) -> String {
    let sgr = sgr_regex();
    sequence_regex()
        .replace_all(text, |caps: &regex::Captures| {
            let sequence = &caps[0];
            if sgr.is_match(sequence) {
                sequence.to_string()
            } else {
                String::new()
            }
        })
        .into_owned()
}

/// What stands for the middle of a cut output.
pub const CUT: &str = "\n…\n";
const MAX_OUTPUT: usize = 20_000;
pub const MAX_CHANGE: usize = 200_000;

/// What a tool printed, as much of it as a chat view is given: its start and its end.
pub fn shortened(output: &str) -> String {
    let chars: Vec<char> = output.chars().collect();
    if chars.len() <= MAX_OUTPUT {
        return output.to_string();
    }
    let half = MAX_OUTPUT / 2;
    let head: String = chars[..half].iter().collect();
    let tail: String = chars[chars.len() - half..].iter().collect();
    format!("{head}{CUT}{tail}")
}

/// What a tool gave back, as text.
pub fn printed(content: &Value) -> String {
    list_of(content)
        .iter()
        .map(|fields| field_text(fields, "text"))
        .filter(|text| !text.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

/// The first line of a text with something on it, without the marks of a heading.
pub fn first_line(text: &str) -> String {
    static HEADING: OnceLock<Regex> = OnceLock::new();
    let heading = HEADING.get_or_init(|| Regex::new(r"^#{1,6}\s+").expect("valid regex"));
    let trimmed = text.trim();
    let line = trimmed.split('\n').next().unwrap_or("");
    heading.replace(line, "").trim().to_string()
}

const SUBJECTS: [&str; 14] = [
    "command",
    "description",
    "file_path",
    "notebook_path",
    "pattern",
    "query",
    "url",
    "skill",
    "subject",
    "title",
    "name",
    "path",
    "prompt",
    "plan",
];

/// What a tool is called for, by its input; empty where that does not say.
pub fn subject_of(input: &Fields) -> String {
    for key in SUBJECTS {
        let text = input.get(key).map(text_of).unwrap_or_default();
        if !text.trim().is_empty() {
            return text;
        }
    }
    String::new()
}

/// The texts that are whole in what is written of a tool's input, as JSON.
pub fn written_input(json: &str) -> HashMap<String, String> {
    static FIELD: OnceLock<Regex> = OnceLock::new();
    let pattern = FIELD.get_or_init(|| {
        Regex::new(
            r#"\s*[{,]\s*("(?:[^"\\]|\\.)*")\s*:\s*(?:("(?:[^"\\]|\\.)*")|[^\s"{\[,}][^,}]*)"#,
        )
        .expect("valid regex")
    });
    let mut input = HashMap::new();
    let mut position = 0;
    while position <= json.len() {
        let Some(captures) = pattern.captures_at(json, position) else {
            break;
        };
        let matched = captures.get(0).expect("whole match");
        if matched.start() != position {
            break;
        }
        position = matched.end();
        let Ok(name) = serde_json::from_str::<String>(&captures[1]) else {
            break;
        };
        if let Some(value) = captures.get(2) {
            let Ok(text) = serde_json::from_str::<String>(value.as_str()) else {
                break;
            };
            input.insert(name, text);
        }
    }
    input
}

/// A tool's name as people read it: an MCP server's says which server it is of.
pub fn tool_name(name: &str) -> String {
    let parts: Vec<&str> = name.split("__").collect();
    if parts.first() == Some(&"mcp") && parts.len() >= 3 {
        format!("{}: {}", parts[1], parts[2..].join("__"))
    } else {
        name.to_string()
    }
}

/// A tool's input, or some of it, as it is.
pub fn input_part(input: &Fields) -> ToolPart {
    ToolPart::Input {
        input: input.clone(),
    }
}

/// How many lines a text has, one without an end like the others.
pub fn line_count(text: &str) -> i64 {
    let lines = text.strip_suffix('\n').unwrap_or(text);
    if lines.is_empty() {
        0
    } else {
        lines.split('\n').count() as i64
    }
}

/// The lines of a file that is all new; `None` for one without any.
pub fn new_lines(text: &str) -> Option<LineCount> {
    let added = line_count(text);
    (added != 0).then_some(LineCount { added, removed: 0 })
}

/// What a tool printed, as a part of its call, if it did.
pub fn output_parts(output: &Value, failed: bool) -> Vec<ToolPart> {
    let text = plain(&text_of(output)).trim_end().to_string();
    if text.is_empty() {
        Vec::new()
    } else {
        vec![ToolPart::Output {
            text,
            failed,
            exit: None,
        }]
    }
}

/// A text without what an agent's tool adds for the model of the exit code, and that code.
pub fn exit_in(output: &str, note: &Regex) -> (String, Option<i64>) {
    match note.captures(output) {
        Some(captures) => {
            let added = captures.get(0).map(|m| m.as_str()).unwrap_or("");
            let exit = captures
                .get(1)
                .and_then(|m| m.as_str().parse::<i64>().ok());
            (output.replace(added, ""), exit)
        }
        None => (output.to_string(), None),
    }
}

/// A command, with what the agent says it is for, and what came of it.
pub fn command_parts(
    fields: &Fields,
    language: ShellLanguage,
    output: &Value,
    failed: bool,
    exit: Option<i64>,
) -> Vec<ToolPart> {
    let text = colored(&text_of(output)).trim_end().to_string();
    let given = field_text(fields, "command");
    let purpose = field_text(fields, "description");
    let mut parts = Vec::new();
    if !given.is_empty() {
        parts.push(ToolPart::Command {
            text: given,
            language,
            purpose: (!purpose.trim().is_empty()).then_some(purpose),
        });
    }
    let shown = plain(&text);
    if !(shown.is_empty() && matches!(exit, None | Some(0))) {
        parts.push(ToolPart::Output {
            text: if shown.is_empty() { String::new() } else { text },
            failed,
            exit: exit.filter(|code| *code != 0),
        });
    }
    parts
}

/// What an answer to a question is made of: what it offers that was picked, and what was written.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct PickedAnswer {
    pub labels: Vec<String>,
    pub own: String,
}

/// What an answer to a question comes to: what the user picked, in order, and what they wrote.
pub fn answer_text(question: &AskedQuestion, picked: &PickedAnswer) -> String {
    let mut out: Vec<String> = question
        .options
        .iter()
        .filter(|option| picked.labels.contains(&option.label))
        .map(|option| option.label.clone())
        .collect();
    let own = picked.own.trim();
    if !own.is_empty() {
        out.push(own.to_string());
    }
    out.join(", ")
}

/// Questions the user gave no answer to.
pub fn unanswered(questions: &[AskedQuestion]) -> AnsweredQuestions {
    AnsweredQuestions {
        questions: questions.to_vec(),
        answers: Some(vec![String::new(); questions.len()]),
    }
}

const MAX_EXCERPT: usize = 600;

/// A page a search found, with some of what it says, if that is told.
pub fn found_page(title: &Value, address: &Value, excerpt: &Value) -> FoundPage {
    FoundPage {
        title: text_of(title).trim().to_string(),
        address: text_of(address),
        excerpt: text_of(excerpt)
            .trim()
            .chars()
            .take(MAX_EXCERPT)
            .collect(),
    }
}

fn url_is_valid(address: &str) -> bool {
    url::Url::parse(address).is_ok()
}

/// What a search came to, as what there is to see of it.
pub fn search_parts(found: &[FoundPage], says: &str) -> Vec<ToolPart> {
    let mut seen = HashSet::new();
    let mut pages = Vec::new();
    for page in found {
        if (page.address.starts_with("http:") || page.address.starts_with("https:"))
            && url_is_valid(&page.address)
            && seen.insert(page.address.clone())
        {
            pages.push(page.clone());
        }
    }
    let text = says.trim();
    let mut parts = Vec::new();
    if !pages.is_empty() || text.is_empty() {
        parts.push(ToolPart::Pages { pages });
    }
    if !text.is_empty() {
        parts.push(ToolPart::Prose {
            text: text.to_string(),
        });
    }
    parts
}

/// How many pictures a tool gave back, where there are any.
pub fn pictured(count: &Value) -> Option<i64> {
    match count.as_f64() {
        Some(number) if number > 0.0 => Some(number as i64),
        _ => None,
    }
}

/// How many lines `after` has that `before` has not, and the other way round.
pub fn changed_lines(before: &str, after: &str) -> LineCount {
    fn split(text: &str) -> Vec<&str> {
        if text.is_empty() {
            Vec::new()
        } else {
            text.split('\n').collect()
        }
    }
    let mut old = split(before);
    let mut now = split(after);
    while !old.is_empty() && !now.is_empty() && old.last() == now.last() {
        old.pop();
        now.pop();
    }
    let mut start = 0;
    while start < old.len() && start < now.len() && old[start] == now[start] {
        start += 1;
    }
    let gone = &old[start..];
    let come = &now[start..];
    let mut common = vec![0usize; come.len() + 1];
    if gone.len() * come.len() <= 1_000_000 {
        for line in gone {
            let mut next = vec![0usize];
            for (at, other) in come.iter().enumerate() {
                let value = if line == other {
                    common[at] + 1
                } else {
                    common[at + 1].max(next[at])
                };
                next.push(value);
            }
            common = next;
        }
    }
    let longest = *common.last().unwrap_or(&0);
    LineCount {
        added: (come.len() - longest) as i64,
        removed: (gone.len() - longest) as i64,
    }
}

/// What a tool did to a file, as the row told it.
#[derive(Clone, Debug, PartialEq)]
pub struct FileChange {
    pub path: String,
    pub moved_to: String,
    pub kind: String,
    pub added: i64,
    pub removed: i64,
    pub diff: String,
}

/// The changes a row tells of, as they were put in it.
pub fn changes_in(value: &Value) -> Vec<FileChange> {
    let Some(list) = value.as_array() else {
        return Vec::new();
    };
    list.iter()
        .map(|item| {
            let fields = fields_of(item);
            let number = |key: &str| {
                fields
                    .get(key)
                    .and_then(Value::as_f64)
                    .map(|n| n as i64)
                    .unwrap_or(0)
            };
            FileChange {
                path: field_text(&fields, "path"),
                moved_to: field_text(&fields, "movedTo"),
                kind: field_text(&fields, "type"),
                added: number("added"),
                removed: number("removed"),
                diff: field_text(&fields, "diff"),
            }
        })
        .collect()
}

/// The file that is at `path` until a change took it to `moved_to`.
pub fn changed_file(path: &str, moved_to: &str, status: ToolStatus) -> (String, String) {
    if moved_to.is_empty() {
        (path.to_string(), path.to_string())
    } else {
        (
            format!("{path} → {moved_to}"),
            if status == ToolStatus::Done {
                moved_to.to_string()
            } else {
                path.to_string()
            },
        )
    }
}

/// What a tool did to a file, as a call of its own.
pub fn change_call(id: &str, change: &FileChange, status: ToolStatus) -> ToolCall {
    let patch = format!(
        "--- a/{}\n+++ b/{}\n{}",
        change.path,
        if change.moved_to.is_empty() {
            &change.path
        } else {
            &change.moved_to
        },
        {
            if change.diff.ends_with('\n') {
                change.diff.clone()
            } else {
                format!("{}\n", change.diff)
            }
        }
    );
    let (subject, file) = changed_file(&change.path, &change.moved_to, status);
    let parts = if change.diff.is_empty() {
        Vec::new()
    } else if change.kind == "update" {
        vec![ToolPart::Patch { patch }]
    } else {
        vec![ToolPart::Code {
            text: change.diff.clone(),
            name: change.path.clone(),
        }]
    };
    ToolCall {
        id: id.to_string(),
        name: match change.kind.as_str() {
            "add" => "Write".to_string(),
            "delete" => "Delete".to_string(),
            _ => "Edit".to_string(),
        },
        subject,
        file: Some(file),
        lines: (status != ToolStatus::Failed).then_some(LineCount {
            added: change.added,
            removed: change.removed,
        }),
        status,
        writing: false,
        parts,
        changes: None,
        pictures: None,
        began: None,
        ended: None,
    }
}

/// What a tool did to files at once, by what it did to each.
pub fn call_of_changes(id: &str, changes: Vec<ToolCall>, parts: Vec<ToolPart>) -> Vec<ToolCall> {
    let Some(first) = changes.first().cloned() else {
        return Vec::new();
    };
    if changes.len() == 1 {
        let mut only = first;
        only.id = id.to_string();
        only.parts.extend(parts);
        return vec![only];
    }
    let lines: Vec<LineCount> = changes.iter().filter_map(|change| change.lines).collect();
    let total = if lines.is_empty() {
        None
    } else {
        Some(LineCount {
            added: lines.iter().map(|l| l.added).sum(),
            removed: lines.iter().map(|l| l.removed).sum(),
        })
    };
    let name = if changes.iter().all(|change| change.name == first.name) {
        first.name.clone()
    } else {
        "Edit".to_string()
    };
    let per_file: Vec<ToolCall> = changes
        .iter()
        .enumerate()
        .map(|(index, change)| {
            let mut each = change.clone();
            each.id = format!("{id}/{index}");
            each
        })
        .collect();
    vec![ToolCall {
        id: id.to_string(),
        name,
        subject: changes
            .iter()
            .map(|change| change.subject.clone())
            .collect::<Vec<_>>()
            .join(", "),
        file: None,
        lines: total,
        status: first.status,
        writing: false,
        parts,
        changes: Some(per_file),
        pictures: None,
        began: None,
        ended: None,
    }]
}

/// What a call does to each file, where it changes several at once, or else the call itself.
pub fn per_file(call: &ToolCall) -> Vec<ToolCall> {
    call.changes.clone().unwrap_or_else(|| vec![call.clone()])
}

/// One thing an agent means to do, by its own word for how that stands.
pub fn todo_of(text: &Value, status: &Value) -> Todo {
    let status = match text_of(status).as_str() {
        "in_progress" | "inProgress" => TodoStatus::Now,
        "completed" => TodoStatus::Done,
        "cancelled" => TodoStatus::Dropped,
        _ => TodoStatus::Open,
    };
    Todo {
        text: text_of(text).trim().to_string(),
        status,
    }
}

/// All that an agent means to do, as what there is to see of a call that says so.
pub fn todo_list(todos: Vec<Todo>) -> (String, Vec<ToolPart>) {
    let now = todos.iter().find(|todo| todo.status == TodoStatus::Now);
    let subject = first_line(now.map(|todo| todo.text.as_str()).unwrap_or(""));
    let parts = if todos.is_empty() {
        Vec::new()
    } else {
        vec![ToolPart::Todos { todos }]
    };
    (subject, parts)
}

/// What a call is to do beyond what its line and its parts say.
pub fn unsaid_parts(call: &ToolCall, input: &Fields) -> Vec<ToolPart> {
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
            ToolPart::Command { text, purpose, .. } => {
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
    let mut others = Map::new();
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

/// When something began, and when it was done, as far as that is known.
pub fn times_of(began: Option<f64>, ended: Option<f64>) -> (Option<f64>, Option<f64>) {
    match began {
        Some(began) => (Some(began), ended),
        None => (None, None),
    }
}

/// How an agent's rows are read.
pub trait RowReader {
    /// What a row of the user's side is; `None` for one that shows nothing.
    fn message(&self, _id: &str, _text: &str) -> Option<ChatViewItem> {
        None
    }
    /// The calls a tool use shows as, with what came of it, if anything did yet.
    fn calls(&self, use_: &ToolUse, result: Option<&ToolResult>) -> Vec<ToolCall>;
    /// The plan a tool use has for the user to approve; `None` for any other.
    fn plan(&self, _use: &ToolUse, _result: Option<&ToolResult>) -> Option<PlanCall> {
        None
    }
    /// The questions a tool use asks the user; `None` for any other.
    fn questions(&self, _use: &ToolUse, _result: Option<&ToolResult>) -> Option<AnsweredQuestions> {
        None
    }
    /// What the user said in place of an answer, in their words; empty for nothing.
    fn words(&self, _use: &ToolUse, _result: &ToolResult) -> String {
        String::new()
    }
}

fn add_item(items: &mut Vec<ChatViewItem>, item: ChatViewItem) {
    match item {
        ChatViewItem::Stopped { id, took } => {
            let ended = match items.last() {
                Some(ChatViewItem::Ended { took, .. }) => Some(*took),
                _ => None,
            };
            if let Some(ended) = ended {
                if let Some(last) = items.last_mut() {
                    *last = ChatViewItem::Stopped {
                        id,
                        took: Some(ended),
                    };
                }
            } else {
                items.push(ChatViewItem::Stopped { id, took });
            }
        }
        ChatViewItem::Ended { id, took } => {
            if let Some(ChatViewItem::Stopped { took: last, .. }) = items.last_mut() {
                *last = Some(took);
            } else {
                items.push(ChatViewItem::Ended { id, took });
            }
        }
        other => items.push(other),
    }
}

/// The conversation of `rows`: what the user and the agent wrote, and the tool calls between.
pub fn items_of(rows: &[ChatViewRow], reader: &dyn RowReader) -> Vec<ChatViewItem> {
    let mut uses: HashMap<String, ToolUse> = HashMap::new();
    let mut results: HashMap<String, ToolResult> = HashMap::new();
    for row in rows {
        for use_ in row.uses.iter().flatten() {
            uses.insert(use_.id.clone(), use_.clone());
        }
        for result in row.results.iter().flatten() {
            results.insert(result.id.clone(), result.clone());
        }
    }
    let mut items: Vec<ChatViewItem> = Vec::new();
    for row in rows {
        let id = row.id.as_str();
        let text = row.text.as_str();
        let detail = row.detail.as_deref().unwrap_or("");
        match row.role {
            RowRole::User => {
                let item = if text.is_empty() {
                    None
                } else {
                    reader.message(id, text)
                };
                match item {
                    Some(ChatViewItem::Message {
                        id: item_id,
                        text: item_text,
                        ..
                    }) => add_item(
                        &mut items,
                        ChatViewItem::Message {
                            id: item_id,
                            text: item_text,
                            at: row.at,
                            rewinds: row.rewinds.filter(|flag| *flag),
                        },
                    ),
                    Some(other) => add_item(&mut items, other),
                    None => {}
                }
            }
            RowRole::Assistant => {
                if !text.trim().is_empty() {
                    items.push(ChatViewItem::Prose {
                        id: id.to_string(),
                        text: text.to_string(),
                    });
                }
            }
            RowRole::Thought => {
                if !text.trim().is_empty() {
                    let (began, ended) = times_of(row.began, row.ended);
                    items.push(ChatViewItem::Thought {
                        id: id.to_string(),
                        text: text.to_string(),
                        status: ThoughtStatus::Done,
                        began,
                        ended,
                    });
                }
            }
            RowRole::Notice => {
                let shown = plain(text);
                items.push(match row.level {
                    None => ChatViewItem::Note {
                        id: id.to_string(),
                        text: shown,
                    },
                    Some(level) => ChatViewItem::Notice {
                        id: id.to_string(),
                        level,
                        text: shown,
                        detail: plain(detail),
                    },
                });
            }
            RowRole::Output => {
                items.push(ChatViewItem::Output {
                    id: id.to_string(),
                    text: plain(text).trim_end().to_string(),
                });
            }
            RowRole::Stopped => add_item(
                &mut items,
                ChatViewItem::Stopped {
                    id: id.to_string(),
                    took: None,
                },
            ),
            RowRole::Ended => add_item(
                &mut items,
                ChatViewItem::Ended {
                    id: id.to_string(),
                    took: row.took.unwrap_or(0.0),
                },
            ),
            RowRole::Compacted => {
                items.push(ChatViewItem::Compacted {
                    id: id.to_string(),
                    summary: text.to_string(),
                });
            }
        }
        if let Some(asked) = &row.asked {
            items.push(ChatViewItem::Questions {
                id: id.to_string(),
                questions: asked.questions.clone(),
                answers: asked.answers.clone(),
            });
        }
        let made = row.uses.clone().unwrap_or_default();
        for made_use in &made {
            let use_id = made_use.id.clone();
            let Some(use_) = uses.remove(&use_id) else {
                continue;
            };
            let _ = made_use;
            let result = results.get(&use_id);
            let plan = reader.plan(&use_, result);
            let asked = if plan.is_none() {
                reader.questions(&use_, result)
            } else {
                None
            };
            let calls = if plan.is_none() && asked.is_none() {
                reader.calls(&use_, result)
            } else {
                Vec::new()
            };
            if let Some(plan) = plan {
                items.push(ChatViewItem::Plan {
                    id: use_id.clone(),
                    text: plan.text,
                    approved: plan.approved,
                    writing: None,
                    mode: plan.mode,
                });
            }
            if let Some(asked) = asked {
                items.push(ChatViewItem::Questions {
                    id: use_id.clone(),
                    questions: asked.questions,
                    answers: asked.answers,
                });
            }
            if !calls.is_empty() {
                let mut calls = calls;
                let began = result
                    .and_then(|r| r.began)
                    .or(use_.began);
                let ended = result.and_then(|r| r.ended).or(use_.ended);
                if let Some(began) = began {
                    if let Some(first) = calls.first_mut() {
                        first.began = Some(began);
                        if let Some(ended) = ended {
                            first.ended = Some(ended);
                        }
                    }
                }
                let last = items.last_mut();
                match last {
                    Some(ChatViewItem::Calls { calls: existing, .. }) => {
                        existing.extend(calls);
                    }
                    _ => items.push(ChatViewItem::Calls {
                        id: use_id.clone(),
                        calls,
                    }),
                }
            }
            let words = match result {
                Some(result) => reader.words(&use_, result),
                None => String::new(),
            };
            if !words.is_empty() {
                items.push(ChatViewItem::Message {
                    id: format!("{use_id}/words"),
                    text: words,
                    at: None,
                    rewinds: None,
                });
            }
        }
    }
    items
}
