//! Grok Build's conversation as a chat view shows it: what its rows and tools
//! are to the reader, what it asks to be allowed, chosen or answered, and how
//! the user's answer maps back to the protocol. Port of
//! `src/shared/grok-conversation.ts`.

use std::collections::HashMap;
use std::sync::OnceLock;

use regex::Regex;
use serde_json::{json, Map, Value};

use crate::chat::questions::picked_in;
use crate::chat::types::*;
use crate::readers::antigravity::{EditPlace, FileEdits};
use crate::readers::parts::*;

/// What the plan card of Grok Build offers to go on with once approved.
pub const GROK_PLAN_MODES: [&str; 3] = ["default", "auto", "bypassPermissions"];

fn get(fields: &Fields, key: &str) -> Value {
    fields.get(key).cloned().unwrap_or(Value::Null)
}

/// The first of `keys` whose value is there and not null; null where none is.
fn first_non_null(fields: &Fields, keys: &[&str]) -> Value {
    for key in keys {
        if let Some(value) = fields.get(*key) {
            if !value.is_null() {
                return value.clone();
            }
        }
    }
    Value::Null
}

fn or_first(first: String, second: String) -> String {
    if !first.is_empty() {
        first
    } else {
        second
    }
}

fn or_third(first: String, second: String, third: String) -> String {
    or_first(first, or_first(second, third))
}

/// A diff block emitted in an ACP `tool_call` / `tool_call_update` content list.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GrokDiff {
    pub path: String,
    pub old_text: Option<String>,
    pub new_text: String,
}

/// The changes to each file, as the diff blocks of a call's result tell them.
pub fn grok_edits_of(diffs: &[GrokDiff]) -> Vec<FileEdits> {
    let mut files: Vec<FileEdits> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    for diff in diffs {
        let name = diff.path.trim().to_string();
        if name.is_empty() {
            continue;
        }
        let before = diff.old_text.clone().unwrap_or_default();
        let after = diff.new_text.clone();
        let at = match index.get(&name) {
            Some(at) => *at,
            None => {
                files.push(FileEdits {
                    path: name.clone(),
                    added: 0,
                    removed: 0,
                    places: Vec::new(),
                });
                index.insert(name.clone(), files.len() - 1);
                files.len() - 1
            }
        };
        let file = &mut files[at];
        let lines = changed_lines(&before, &after);
        file.added += lines.added;
        file.removed += lines.removed;
        if before.chars().count() + after.chars().count() <= MAX_CHANGE {
            file.places.push(EditPlace { before, after });
        }
    }
    files
}

/// Questions of a local choice (`/model`, `/effort`, `/mode`) or of `x.ai/ask_user_question`.
fn questions_in(input: &Fields) -> Vec<AskedQuestion> {
    list_of(&get(input, "questions"))
        .iter()
        .map(|question| {
            let text = [
                field_text(question, "question"),
                field_text(question, "detail"),
            ]
            .into_iter()
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("\n\n");
            let options = list_of(&get(question, "options"))
                .iter()
                .map(|option| {
                    let preview = field_text(option, "preview");
                    QuestionOption {
                        label: field_text(option, "label"),
                        description: field_text(option, "description"),
                        preview: (!preview.is_empty()).then_some(preview),
                    }
                })
                .collect();
            let current = match question.get("current") {
                Some(Value::String(current)) => Some(current.clone()),
                _ => None,
            };
            AskedQuestion {
                question: text,
                header: field_text(question, "header"),
                options,
                several: question.get("multiSelect") == Some(&Value::Bool(true)),
                current,
            }
        })
        .collect()
}

/// The answers to questions, as `grok_answer` gives them.
fn ask_user_response(input: &Fields, answer: &ChatViewAnswer) -> Value {
    if !answer.allow {
        return json!({ "outcome": "cancelled" });
    }
    let raw = list_of(&get(input, "questions"));
    let shown = questions_in(input);
    let mut answers: Map<String, Value> = Map::new();
    let mut annotations: Map<String, Value> = Map::new();
    for (index, question) in raw.iter().enumerate() {
        let key = field_text(question, "question");
        let Some(asked) = shown.get(index) else {
            continue;
        };
        if key.is_empty() {
            continue;
        }
        let said = answer
            .answers
            .as_ref()
            .and_then(|answers| answers.get(&asked.question))
            .map(text_of)
            .unwrap_or_default();
        let picked = picked_in(asked, &said);
        let labels = picked.labels;
        let notes = picked.own.trim().to_string();
        let mut picked_labels = labels.clone();
        if !notes.is_empty() {
            picked_labels.push("Other".to_string());
        }
        if !picked_labels.is_empty() {
            answers.insert(key.clone(), json!(picked_labels));
        }
        let mut preview: Option<String> = None;
        if !asked.several && labels.len() == 1 {
            if let Some(label) = labels.first() {
                let option = list_of(&get(question, "options"))
                    .into_iter()
                    .find(|option| field_text(option, "label") == *label);
                let given = option
                    .map(|option| field_text(&option, "preview"))
                    .unwrap_or_default();
                if !given.is_empty() {
                    preview = Some(given);
                }
            }
        }
        if preview.is_some() || !notes.is_empty() {
            let mut entry = Map::new();
            if let Some(preview) = preview {
                entry.insert("preview".into(), Value::String(preview));
            }
            if !notes.is_empty() {
                entry.insert("notes".into(), Value::String(notes));
            }
            annotations.insert(key, Value::Object(entry));
        }
    }
    let mut out = Map::new();
    out.insert("outcome".into(), Value::String("accepted".into()));
    out.insert("answers".into(), Value::Object(answers));
    if !annotations.is_empty() {
        out.insert("annotations".into(), Value::Object(annotations));
    }
    Value::Object(out)
}

