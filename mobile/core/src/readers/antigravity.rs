//! Antigravity CLI's conversation as a chat view shows it: what its rows and
//! tools are to the reader, and what it asks to be allowed or chosen. Port of
//! `src/shared/antigravity-conversation.ts`.

use std::sync::OnceLock;

use regex::Regex;
use serde_json::{json, Value};

use crate::chat::questions::picked_in;
use crate::chat::types::*;
use crate::readers::parts::*;

/// Normalizes a file path reported by `agy acp`: on Windows, completed tool
/// updates and diff blocks often prefix drive paths with a leading slash.
pub fn normalize_antigravity_path(file_path: &str) -> String {
    static LEADING: OnceLock<Regex> = OnceLock::new();
    let leading = LEADING.get_or_init(|| Regex::new(r"^/[A-Za-z]:[\\/]").expect("valid regex"));
    let trimmed = file_path.trim();
    if leading.is_match(trimmed) {
        trimmed[1..].to_string()
    } else {
        trimmed.to_string()
    }
}

fn get(fields: &Fields, key: &str) -> Value {
    fields.get(key).cloned().unwrap_or(Value::Null)
}

fn or_first(first: String, second: String) -> String {
    if !first.is_empty() {
        first
    } else {
        second
    }
}

fn nullish(fields: &Fields, first: &str, second: &str) -> Value {
    match fields.get(first) {
        Some(value) if !value.is_null() => value.clone(),
        _ => get(fields, second),
    }
}

/// A diff block emitted in an ACP `tool_call` / `tool_call_update` content list.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AntigravityDiff {
    pub path: String,
    pub old_text: Option<String>,
    pub new_text: String,
}

/// What a tool did to a file: the places it changed, as they were and as they are.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileEdits {
    pub path: String,
    pub added: i64,
    pub removed: i64,
    pub places: Vec<EditPlace>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EditPlace {
    pub before: String,
    pub after: String,
}

/// Computes per-file edit summaries and diff snippets from ACP diff content blocks.
pub fn antigravity_edits_of(diffs: &[AntigravityDiff]) -> Vec<FileEdits> {
    let mut files: Vec<FileEdits> = Vec::new();
    let mut index: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for diff in diffs {
        let name = normalize_antigravity_path(&diff.path);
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

fn step_status(status: &str) -> TodoStatus {
    match status {
        "in_progress" => TodoStatus::Now,
        "done" | "completed" => TodoStatus::Done,
        "skipped" | "failed" | "cancelled" => TodoStatus::Dropped,
        _ => TodoStatus::Open,
    }
}

const ANTIGRAVITY_SUBJECTS: [&str; 12] = [
    "CommandLine",
    "toolSummary",
    "Path",
    "DirectoryPath",
    "SearchDirectory",
    "Pattern",
    "Query",
    "Url",
    "Role",
    "Description",
    "Prompt",
    "ScriptPath",
];

fn antigravity_subject(given: &Fields, fallback: &str) -> String {
    for key in ANTIGRAVITY_SUBJECTS {
        let text = field_text(given, key);
        if !text.trim().is_empty() {
            return text;
        }
    }
    let subject = subject_of(given);
    if !subject.is_empty() {
        subject
    } else {
        fallback.to_string()
    }
}

fn command_header() -> &'static Regex {
    static HEADER: OnceLock<Regex> = OnceLock::new();
    HEADER.get_or_init(|| {
        Regex::new(r"^Command exited with code (\d+)\.\r?\n\r?\n(?:Command output:\r?\n|No output from the command\.)?")
            .expect("valid regex")
    })
}

fn read_header() -> &'static Regex {
    static HEADER: OnceLock<Regex> = OnceLock::new();
    HEADER.get_or_init(|| Regex::new(r"^Showing lines \d+-\d+ of \d+\r?\n").expect("valid regex"))
}