/// Whether an ask of this tool is one of the questions it asks, or a local choice.
fn asks_questions(tool: &str) -> bool {
    tool == "choice" || tool == "ask_user_question"
}

/// Maps the user's answer in the chat view to what Grok Build takes: the
/// answers to its questions (or a local choice), the plan's decision, or the
/// permission of a tool call.
pub fn grok_answer(ask: &ChatViewAsk, answer: &ChatViewAnswer) -> Value {
    if asks_questions(&ask.tool) {
        return ask_user_response(&ask.input, answer);
    }
    if ask.tool == "exit_plan_mode" {
        return if answer.allow {
            json!({ "outcome": "approved" })
        } else {
            json!({ "outcome": "abandoned" })
        };
    }
    if !answer.allow {
        return Value::String("reject_once".into());
    }
    if answer.always == Some(true) {
        Value::String("allow_always".into())
    } else {
        Value::String("allow_once".into())
    }
}

/// What Grok Build takes for a plan the user wants changed, by their words on it.
pub fn grok_plan_feedback(_ask: &ChatViewAsk, words: &str) -> Value {
    json!({ "outcome": "cancelled", "feedback": words })
}

/// A plan the session asks to approve, as the chat view shows it.
fn plan_card(input: &Fields) -> AskCard {
    let plan = field_text(input, "plan");
    AskCard::Plan {
        plan: (!plan.is_empty()).then_some(plan),
        modes: GROK_PLAN_MODES
            .iter()
            .map(|mode| mode.to_string())
            .collect(),
        edited: None,
        edits: false,
        stops: true,
        takes_words: false,
    }
}

/// What a call shows as: its canonical name, by the name Grok Build gives it and its protocol kind.
pub fn grok_tool_name(name: &str, kind: &str) -> String {
    let squeezed: String = name
        .to_lowercase()
        .chars()
        .filter(|c| !(c.is_whitespace() || *c == '_' || *c == '-'))
        .collect();
    match squeezed.as_str() {
        "bash" => return "Bash".into(),
        "shell" | "runcommand" | "runterminalcmd" | "runterminalcommand" | "executecommand"
        | "terminal" | "command" | "exec" => return "Shell".into(),
        "read" | "readfile" | "viewfile" => return "Read".into(),
        "edit" | "editfile" | "replaceinfile" | "searchreplace" => return "Edit".into(),
        "write" | "writefile" | "createfile" => return "Write".into(),
        "delete" | "deletefile" | "removefile" => return "Delete".into(),
        "listdir" | "listdirectory" | "ls" => return "ListDir".into(),
        "grep" => return "Grep".into(),
        "search" | "searchfiles" | "findinfile" => return "Search".into(),
        "glob" | "findfiles" => return "Glob".into(),
        "websearch" => return "WebSearch".into(),
        "webfetch" | "fetchurl" | "readurl" => return "WebFetch".into(),
        "task" | "subagent" | "agent" | "spawnagent" | "spawnsubagent" => return "Task".into(),
        "todowrite" | "todo" | "updateplan" => return "TodoWrite".into(),
        "askuserquestion" | "askquestion" => return "AskUserQuestion".into(),
        "exitplanmode" => return "ExitPlanMode".into(),
        _ => {}
    }
    match kind {
        "execute" => "Bash".into(),
        "read" => "Read".into(),
        "edit" => "Edit".into(),
        "delete" => "Delete".into(),
        "search" => "Search".into(),
        "fetch" => "WebFetch".into(),
        _ => {
            if name.is_empty() {
                "Tool".into()
            } else {
                title_case(name)
            }
        }
    }
}

/// A tool's name as a card shows it where its own says nothing more: `read_file` becomes `Read file`.
fn title_case(name: &str) -> String {
    static SEPARATORS: OnceLock<Regex> = OnceLock::new();
    let separators = SEPARATORS.get_or_init(|| Regex::new(r"[_-]+").expect("valid regex"));
    let words = separators.replace_all(name, " ").trim().to_string();
    if words.is_empty() {
        return name.to_string();
    }
    let mut chars = words.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => words,
    }
}

/// What came of a call for each file it changed, as attached in `result.result`.
fn edits_in(result: Option<&ToolResult>) -> Vec<FileEdits> {
    let Some(edits) = result
        .and_then(|result| result.result.as_ref())
        .map(fields_of)
        .and_then(|fields| fields.get("edits").cloned())
    else {
        return Vec::new();
    };
    let Value::Array(items) = edits else {
        return Vec::new();
    };
    items
        .iter()
        .map(|item| {
            let fields = fields_of(item);
            let number = |key: &str| {
                fields
                    .get(key)
                    .and_then(Value::as_f64)
                    .map(|n| n as i64)
                    .unwrap_or(0)
            };
            let places = match fields.get("places") {
                Some(Value::Array(list)) => list
                    .iter()
                    .map(|place| {
                        let place = fields_of(place);
                        EditPlace {
                            before: text_of(&get(&place, "before")),
                            after: text_of(&get(&place, "after")),
                        }
                    })
                    .collect(),
                _ => Vec::new(),
            };
            FileEdits {
                path: field_text(&fields, "path"),
                added: number("added"),
                removed: number("removed"),
                places,
            }
        })
        .collect()
}

/// What there is to see of the places changed in a file.
fn edited_file(edits: &FileEdits) -> (Option<String>, Option<LineCount>, Vec<ToolPart>) {
    (
        Some(edits.path.clone()),
        Some(LineCount {
            added: edits.added,
            removed: edits.removed,
        }),
        edits
            .places
            .iter()
            .map(|place| ToolPart::Edit {
                name: edits.path.clone(),
                before: place.before.clone(),
                after: place.after.clone(),
            })
            .collect(),
    )
}

fn push_pair(pairs: &mut Vec<(String, String)>, before: Value, after: Value) {
    let (old, next) = (text_of(&before), text_of(&after));
    if old != next {
        pairs.push((old, next));
    }
}

/// Differing texts of a change, by the names Grok Build's tools give them.
fn edit_pairs(given: &Fields) -> Vec<(String, String)> {
    let mut pairs: Vec<(String, String)> = Vec::new();
    if let Value::Array(edits) = get(given, "edits") {
        for entry in list_of(&Value::Array(edits)) {
            push_pair(
                &mut pairs,
                get(&entry, "old"),
                first_non_null(&entry, &["new", "newText", "replacement"]),
            );
        }
    }
    push_pair(
        &mut pairs,
        first_non_null(
            given,
            &["old_string", "oldText", "old_str", "old", "Target"],
        ),
        first_non_null(
            given,
            &["new_string", "newText", "new_str", "new", "Replacement"],
        ),
    );
    pairs
}

/// The file a tool call is about, as its input names it.
fn file_of(given: &Fields) -> Option<String> {
    let file = or_first(
        or_first(field_text(given, "file_path"), field_text(given, "path")),
        or_third(
            field_text(given, "filePath"),
            field_text(given, "file"),
            field_text(given, "target_file"),
        ),
    );
    (!file.is_empty()).then_some(file)
}

/// Arguments of a command, by the names tools give them.
fn command_of(given: &Fields) -> String {
    or_first(
        or_first(
            field_text(given, "command"),
            field_text(given, "CommandLine"),
        ),
        or_third(
            field_text(given, "cmd"),
            field_text(given, "script"),
            field_text(given, "commandLine"),
        ),
    )
}

fn collect_answer_map(raw: Option<&Value>, map: &mut HashMap<String, String>) {
    let Some(Value::Object(answers)) = raw else {
        return;
    };
    for (key, value) in answers {
        let texts: Vec<String> = match value {
            Value::Array(items) => items
                .iter()
                .map(text_of)
                .filter(|text| !text.is_empty())
                .collect(),
            other => {
                let text = text_of(other);
                if text.is_empty() {
                    Vec::new()
                } else {
                    vec![text]
                }
            }
        };
        let only = texts.len() == 1;
        let shown = texts
            .into_iter()
            .filter(|text| text != "Other" || only)
            .collect::<Vec<_>>()
            .join(", ");
        map.insert(key.clone(), shown);
    }
}

fn quoted_answer_pairs() -> &'static Regex {
    static PAIRS: OnceLock<Regex> = OnceLock::new();
    PAIRS.get_or_init(|| {
        Regex::new(r#""((?:\\.|[^"\\])+)"="((?:\\.|[^"\\])*)""#).expect("valid regex")
    })
}

fn unescape_quoted(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(ch) = chars.next() {
        if ch == '\\' {
            if let Some(next) = chars.next() {
                out.push(next);
            }
        } else {
            out.push(ch);
        }
    }
    out
}

/// A text as what the user reads of the answer to a question, by each question's text.
fn answers_from(result: &ToolResult) -> HashMap<String, String> {
    let mut map = HashMap::new();
    if let Some(meta) = result.result.as_ref().map(fields_of) {
        collect_answer_map(meta.get("answers"), &mut map);
        if !map.is_empty() {
            return map;
        }
    }
    if let Ok(parsed) = serde_json::from_str::<Value>(&result.text) {
        let parsed = fields_of(&parsed);
        collect_answer_map(parsed.get("answers"), &mut map);
        if !map.is_empty() {
            return map;
        }
    }
    for capture in quoted_answer_pairs().captures_iter(&result.text) {
        let key = capture
            .get(1)
            .map(|m| unescape_quoted(m.as_str()))
            .unwrap_or_default();
        let value = capture
            .get(2)
            .map(|m| unescape_quoted(m.as_str()))
            .unwrap_or_default();
        if !key.is_empty() {
            map.insert(key, value);
        }
    }
    map
}

fn approved_regex() -> &'static Regex {
    static APPROVED: OnceLock<Regex> = OnceLock::new();
    APPROVED.get_or_init(|| Regex::new(r"(?i)approved").expect("valid regex"))
}

/// What a plan's result says of the words the user gave on it, where they wanted it changed.
fn plan_feedback_of(result: Option<&ToolResult>) -> Option<(bool, String)> {
    let Some(result) = result else {
        return Some((false, String::new()));
    };
    if let Ok(parsed) = serde_json::from_str::<Value>(&result.text) {
        let parsed = fields_of(&parsed);
        match parsed.get("outcome").map(text_of).as_deref() {
            Some("approved") => return Some((true, String::new())),
            Some("cancelled") => {
                return Some((false, field_text(&parsed, "feedback").trim().to_string()))
            }
            Some("abandoned") => return Some((false, String::new())),
            _ => {}
        }
    }
    if !result.is_error {
        return Some((approved_regex().is_match(&result.text), String::new()));
    }
    Some((false, String::new()))
}