/// Parses `run_command` output and exit code from tool result text and structured metadata.
fn parse_command_output(text: &str, meta: &Fields) -> (String, Option<i64>) {
    let meta_exit = meta.get("exit").and_then(Value::as_f64).map(|n| n as i64);
    match command_header().captures(text) {
        None => (text.to_string(), meta_exit),
        Some(captures) => {
            let exit = meta_exit.or_else(|| captures[1].parse::<i64>().ok());
            let matched = captures.get(0).map(|m| m.end()).unwrap_or(0);
            (text[matched..].to_string(), exit)
        }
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
                path: text_of(&get(&fields, "path")),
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

/// Code to show for a file, if non-empty.
fn code_parts(text: &Value, name: &str) -> Vec<ToolPart> {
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

/// Questions from a local slash-command picker ask (such as `/model`, `/effort`, `/mode`).
fn questions_in(input: &Fields) -> Vec<AskedQuestion> {
    list_of(&get(input, "questions"))
        .iter()
        .map(|question| {
            let text = [field_text(question, "question"), field_text(question, "detail")]
                .into_iter()
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join("\n\n");
            let options = list_of(&get(question, "options"))
                .iter()
                .map(|option| QuestionOption {
                    label: field_text(option, "label"),
                    description: field_text(option, "description"),
                    preview: None,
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
    let raw_text = result.map(|result| result.text.clone()).unwrap_or_default();
    let is_command = use_.name == "run_command";
    let parsed_command = if is_command {
        Some(parse_command_output(&raw_text, &meta))
    } else {
        None
    };
    let failed = result.is_some_and(|result| result.is_error)
        || parsed_command
            .as_ref()
            .is_some_and(|(_, exit)| exit.is_some_and(|exit| exit != 0));
    let output = output_parts(&Value::String(raw_text.clone()), failed);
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
        pictures: result.and_then(|result| result.pictures).filter(|count| *count > 0),
        output: output.clone(),
    };
    let raw_file = or_first(
        or_first(field_text(&given, "Path"), field_text(&given, "path")),
        field_text(&given, "file_path"),
    );
    let file: Option<String> = if raw_file.is_empty() {
        None
    } else {
        Some(normalize_antigravity_path(&raw_file))
    };

    match use_.name.as_str() {
        "run_command" => {
            let command = or_first(field_text(&given, "CommandLine"), field_text(&given, "command"));
            let description = or_first(
                field_text(&given, "toolSummary"),
                field_text(&given, "description"),
            );
            let language = if meta.get("shell") == Some(&Value::String("ps1".to_string())) {
                ShellLanguage::Ps1
            } else {
                ShellLanguage::Sh
            };
            let name = if language == ShellLanguage::Ps1 {
                "PowerShell"
            } else {
                "Shell"
            };
            let (said, exit) = parsed_command.expect("parsed for run_command");
            let mut command_fields = Fields::new();
            command_fields.insert("command".into(), Value::String(command.clone()));
            command_fields.insert("description".into(), Value::String(description));
            let parts = command_parts(
                &command_fields,
                language,
                &Value::String(said),
                failed,
                exit,
            );
            base.make(name, &command, None, None, Some(parts))
        }
        "read_file" => {
            let parts = if failed {
                output
            } else {
                let without = read_header().replace(&raw_text, "").into_owned();
                output_parts(&Value::String(without), false)
            };
            base.make(
                "Read",
                file.as_deref().unwrap_or(""),
                file.clone(),
                None,
                Some(parts),
            )
        }
        "edit_file" => {
            let edits = edits_in(result);
            let wrong = if failed { output } else { Vec::new() };
            if let Some(edits) = edits.first() {
                let (edited_file_path, lines, mut parts) = edited_file(edits);
                parts.extend(wrong);
                return base.make(
                    "Edit",
                    &edits.path,
                    edited_file_path,
                    lines,
                    Some(parts),
                );
            }
            let pairs = match given.get("Edits") {
                Some(Value::Array(_)) => list_of(&get(&given, "Edits")),
                _ => {
                    let mut pair = Fields::new();
                    if let Some(value) = given.get("Target") {
                        pair.insert("Target".into(), value.clone());
                    }
                    if let Some(value) = given.get("Replacement") {
                        pair.insert("Replacement".into(), value.clone());
                    }
                    vec![pair]
                }
            };
            let mut parts: Vec<ToolPart> = Vec::new();
            for pair in pairs {
                let before = field_text(&pair, "Target");
                let after = field_text(&pair, "Replacement");
                if before != after {
                    parts.push(ToolPart::Edit {
                        name: file.clone().unwrap_or_default(),
                        before,
                        after,
                    });
                }
            }
            parts.extend(wrong);
            base.make("Edit", file.as_deref().unwrap_or(""), file.clone(), None, Some(parts))
        }
        "write_file" => {
            let edits = edits_in(result);
            let wrong = if failed { output.clone() } else { Vec::new() };
            if let Some(edits) = edits.first() {
                if edits.places.iter().any(|place| !place.before.is_empty()) {
                    let (edited_file_path, lines, mut parts) = edited_file(edits);
                    parts.extend(wrong);
                    return base.make(
                        "Edit",
                        &edits.path,
                        edited_file_path,
                        lines,
                        Some(parts),
                    );
                }
            }
            let content = or_first(field_text(&given, "Content"), field_text(&given, "content"));
            let lines = if result.is_none() || failed {
                None
            } else {
                new_lines(&content)
            };
            let mut parts = code_parts(
                &Value::String(content),
                file.as_deref().unwrap_or(""),
            );
            parts.extend(wrong);
            base.make(
                "Write",
                file.as_deref().unwrap_or(""),
                file.clone(),
                lines,
                Some(parts),
            )
        }
        "search_web" => {
            let text = raw_text.trim();
            let parts = if failed {
                output
            } else if text.is_empty() {
                Vec::new()
            } else {
                vec![ToolPart::Prose {
                    text: text.to_string(),
                }]
            };
            base.make(
                "Web search",
                &text_of(&get(&given, "query")),
                None,
                None,
                Some(parts),
            )
        }
        "read_url_content" | "fetch_url" => {
            let subject = nullish(&given, "Url", "url");
            base.make("WebFetch", &text_of(&subject), None, None, None)
        }
        "find_by_name" => {
            let subject = match given.get("Pattern") {
                Some(value) if !value.is_null() => value.clone(),
                _ => match given.get("pattern") {
                    Some(value) if !value.is_null() => value.clone(),
                    _ => get(&given, "SearchDirectory"),
                },
            };
            base.make("Glob", &text_of(&subject), None, None, None)
        }
        "grep_search" => {
            let subject = match given.get("Query") {
                Some(value) if !value.is_null() => value.clone(),
                _ => match given.get("query") {
                    Some(value) if !value.is_null() => value.clone(),
                    _ => get(&given, "pattern"),
                },
            };
            base.make("Grep", &text_of(&subject), None, None, None)
        }
        "list_dir" => {
            let dir = normalize_antigravity_path(&or_first(
                field_text(&given, "DirectoryPath"),
                field_text(&given, "path"),
            ));
            base.make("List", &dir, None, None, None)
        }
        "update_steps" => {
            let todos: Vec<Todo> = list_of(&get(&given, "steps"))
                .iter()
                .map(|step| Todo {
                    text: field_text(step, "title").trim().to_string(),
                    status: step_status(&field_text(step, "status")),
                })
                .collect();
            if failed {
                base.make("TodoWrite", "", None, None, None)
            } else {
                let (subject, parts) = todo_list(todos);
                base.make("TodoWrite", &subject, None, None, Some(parts))
            }
        }
        "invoke_subagent" => {
            let prompt = field_text(&given, "Prompt");
            let role = field_text(&given, "Role");
            let subject = if role.is_empty() { prompt.clone() } else { role };
            let mut parts = Vec::new();
            if !prompt.is_empty() {
                parts.push(ToolPart::Prose { text: prompt });
            }
            if !raw_text.trim().is_empty() {
                parts.extend(output);
            }
            base.make("Agent", &subject, None, None, Some(parts))
        }
        "run_workflow" => {
            let subject = or_first(
                field_text(&given, "Description"),
                field_text(&given, "ScriptPath"),
            );
            base.make("Agent", &subject, None, None, None)
        }
        "ask_question" => {
            // `agy acp` prints the formatted question right after as an assistant message;
            // hide the raw tool card while it waits for the user's reply.
            if result.is_none() {
                return Vec::new();
            }
            let first = list_of(&get(&given, "questions")).into_iter().next();
            let subject = first
                .map(|question| field_text(&question, "question"))
                .unwrap_or_default();
            base.make("AskUserQuestion", &subject, None, None, None)
        }
        _ => {
            let edits = edits_in(result);
            if let Some(edits) = edits.first() {
                let (edited_file_path, lines, mut parts) = edited_file(edits);
                if failed {
                    parts.extend(output);
                }
                return base.make(
                    "Edit",
                    &edits.path,
                    edited_file_path,
                    lines,
                    Some(parts),
                );
            }
            let fallback_title = field_text(&meta, "title");
            let subject = antigravity_subject(&given, &fallback_title);
            let mut parts = Vec::new();
            if !given.is_empty() {
                parts.push(input_part(&given));
            }
            parts.extend(output);
            base.make(
                &tool_name(&use_.name),
                &subject,
                None,
                None,
                Some(parts),
            )
        }
    }
}

struct AntigravityReader {
    busy: bool,
}

impl RowReader for AntigravityReader {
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
}

/// The conversation of `rows`: what the user and Antigravity wrote, what it
/// thought, and the tool calls it made, each with what came of it.
pub fn antigravity_items(rows: &[ChatViewRow], busy: bool) -> Vec<ChatViewItem> {
    items_of(rows, &AntigravityReader { busy })
}

/// What Antigravity asks, as the chat view shows it.
pub fn antigravity_ask_card(ask: &ChatViewAsk) -> AskCard {
    let input = &ask.input;
    let first = list_of(&get(input, "questions")).into_iter().next();
    if ask.tool == "choice" {
        if let Some(first) = &first {
            let passes = first.contains_key("current");
            return AskCard::Questions {
                questions: questions_in(input),
                passes,
            };
        }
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
    let always_option = ask
        .suggestions
        .iter()
        .map(fields_of)
        .find(|suggestion| suggestion.get("kind").and_then(Value::as_str) == Some("allow_always"));
    let always = always_option.map(|option| AlwaysAllowed::These {
        these: vec![or_first(
            field_text(&option, "name"),
            tool_name(&ask.tool),
        )],
        session: true,
    });
    AskCard::Approval { calls, always }
}

/// Maps the user's chat-view answer back to what the Antigravity session expects.
pub fn antigravity_answer(ask: &ChatViewAsk, answer: &ChatViewAnswer) -> Value {
    if ask.tool == "choice" {
        if !answer.allow {
            return Value::Null;
        }
        let questions = questions_in(&ask.input);
        let ids: Vec<String> = list_of(&get(&ask.input, "questions"))
            .iter()
            .map(|question| field_text(question, "id"))
            .collect();
        let answers: Vec<Value> = questions
            .iter()
            .enumerate()
            .map(|(index, question)| {
                let said = answer
                    .answers
                    .as_ref()
                    .and_then(|answers| answers.get(&question.question))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let picked = picked_in(question, said);
                let mut entry = serde_json::Map::new();
                entry.insert(
                    "id".into(),
                    Value::String(ids.get(index).cloned().unwrap_or_default()),
                );
                entry.insert(
                    "selected".into(),
                    Value::Array(
                        picked
                            .labels
                            .iter()
                            .map(|label| Value::String(label.clone()))
                            .collect(),
                    ),
                );
                if !picked.own.is_empty() {
                    entry.insert("custom".into(), Value::String(picked.own));
                }
                Value::Object(entry)
            })
            .collect();
        return json!({ "answers": answers });
    }
    if !answer.allow {
        return Value::String("reject_once".to_string());
    }
    if answer.always == Some(true) {
        Value::String("allow_always".to_string())
    } else {
        Value::String("allow_once".to_string())
    }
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

    #[test]
    fn normalizes_windows_drive_paths_and_keeps_posix_paths() {
        assert_eq!(
            normalize_antigravity_path("/C:/Users/Admin/hello.txt"),
            "C:/Users/Admin/hello.txt"
        );
        assert_eq!(
            normalize_antigravity_path("/d:\\work\\app.ts"),
            "d:\\work\\app.ts"
        );
        assert_eq!(
            normalize_antigravity_path("/Users/alice/app.ts"),
            "/Users/alice/app.ts"
        );
    }

    #[test]
    fn edits_of_computes_line_counts_and_normalizes_paths() {
        let edits = antigravity_edits_of(&[AntigravityDiff {
            path: "/C:/work/hello.txt".to_string(),
            old_text: Some("line 1\nline 2\nline 3\n".to_string()),
            new_text: "line 1\nline 2 edited\nline 3\n".to_string(),
        }]);
        assert_eq!(
            edits,
            vec![FileEdits {
                path: "C:/work/hello.txt".to_string(),
                added: 1,
                removed: 1,
                places: vec![EditPlace {
                    before: "line 1\nline 2\nline 3\n".to_string(),
                    after: "line 1\nline 2 edited\nline 3\n".to_string(),
                }],
            }]
        );
    }

    #[test]
    fn formats_run_command_with_shell_language_purpose_exit_code_and_stripped_header() {
        let rows = call_rows(
            tool_use(
                "c1",
                "run_command",
                json!({ "CommandLine": "npm test", "toolSummary": "Run unit tests" }),
            ),
            Some(result_of(
                "c1",
                "Command exited with code 1.\n\nCommand output:\nFAIL src/app.test.ts\n",
                false,
                Some(json!({ "exit": 1, "shell": "ps1" })),
            )),
        );
        let items = antigravity_items(&rows, false);
        assert_eq!(
            items,
            vec![ChatViewItem::Calls {
                id: "c1".to_string(),
                calls: vec![ToolCall {
                    id: "c1".to_string(),
                    name: "PowerShell".to_string(),
                    subject: "npm test".to_string(),
                    file: None,
                    lines: None,
                    status: ToolStatus::Failed,
                    writing: false,
                    parts: vec![
                        ToolPart::Command {
                            text: "npm test".to_string(),
                            language: ShellLanguage::Ps1,
                            purpose: Some("Run unit tests".to_string()),
                        },
                        ToolPart::Output {
                            text: "FAIL src/app.test.ts".to_string(),
                            failed: true,
                            exit: Some(1),
                        },
                    ],
                    changes: None,
                    pictures: None,
                    began: None,
                    ended: None,
                }],
            }]
        );
    }

    #[test]
    fn formats_read_file_without_banner_and_normalizes_windows_paths() {
        let rows = call_rows(
            tool_use("c1", "read_file", json!({ "Path": "/C:/work/a.ts" })),
            Some(result_of(
                "c1",
                "Showing lines 1-2 of 2\nconst a = 1\nconst b = 2",
                false,
                None,
            )),
        );
        let calls = first_calls(antigravity_items(&rows, false));
        assert_eq!(calls.len(), 1);
        let call = &calls[0];
        assert_eq!(call.name, "Read");
        assert_eq!(call.subject, "C:/work/a.ts");
        assert_eq!(call.file.as_deref(), Some("C:/work/a.ts"));
        assert_eq!(call.status, ToolStatus::Done);
        assert_eq!(
            call.parts,
            vec![ToolPart::Output {
                text: "const a = 1\nconst b = 2".to_string(),
                failed: false,
                exit: None,
            }]
        );
    }

    #[test]
    fn formats_edit_file_from_live_input_and_from_acp_diffs() {
        let running = antigravity_items(
            &call_rows(
                tool_use(
                    "c1",
                    "edit_file",
                    json!({ "Path": "/work/a.ts", "Target": "old", "Replacement": "new" }),
                ),
                None,
            ),
            true,
        );
        let calls = first_calls(running);
        assert_eq!(calls[0].name, "Edit");
        assert_eq!(calls[0].file.as_deref(), Some("/work/a.ts"));
        assert_eq!(calls[0].status, ToolStatus::Running);
        assert_eq!(
            calls[0].parts,
            vec![ToolPart::Edit {
                name: "/work/a.ts".to_string(),
                before: "old".to_string(),
                after: "new".to_string(),
            }]
        );

        let edits = antigravity_edits_of(&[AntigravityDiff {
            path: "/work/a.ts".to_string(),
            old_text: Some("old\n".to_string()),
            new_text: "new\nextra\n".to_string(),
        }]);
        let edits_json: Vec<Value> = edits
            .iter()
            .map(|edit| {
                json!({
                    "path": edit.path,
                    "added": edit.added,
                    "removed": edit.removed,
                    "places": edit.places.iter().map(|place| json!({ "before": place.before, "after": place.after })).collect::<Vec<_>>(),
                })
            })
            .collect();
        let done = antigravity_items(
            &call_rows(
                tool_use(
                    "c1",
                    "edit_file",
                    json!({ "Path": "/work/a.ts", "Target": "old", "Replacement": "new" }),
                ),
                Some(result_of(
                    "c1",
                    "",
                    false,
                    Some(json!({ "edits": edits_json })),
                )),
            ),
            false,
        );
        let calls = first_calls(done);
        assert_eq!(calls[0].name, "Edit");
        assert_eq!(calls[0].file.as_deref(), Some("/work/a.ts"));
        assert_eq!(calls[0].lines, Some(LineCount { added: 2, removed: 1 }));
        assert_eq!(calls[0].status, ToolStatus::Done);
        assert_eq!(
            calls[0].parts,
            vec![ToolPart::Edit {
                name: "/work/a.ts".to_string(),
                before: "old\n".to_string(),
                after: "new\nextra\n".to_string(),
            }]
        );
    }

    #[test]
    fn formats_write_file_steps_search_subagent_and_hides_pending_question() {
        let mut rows: Vec<ChatViewRow> = Vec::new();
        rows.extend(call_rows(
            tool_use(
                "w1",
                "write_file",
                json!({ "Path": "/work/new.ts", "Content": "a\nb\n" }),
            ),
            Some(result_of("w1", "", false, None)),
        ));
        rows.extend(call_rows(
            tool_use(
                "t1",
                "update_steps",
                json!({
                    "steps": [
                        { "title": "Inspect", "status": "done" },
                        { "title": "Build", "status": "in_progress" },
                        { "title": "Skip me", "status": "skipped" },
                    ]
                }),
            ),
            Some(result_of("t1", "", false, None)),
        ));
        rows.extend(call_rows(
            tool_use("s1", "search_web", json!({ "query": "antigravity acp" })),
            Some(result_of("s1", "Summary text", false, None)),
        ));
        rows.extend(call_rows(
            tool_use(
                "a1",
                "invoke_subagent",
                json!({ "Role": "Codebase Researcher", "Prompt": "Find hooks" }),
            ),
            Some(result_of("a1", "Found hooks", false, None)),
        ));
        rows.extend(call_rows(
            tool_use(
                "q1",
                "ask_question",
                json!({ "questions": [{ "question": "Pick one", "options": ["A", "B"] }] }),
            ),
            None,
        ));
        let items = antigravity_items(&rows, true);
        assert_eq!(items.len(), 1);
        let ChatViewItem::Calls { calls, .. } = &items[0] else {
            panic!("expected calls");
        };
        assert_eq!(calls.len(), 4);
        assert_eq!(calls[0].name, "Write");
        assert_eq!(calls[0].file.as_deref(), Some("/work/new.ts"));
        assert_eq!(calls[0].lines, Some(LineCount { added: 2, removed: 0 }));
        assert_eq!(calls[1].name, "TodoWrite");
        assert_eq!(calls[1].subject, "Build");
        assert_eq!(
            calls[1].parts,
            vec![ToolPart::Todos {
                todos: vec![
                    Todo {
                        text: "Inspect".to_string(),
                        status: TodoStatus::Done,
                    },
                    Todo {
                        text: "Build".to_string(),
                        status: TodoStatus::Now,
                    },
                    Todo {
                        text: "Skip me".to_string(),
                        status: TodoStatus::Dropped,
                    },
                ],
            }]
        );
        assert_eq!(calls[2].name, "Web search");
        assert_eq!(calls[2].subject, "antigravity acp");
        assert_eq!(
            calls[2].parts,
            vec![ToolPart::Prose {
                text: "Summary text".to_string(),
            }]
        );
        assert_eq!(calls[3].name, "Agent");
        assert_eq!(calls[3].subject, "Codebase Researcher");
    }

    #[test]
    fn renders_choice_card_and_maps_the_selection_back() {
        let ask = ask(
            1,
            "choice",
            json!({
                "questions": [{
                    "id": "model",
                    "question": "Model",
                    "current": "Gemini Neon",
                    "options": [
                        { "label": "Gemini Neon", "description": "" },
                        { "label": "Gemini Helium", "description": "" },
                    ],
                }]
            }),
            vec![],
        );
        assert_eq!(
            antigravity_ask_card(&ask),
            AskCard::Questions {
                passes: true,
                questions: vec![AskedQuestion {
                    question: "Model".to_string(),
                    header: String::new(),
                    current: Some("Gemini Neon".to_string()),
                    several: false,
                    options: vec![
                        QuestionOption {
                            label: "Gemini Neon".to_string(),
                            description: String::new(),
                            preview: None,
                        },
                        QuestionOption {
                            label: "Gemini Helium".to_string(),
                            description: String::new(),
                            preview: None,
                        },
                    ],
                }],
            }
        );
        assert_eq!(
            antigravity_answer(
                &ask,
                &answer(true, None, Some(json!({ "Model": "Gemini Helium" })))
            ),
            json!({ "answers": [{ "id": "model", "selected": ["Gemini Helium"] }] })
        );
        assert_eq!(
            antigravity_answer(&ask, &answer(false, None, None)),
            Value::Null
        );
    }

    #[test]
    fn renders_approval_card_and_maps_allow_always_and_deny() {
        let ask = ask(
            2,
            "run_command",
            json!({ "given": { "CommandLine": "rm -rf dist", "toolSummary": "Clean build" } }),
            vec![json!({ "optionId": "always", "name": "Always allow", "kind": "allow_always" })],
        );
        let card = antigravity_ask_card(&ask);
        let AskCard::Approval { calls, always } = card else {
            panic!("expected approval");
        };
        assert_eq!(
            always,
            Some(AlwaysAllowed::These {
                these: vec!["Always allow".to_string()],
                session: true,
            })
        );
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].name, "Shell");
        assert_eq!(calls[0].subject, "rm -rf dist");
        assert_eq!(
            antigravity_answer(&ask, &answer(true, None, None)),
            Value::String("allow_once".to_string())
        );
        assert_eq!(
            antigravity_answer(&ask, &answer(true, Some(true), None)),
            Value::String("allow_always".to_string())
        );
        assert_eq!(
            antigravity_answer(&ask, &answer(false, None, None)),
            Value::String("reject_once".to_string())
        );
    }
}