fn exit_note() -> &'static Regex {
    static NOTE: OnceLock<Regex> = OnceLock::new();
    NOTE.get_or_init(|| Regex::new(r"\n*\[exit code: (\d+)\]\s*$").expect("valid regex"))
}

struct CallBase {
    id: String,
    status: ToolStatus,
    pictures: Option<i64>,
    output: Vec<ToolPart>,
}

impl CallBase {
    fn make(
        &self,
        name: &str,
        subject: &str,
        file: Option<String>,
        lines: Option<LineCount>,
        parts: Option<Vec<ToolPart>>,
    ) -> Vec<ToolCall> {
        vec![ToolCall {
            id: self.id.clone(),
            name: name.to_string(),
            subject: first_line(subject),
            file,
            lines,
            status: self.status,
            writing: false,
            parts: parts.unwrap_or_else(|| self.output.clone()),
            changes: None,
            pictures: self.pictures,
            began: None,
            ended: None,
        }]
    }
}

/// What a call shows as in the chat view.
fn calls_of(use_: &ToolUse, result: Option<&ToolResult>, busy: bool) -> Vec<ToolCall> {
    let given = fields_of(&use_.input);
    let meta = result
        .and_then(|result| result.result.as_ref())
        .map(fields_of)
        .unwrap_or_default();
    let named = grok_tool_name(&use_.name, &field_text(&given, "kind"));
    let raw_text = result.map(|result| result.text.clone()).unwrap_or_default();
    let is_command = named == "Bash" || named == "Shell";
    let parsed = if is_command && result.is_some() {
        Some(exit_in(&raw_text, exit_note()))
    } else {
        None
    };
    let meta_exit = meta.get("exit").and_then(Value::as_f64).map(|n| n as i64);
    let exit = meta_exit.or_else(|| parsed.as_ref().and_then(|(_, exit)| *exit));
    let failed = result.is_some_and(|result| result.is_error)
        || (parsed.is_some() && exit.is_some_and(|code| code != 0));
    let said = parsed
        .as_ref()
        .map(|(output, _)| output.clone())
        .unwrap_or_else(|| raw_text.clone());
    let output = output_parts(&Value::String(said.clone()), failed);
    let status = if failed {
        ToolStatus::Failed
    } else if result.is_none() && busy {
        ToolStatus::Running
    } else {
        ToolStatus::Done
    };
    let base = CallBase {
        id: use_.id.clone(),
        status,
        pictures: result
            .and_then(|result| result.pictures)
            .filter(|count| *count > 0),
        output,
    };
    let file = file_of(&given);
    match named.as_str() {
        "Bash" | "Shell" => {
            let command = command_of(&given);
            let description = or_third(
                field_text(&given, "description"),
                field_text(&given, "toolSummary"),
                field_text(&given, "purpose"),
            );
            let language = if meta.get("shell").and_then(Value::as_str) == Some("ps1") {
                ShellLanguage::Ps1
            } else {
                ShellLanguage::Sh
            };
            let name = if named == "Shell" && language == ShellLanguage::Ps1 {
                "PowerShell"
            } else {
                "Bash"
            };
            let mut fields = Fields::new();
            fields.insert("command".into(), Value::String(command.clone()));
            fields.insert("description".into(), Value::String(description));
            let parts = command_parts(&fields, language, &Value::String(said), failed, exit);
            base.make(name, &command, None, None, Some(parts))
        }
        "Read" => {
            let parts = if failed {
                base.output.clone()
            } else {
                output_parts(&Value::String(raw_text.clone()), false)
            };
            base.make(
                "Read",
                file.as_deref().unwrap_or(""),
                file.clone(),
                None,
                Some(parts),
            )
        }
        "Edit" => {
            let edits = edits_in(result);
            let wrong = if failed {
                base.output.clone()
            } else {
                Vec::new()
            };
            if let Some(edits) = edits.first() {
                let (edited_path, lines, mut parts) = edited_file(edits);
                parts.extend(wrong);
                return base.make("Edit", &edits.path, edited_path, lines, Some(parts));
            }
            let pairs = edit_pairs(&given);
            let mut parts: Vec<ToolPart> = pairs
                .into_iter()
                .map(|(before, after)| ToolPart::Edit {
                    name: file.clone().unwrap_or_default(),
                    before,
                    after,
                })
                .collect();
            parts.extend(wrong);
            base.make(
                "Edit",
                file.as_deref().unwrap_or(""),
                file.clone(),
                None,
                Some(parts),
            )
        }
        "Write" => {
            let edits = edits_in(result);
            let wrong = if failed {
                base.output.clone()
            } else {
                Vec::new()
            };
            if let Some(edits) = edits.first() {
                if edits.places.iter().any(|place| !place.before.is_empty()) {
                    let (edited_path, lines, mut parts) = edited_file(edits);
                    parts.extend(wrong);
                    return base.make("Edit", &edits.path, edited_path, lines, Some(parts));
                }
            }
            let content = or_third(
                field_text(&given, "content"),
                field_text(&given, "file_text"),
                field_text(&given, "text"),
            );
            let lines = if result.is_none() || failed {
                None
            } else {
                new_lines(&content)
            };
            let mut parts: Vec<ToolPart> = if content.is_empty() {
                Vec::new()
            } else {
                vec![ToolPart::Code {
                    text: content,
                    name: file.clone().unwrap_or_default(),
                }]
            };
            parts.extend(wrong);
            base.make(
                "Write",
                file.as_deref().unwrap_or(""),
                file.clone(),
                lines,
                Some(parts),
            )
        }
        "Delete" => {
            let edits = edits_in(result);
            let wrong = if failed {
                base.output.clone()
            } else {
                Vec::new()
            };
            if let Some(edits) = edits.first() {
                let (edited_path, lines, mut parts) = edited_file(edits);
                parts.extend(wrong);
                return base.make("Delete", &edits.path, edited_path, lines, Some(parts));
            }
            base.make(
                "Delete",
                file.as_deref().unwrap_or(""),
                file.clone(),
                None,
                Some(wrong),
            )
        }
        "ListDir" => {
            let dir = or_third(
                field_text(&given, "path"),
                field_text(&given, "directory"),
                field_text(&given, "DirectoryPath"),
            );
            let listed = (!dir.is_empty()).then(|| dir.clone());
            base.make("ListDir", &dir, listed, None, None)
        }
        "Grep" | "Search" => {
            let subject = first_non_null(&given, &["pattern", "query", "regex"]);
            let mut parts = Vec::new();
            if !given.is_empty() {
                parts.push(input_part(&given));
            }
            parts.extend(base.output.clone());
            base.make(&named, &text_of(&subject), None, None, Some(parts))
        }
        "Glob" => {
            let subject = first_non_null(&given, &["pattern", "patterns", "glob"]);
            base.make("Glob", &text_of(&subject), None, None, None)
        }
        "WebSearch" => {
            let queries: Vec<String> = match get(&given, "queries") {
                Value::Array(items) => items.iter().map(text_of).collect(),
                _ => Vec::new(),
            };
            let text = if queries.is_empty() {
                field_text(&given, "query")
            } else {
                queries.join(", ")
            };
            let parts = if failed {
                base.output.clone()
            } else if raw_text.trim().is_empty() {
                Vec::new()
            } else {
                vec![ToolPart::Prose { text: raw_text }]
            };
            base.make("Web search", &text, None, None, Some(parts))
        }
        "WebFetch" => base.make(
            "WebFetch",
            &field_text(&given, "url"),
            None,
            None,
            Some(base.output.clone()),
        ),
        "Task" => {
            let prompt = or_first(
                field_text(&given, "prompt"),
                field_text(&given, "instructions"),
            );
            let subject = or_third(
                field_text(&given, "description"),
                field_text(&given, "role"),
                prompt.clone(),
            );
            let mut parts = Vec::new();
            if !prompt.is_empty() {
                parts.push(ToolPart::Prose { text: prompt });
            }
            if !raw_text.trim().is_empty() {
                parts.extend(base.output.clone());
            }
            base.make("Agent", &subject, None, None, Some(parts))
        }
        "TodoWrite" => {
            let items = match get(&given, "todos") {
                Value::Array(items) => Value::Array(items),
                _ => first_non_null(&given, &["steps", "items", "plan"]),
            };
            let todos: Vec<Todo> = list_of(&items)
                .iter()
                .map(|todo| {
                    let text = first_non_null(todo, &["content", "title", "text", "step"]);
                    todo_of(&text, &get(todo, "status"))
                })
                .collect();
            if failed {
                base.make("TodoWrite", "", None, None, Some(Vec::new()))
            } else {
                let (subject, parts) = todo_list(todos);
                base.make("TodoWrite", &subject, None, None, Some(parts))
            }
        }
        "AskUserQuestion" => {
            // Asked as an ask card, the questions show there; in the rows they show once answered.
            if result.is_none() {
                return Vec::new();
            }
            let first = list_of(&get(&given, "questions")).into_iter().next();
            let subject = first
                .map(|question| field_text(&question, "question"))
                .unwrap_or_default();
            base.make("AskUserQuestion", &subject, None, None, None)
        }
        "ExitPlanMode" => {
            let plan = or_first(
                field_text(&given, "plan"),
                field_text(&given, "planContent"),
            );
            let mut parts = Vec::new();
            if !plan.is_empty() {
                parts.push(ToolPart::Prose { text: plan.clone() });
            }
            if failed {
                parts.extend(base.output.clone());
            }
            base.make("ExitPlanMode", &plan, None, None, Some(parts))
        }
        _ => {
            let edits = edits_in(result);
            if let Some(edits) = edits.first() {
                let (edited_path, lines, mut parts) = edited_file(edits);
                if failed {
                    parts.extend(base.output.clone());
                }
                return base.make("Edit", &edits.path, edited_path, lines, Some(parts));
            }
            let fallback_title = field_text(&meta, "title");
            let subject = or_first(subject_of(&given), fallback_title);
            let mut parts = Vec::new();
            if !given.is_empty() {
                parts.push(input_part(&given));
            }
            parts.extend(base.output.clone());
            base.make(&tool_name(&use_.name), &subject, None, None, Some(parts))
        }
    }
}

struct GrokReader {
    busy: bool,
}

impl RowReader for GrokReader {
    fn message(&self, id: &str, text: &str) -> Option<ChatViewItem> {
        Some(ChatViewItem::Message {
            id: id.to_string(),
            text: text.to_string(),
            at: None,
            rewinds: None,
        })
    }

    fn calls(&self, use_: &ToolUse, result: Option<&ToolResult>) -> Vec<ToolCall> {
        calls_of(use_, result, self.busy)
    }

    fn plan(&self, use_: &ToolUse, result: Option<&ToolResult>) -> Option<PlanCall> {
        let given = fields_of(&use_.input);
        let tool = grok_tool_name(&use_.name, &field_text(&given, "kind"));
        if tool != "ExitPlanMode" {
            return None;
        }
        let text = or_first(
            field_text(&given, "plan"),
            field_text(&given, "planContent"),
        );
        let decision = plan_feedback_of(result)?;
        Some(PlanCall {
            text,
            approved: decision.0,
            mode: None,
        })
    }

    fn questions(&self, use_: &ToolUse, result: Option<&ToolResult>) -> Option<AnsweredQuestions> {
        let given = fields_of(&use_.input);
        if grok_tool_name(&use_.name, &field_text(&given, "kind")) != "AskUserQuestion" {
            return None;
        }
        let questions = questions_in(&given);
        if questions.is_empty() {
            return None;
        }
        let Some(result) = result else {
            return Some(AnsweredQuestions {
                questions,
                answers: None,
            });
        };
        let answers = answers_from(result);
        if answers.is_empty() {
            return Some(if result.is_error {
                unanswered(&questions)
            } else {
                AnsweredQuestions {
                    answers: Some(vec![String::new(); questions.len()]),
                    questions,
                }
            });
        }
        let said = list_of(&get(&given, "questions"))
            .iter()
            .map(|question| {
                answers
                    .get(&field_text(question, "question"))
                    .cloned()
                    .unwrap_or_default()
            })
            .collect();
        Some(AnsweredQuestions {
            questions,
            answers: Some(said),
        })
    }

    fn words(&self, use_: &ToolUse, result: &ToolResult) -> String {
        let given = fields_of(&use_.input);
        if grok_tool_name(&use_.name, &field_text(&given, "kind")) != "ExitPlanMode" {
            return String::new();
        }
        match plan_feedback_of(Some(result)) {
            Some((approved, words)) if !approved => words,
            _ => String::new(),
        }
    }
}

/// The conversation of `rows`: what the user and Grok Build wrote, what it
/// thought, and in between the tool calls it made one after the other, each
/// with what came of it. While `busy`, a call nothing came of yet runs.
pub fn grok_items(rows: &[ChatViewRow], busy: bool) -> Vec<ChatViewItem> {
    items_of(rows, &GrokReader { busy })
}

/// What Grok Build asks, as the chat view shows it.
pub fn grok_ask_card(ask: &ChatViewAsk) -> AskCard {
    let input = &ask.input;
    let first = list_of(&get(input, "questions")).into_iter().next();
    if asks_questions(&ask.tool) {
        if let Some(first) = &first {
            let passes = first.contains_key("current");
            return AskCard::Questions {
                questions: questions_in(input),
                passes,
            };
        }
    }
    if ask.tool == "exit_plan_mode" {
        return plan_card(input);
    }
    let given = fields_of(&get(input, "given"));
    let use_ = ToolUse {
        id: ask.id.to_string(),
        name: ask.tool.clone(),
        input: Value::Object(given.clone()),
        began: None,
        ended: None,
    };
    let calls: Vec<ToolCall> = calls_of(&use_, None, false)
        .iter()
        .flat_map(per_file)
        .map(|mut call| {
            let mut parts = call.parts.clone();
            parts.extend(unsaid_parts(&call, &given));
            call.parts = parts;
            call
        })
        .collect();
    let always_option =
        ask.suggestions.iter().map(fields_of).find(|suggestion| {
            suggestion.get("kind").and_then(Value::as_str) == Some("allow_always")
        });
    let always = always_option.map(|option| {
        let name = field_text(&option, "name");
        AlwaysAllowed::These {
            these: vec![if name.is_empty() {
                tool_name(&ask.tool)
            } else {
                name
            }],
            session: true,
        }
    });
    AskCard::Approval { calls, always }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tool_use(id: &str, name: &str, input: Value) -> ToolUse {
        ToolUse {
            id: id.to_string(),
            name: name.to_string(),
            input,
            began: None,
            ended: None,
        }
    }

    fn call_rows(use_: ToolUse, result: Option<ToolResult>) -> Vec<ChatViewRow> {
        let id = use_.id.clone();
        let mut rows = vec![ChatViewRow {
            id: format!("{id}/call"),
            role: RowRole::Assistant,
            text: String::new(),
            at: None,
            rewinds: None,
            began: None,
            ended: None,
            level: None,
            detail: None,
            took: None,
            asked: None,
            uses: Some(vec![use_]),
            results: None,
        }];
        if let Some(result) = result {
            rows.push(ChatViewRow {
                id: format!("{id}/result"),
                role: RowRole::User,
                text: String::new(),
                at: None,
                rewinds: None,
                began: None,
                ended: None,
                level: None,
                detail: None,
                took: None,
                asked: None,
                uses: None,
                results: Some(vec![result]),
            });
        }
        rows
    }

    fn result_of(id: &str, text: &str, is_error: bool, result: Option<Value>) -> ToolResult {
        ToolResult {
            id: id.to_string(),
            text: text.to_string(),
            is_error,
            result,
            pictures: None,
            began: None,
            ended: None,
            mode: None,
        }
    }

    fn first_calls(items: Vec<ChatViewItem>) -> Vec<ToolCall> {
        match items.into_iter().next() {
            Some(ChatViewItem::Calls { calls, .. }) => calls,
            other => panic!("expected calls, got {other:?}"),
        }
    }

    fn ask(id: i64, tool: &str, input: Value, suggestions: Vec<Value>) -> ChatViewAsk {
        ChatViewAsk {
            id,
            tool: tool.to_string(),
            input: input.as_object().cloned().unwrap_or_default(),
            agent: None,
            suggestions,
            skips: None,
            edited: None,
        }
    }

    fn answer(allow: bool, always: Option<bool>, answers: Option<Value>) -> ChatViewAnswer {
        ChatViewAnswer {
            allow,
            always,
            answers: answers.and_then(|value| value.as_object().cloned()),
            mode: None,
        }
    }

    fn tool_call(name: &str, kind: &str, input: Value) -> ToolUse {
        let mut fields = input.as_object().cloned().unwrap_or_default();
        if !kind.is_empty() {
            fields.insert("kind".into(), Value::String(kind.to_string()));
        }
        tool_use("c1", name, Value::Object(fields))
    }

    #[test]
    fn names_calls_by_name_and_kind() {
        assert_eq!(grok_tool_name("bash", ""), "Bash");
        assert_eq!(grok_tool_name("run_terminal_cmd", ""), "Shell");
        assert_eq!(grok_tool_name("run_terminal_command", ""), "Shell");
        assert_eq!(grok_tool_name("read_file", ""), "Read");
        assert_eq!(grok_tool_name("search_replace", ""), "Edit");
        assert_eq!(grok_tool_name("search_files", ""), "Search");
        assert_eq!(grok_tool_name("write_file", "edit"), "Write");
        assert_eq!(grok_tool_name("spawn_subagent", ""), "Task");
        assert_eq!(grok_tool_name("", "execute"), "Bash");
        assert_eq!(grok_tool_name("", "fetch"), "WebFetch");
        assert_eq!(grok_tool_name("my_tool", ""), "My tool");
        assert_eq!(grok_tool_name("", ""), "Tool");
    }

    #[test]
    fn renders_bash_with_exit_code_and_meta() {
        let rows = call_rows(
            tool_call(
                "bash",
                "",
                json!({ "command": "ls -la", "description": "List files" }),
            ),
            Some(result_of(
                "c1",
                "a.txt\n[exit code: 2]",
                false,
                Some(json!({ "exit": 0, "shell": "sh" })),
            )),
        );
        let items = grok_items(&rows, false);
        let calls = first_calls(items);
        assert_eq!(calls[0].name, "Bash");
        assert_eq!(calls[0].subject, "ls -la");
        assert_eq!(calls[0].status, ToolStatus::Done);
        assert!(calls[0]
            .parts
            .iter()
            .any(|part| matches!(part, ToolPart::Command { text, .. } if text == "ls -la")));
        assert!(!calls[0].parts.iter().any(
            |part| matches!(part, ToolPart::Output { text, .. } if text.contains("exit code"))
        ));
    }

    #[test]
    fn renders_edits_from_diff_blocks() {
        let rows = call_rows(
            tool_call("edit", "edit", json!({ "path": "src/a.ts" })),
            Some(result_of(
                "c1",
                "",
                false,
                Some(json!({
                    "edits": [{
                        "path": "src/a.ts",
                        "added": 1,
                        "removed": 1,
                        "places": [{ "before": "old", "after": "new" }],
                    }]
                })),
            )),
        );
        let calls = first_calls(grok_items(&rows, false));
        assert_eq!(calls[0].name, "Edit");
        assert_eq!(calls[0].file.as_deref(), Some("src/a.ts"));
        assert_eq!(
            calls[0].lines,
            Some(LineCount {
                added: 1,
                removed: 1
            })
        );
        assert!(calls[0]
            .parts
            .iter()
            .any(|part| matches!(part, ToolPart::Edit { before, after, .. } if before == "old" && after == "new")));
    }

    #[test]
    fn edits_of_diffs_counts_lines() {
        let edits = grok_edits_of(&[GrokDiff {
            path: "a.ts".into(),
            old_text: Some("a\n".into()),
            new_text: "a\nb\n".into(),
        }]);
        assert_eq!(edits.len(), 1);
        assert_eq!(edits[0].added, 1);
        assert_eq!(edits[0].removed, 0);
    }

    #[test]
    fn running_calls_show_as_running() {
        let rows = call_rows(
            tool_call("read_file", "read", json!({ "file_path": "a.ts" })),
            None,
        );
        let calls = first_calls(grok_items(&rows, true));
        assert_eq!(calls[0].name, "Read");
        assert_eq!(calls[0].status, ToolStatus::Running);
    }

    #[test]
    fn asks_questions_and_maps_answers() {
        let ask = ask(
            1,
            "ask_user_question",
            json!({
                "questions": [
                    {
                        "question": "Which color?",
                        "header": "Color",
                        "options": [
                            { "label": "Red", "description": "Warm", "preview": "R" },
                            { "label": "Blue", "description": "Cool" },
                        ],
                    },
                    {
                        "question": "What else?",
                        "multiSelect": true,
                        "options": [ { "label": "A" }, { "label": "B" } ],
                    },
                ]
            }),
            vec![],
        );
        match grok_ask_card(&ask) {
            AskCard::Questions { questions, passes } => {
                assert!(!passes);
                assert_eq!(questions.len(), 2);
                assert_eq!(questions[0].options[0].preview.as_deref(), Some("R"));
                assert!(questions[1].several);
            }
            other => panic!("expected questions, got {other:?}"),
        }
        let said = grok_answer(
            &ask,
            &answer(
                true,
                None,
                Some(json!({ "Which color?": "Red", "What else?": "A, B, more" })),
            ),
        );
        assert_eq!(said["outcome"], "accepted");
        assert_eq!(said["answers"]["Which color?"], json!(["Red"]));
        assert_eq!(said["answers"]["What else?"], json!(["A", "B", "Other"]));
        assert_eq!(said["annotations"]["Which color?"]["preview"], "R");
        assert_eq!(said["annotations"]["What else?"]["notes"], "more");
        assert_eq!(
            grok_answer(&ask, &answer(false, None, None))["outcome"],
            "cancelled"
        );
    }

    #[test]
    fn asks_free_text_only_as_other_and_skips_unanswered() {
        let ask = ask(
            2,
            "ask_user_question",
            json!({ "questions": [ { "question": "Name?" }, { "question": "Skipped?" } ] }),
            vec![],
        );
        let said = grok_answer(&ask, &answer(true, None, Some(json!({ "Name?": "Hoot" }))));
        assert_eq!(said["answers"]["Name?"], json!(["Other"]));
        assert_eq!(said["answers"]["Skipped?"], Value::Null);
        assert_eq!(said["annotations"]["Name?"]["notes"], "Hoot");
    }

    #[test]
    fn plan_card_and_its_outcomes() {
        let ask = ask(
            3,
            "exit_plan_mode",
            json!({ "plan": "Do the thing" }),
            vec![],
        );
        match grok_ask_card(&ask) {
            AskCard::Plan {
                plan,
                modes,
                stops,
                takes_words,
                ..
            } => {
                assert_eq!(plan.as_deref(), Some("Do the thing"));
                assert_eq!(modes, vec!["default", "auto", "bypassPermissions"]);
                assert!(stops);
                assert!(!takes_words);
            }
            other => panic!("expected plan, got {other:?}"),
        }
        assert_eq!(
            grok_answer(&ask, &answer(true, None, None))["outcome"],
            "approved"
        );
        assert_eq!(
            grok_answer(&ask, &answer(false, None, None))["outcome"],
            "abandoned"
        );
        assert_eq!(
            grok_plan_feedback(&ask, "smaller"),
            json!({ "outcome": "cancelled", "feedback": "smaller" })
        );
    }

    #[test]
    fn approval_card_carries_given_and_always_suggestion() {
        let ask = ask(
            4,
            "bash",
            json!({ "given": { "command": "rm -rf build" } }),
            vec![json!({ "kind": "allow_always", "name": "Bash" })],
        );
        match grok_ask_card(&ask) {
            AskCard::Approval { calls, always } => {
                assert_eq!(calls[0].name, "Bash");
                assert_eq!(calls[0].subject, "rm -rf build");
                assert_eq!(
                    always,
                    Some(AlwaysAllowed::These {
                        these: vec!["Bash".into()],
                        session: true,
                    })
                );
            }
            other => panic!("expected approval, got {other:?}"),
        }
        assert_eq!(
            grok_answer(&ask, &answer(true, Some(true), None)),
            json!("allow_always")
        );
        assert_eq!(
            grok_answer(&ask, &answer(true, None, None)),
            json!("allow_once")
        );
        assert_eq!(
            grok_answer(&ask, &answer(false, None, None)),
            json!("reject_once")
        );
    }

    #[test]
    fn choice_card_passes_its_current_value() {
        let ask = ask(
            5,
            "choice",
            json!({ "questions": [ { "question": "Model", "current": "a", "options": [{ "label": "a" }, { "label": "b" }] } ] }),
            vec![],
        );
        match grok_ask_card(&ask) {
            AskCard::Questions { passes, .. } => assert!(passes),
            other => panic!("expected questions, got {other:?}"),
        }
    }

    #[test]
    fn plan_calls_show_as_plan_with_words() {
        let rows = call_rows(
            tool_call("exit_plan_mode", "", json!({ "plan": "Step one" })),
            Some(result_of(
                "c1",
                r#"{"outcome":"cancelled","feedback":"smaller"}"#,
                false,
                None,
            )),
        );
        let items = grok_items(&rows, false);
        assert!(items
            .iter()
            .any(|item| matches!(item, ChatViewItem::Plan { approved, .. } if !approved)));
        assert!(items
            .iter()
            .any(|item| matches!(item, ChatViewItem::Message { text, .. } if text == "smaller")));
    }

    #[test]
    fn answered_questions_read_structured_meta_and_plain_summary() {
        let use_ = tool_call(
            "ask_user_question",
            "",
            json!({
                "questions": [{
                    "question": "Pick a color?",
                    "header": "Color",
                    "options": [{ "label": "Blue" }, { "label": "Red" }],
                }]
            }),
        );
        let structured = grok_items(
            &call_rows(
                use_.clone(),
                Some(result_of(
                    "c1",
                    r#"User has answered your questions: "Pick a color?"="Blue"."#,
                    false,
                    Some(json!({ "answers": { "Pick a color?": ["Blue"] } })),
                )),
            ),
            false,
        );
        assert!(structured.iter().any(|item| matches!(
            item,
            ChatViewItem::Questions { answers: Some(answers), .. } if answers == &vec!["Blue".to_string()]
        )));

        let summary = grok_items(
            &call_rows(
                use_,
                Some(result_of(
                    "c1",
                    r#"User has answered your questions: "Pick a color?"="Blue". You can now continue."#,
                    false,
                    None,
                )),
            ),
            false,
        );
        assert!(summary.iter().any(|item| matches!(
            item,
            ChatViewItem::Questions { answers: Some(answers), .. } if answers == &vec!["Blue".to_string()]
        )));
    }
}
