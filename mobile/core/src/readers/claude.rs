//! Claude Code's conversation as a chat view shows it: what each of its rows
//! and tools is to the reader, and what Claude Code takes for an answer to
//! something it asks. Port of `hoot/src/shared/claude-conversation.ts`.

use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::OnceLock;

use regex::Regex;
use serde_json::{json, Map, Value};

use crate::chat::types::*;
use crate::readers::parts::*;

const SUMMARY_START: &str =
    "This session is being continued from a previous conversation that ran out of context.";
/// What Claude Code tells the model after that, which a summary may have taken over from the one before it.
const SUMMARY_END: &str = "\nIf you need specific details from before compaction ";
/// What Claude Code tells the model of a call the user turned down, with what the user said instead.
const REJECTED_WITH: &str =
    "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). To tell you how to proceed, the user said:\n";

const TASK_TOOLS: [&str; 4] = ["TaskCreate", "TaskUpdate", "TaskGet", "TaskList"];
const EDIT_TOOLS: [&str; 3] = ["Edit", "MultiEdit", "Write"];
const SILENT_TOOLS: [&str; 5] = ["Edit", "MultiEdit", "Write", "NotebookEdit", "TodoWrite"];
const PLAN_MODES: [&str; 4] = ["default", "acceptEdits", "auto", "bypassPermissions"];

fn cached(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("valid regex"))
}

fn stopped_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"^\[Request interrupted by user(?: for tool use)?\]$")
}

fn reminders_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"(?s)<system-reminder>.*?</system-reminder>")
}

fn pasted_content_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(
        &RE,
        r"(?s)<pasted_content(?: [^>]*)?>\n?(.*?)\n?</pasted_content>",
    )
}

fn bash_std_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"^<(?:bash|local-command)-std(?:out|err)>")
}

fn result_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"(?s)<result>(.*)</result>")
}

fn rejected_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(
        &RE,
        r"^The user doesn't want to (?:proceed with this tool use|take this action right now)\.",
    )
}

fn its_own_words_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"^The user (?:wants to clarify|has indicated)\b")
}

fn exit_code_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"^Exit code (\d+)(?:\n|$)")
}

fn launching_skill_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"^Launching skill: .*$")
}

fn search_query_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"(?s)<search_query>.*?</search_query>")
}

fn read_note_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"(?ms)^<system-reminder>.*?</system-reminder>\n*")
}

fn picture_note_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"(?m)^\[Image: source: .*\]\n?")
}

fn pasted_picture_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    cached(&RE, r"\[Image #\d+\]")
}

/// What `<tag>` holds in `text`, trimmed; `None` where there is none.
fn tagged(text: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = text.find(&open)?;
    let content_start = start + open.len();
    let end = text[content_start..].find(&close)? + content_start;
    Some(text[content_start..end].trim().to_string())
}

/// Whether a text of Claude Code's input box names a picture pasted there,
/// which the box keeps only for as long as its text does.
pub fn names_pasted_picture(text: &str) -> bool {
    pasted_picture_regex().is_match(text)
}

/// Whether a row is the summary Claude Code writes after compacting a conversation.
pub fn is_claude_compaction(role: RowRole, text: &str) -> bool {
    role == RowRole::User && text.trim_start().starts_with(SUMMARY_START)
}

/// The summary in that row, without what Claude Code tells the model around it.
fn summary_in(row: &str) -> String {
    let slice = match row.find(SUMMARY_END) {
        Some(end) => &row[..end],
        None => row,
    };
    let mut lines = slice.split('\n');
    let first = lines.next().unwrap_or("");
    let rest: Vec<&str> = lines.collect();
    let joined = rest.join("\n");
    let cleaned = reminders_regex().replace_all(&joined, "");
    let summary = cleaned.trim();
    let stripped = summary
        .strip_prefix("Summary:")
        .map(|rest| rest.trim_start())
        .unwrap_or(summary);
    if !stripped.is_empty() {
        stripped.to_string()
    } else {
        first
            .get(SUMMARY_START.len()..)
            .unwrap_or("")
            .trim()
            .to_string()
    }
}

const SYSTEM_REMINDER_OPEN: &str = "<system-reminder>";
const SYSTEM_REMINDER_CLOSE: &str = "</system-reminder>";
const TASK_NOTIFICATION: &str = "<task-notification>";

/// What `TASK_ENDED` matches at the start of `text`: `Some(None)` for a task
/// notification, `Some(Some(reminder))` with the reminder it came inside.
fn task_ended(text: &str) -> Option<Option<&str>> {
    if text.starts_with(TASK_NOTIFICATION) {
        return Some(None);
    }
    if !text.starts_with(SYSTEM_REMINDER_OPEN) {
        return None;
    }
    let rest_start = SYSTEM_REMINDER_OPEN.len();
    let rest = &text[rest_start..];
    let stop = rest.find(SYSTEM_REMINDER_CLOSE).unwrap_or(rest.len());
    let search = &rest[..stop];
    if search.len() < TASK_NOTIFICATION.len() {
        return None;
    }
    for position in (0..=search.len() - TASK_NOTIFICATION.len()).rev() {
        if search[position..].starts_with(TASK_NOTIFICATION) {
            return Some(Some(&text[..rest_start + position]));
        }
    }
    None
}

/// What the subagents answered that went on in the background, by the calls that started them.
fn background_answers(rows: &[ChatViewRow]) -> HashMap<String, String> {
    let mut answers = HashMap::new();
    for row in rows {
        if row.role != RowRole::User || task_ended(row.text.trim_start()).is_none() {
            continue;
        }
        if let Some(captures) = result_regex().captures(&row.text) {
            if let Some(answer) = captures.get(1) {
                answers.insert(
                    tagged(&row.text, "tool-use-id").unwrap_or_default(),
                    answer.as_str().trim().to_string(),
                );
            }
        }
    }
    answers
}

/// What Claude was told of something in the background.
fn background_item(
    id: &str,
    text: &str,
    call_of: &dyn Fn(Option<&str>) -> Option<ToolCall>,
) -> Option<ChatViewItem> {
    // What comes after its summary can have the same tags in it.
    let head = text.split("<summary>").next().unwrap_or("");
    let state = match tagged(head, "status").as_deref() {
        Some("completed") => Some(BackgroundState::Done),
        Some("failed") => Some(BackgroundState::Failed),
        Some("killed") | Some("stopped") => Some(BackgroundState::Stopped),
        _ => None,
    };
    if let Some(state) = state {
        let call = call_of(tagged(head, "tool-use-id").as_deref());
        return Some(ChatViewItem::Background {
            id: id.to_string(),
            state,
            call: call.map(Box::new),
            text: String::new(),
        });
    }
    if let Some(news) = tagged(text, "event") {
        return Some(ChatViewItem::Background {
            id: id.to_string(),
            state: BackgroundState::Running,
            call: None,
            text: news,
        });
    }
    tagged(text, "summary").map(|summary| ChatViewItem::Note {
        id: id.to_string(),
        text: summary,
    })
}

/// What a row of the user's side is; `None` for one that shows nothing.
fn user_item(
    id: &str,
    text: &str,
    call_of: &dyn Fn(Option<&str>) -> Option<ToolCall>,
) -> Option<ChatViewItem> {
    let start = text.trim_start();
    if stopped_regex().is_match(start.trim_end()) {
        return Some(ChatViewItem::Stopped {
            id: id.to_string(),
            took: None,
        });
    }
    if start.starts_with(SUMMARY_START) {
        return Some(ChatViewItem::Compacted {
            id: id.to_string(),
            summary: summary_in(start),
        });
    }
    if start.starts_with("<command-") {
        let command: Vec<String> = [tagged(start, "command-name"), tagged(start, "command-args")]
            .into_iter()
            .flatten()
            .filter(|part| !part.is_empty())
            .collect();
        return Some(ChatViewItem::Message {
            id: id.to_string(),
            text: command.join(" "),
            at: None,
            rewinds: None,
        });
    }
    if start.starts_with("<bash-input>") {
        return Some(ChatViewItem::Message {
            id: id.to_string(),
            text: format!("! {}", tagged(start, "bash-input").unwrap_or_default()),
            at: None,
            rewinds: None,
        });
    }
    if bash_std_regex().is_match(start) {
        let output: Vec<String> = [
            "bash-stdout",
            "bash-stderr",
            "local-command-stdout",
            "local-command-stderr",
        ]
        .iter()
        .map(|tag| plain(&tagged(start, tag).unwrap_or_default()).trim().to_string())
        .filter(|part| !part.is_empty())
        .collect();
        let joined = output.join("\n");
        return if joined.is_empty() {
            None
        } else {
            Some(ChatViewItem::Output {
                id: id.to_string(),
                text: joined,
            })
        };
    }
    if let Some(reminder) = task_ended(start) {
        return match reminder {
            None => background_item(id, start, call_of),
            Some(_) => None,
        };
    }
    // What Claude Code adds for the model, and what it wraps a long paste in.
    let without_reminders = reminders_regex().replace_all(text, "");
    let message = pasted_content_regex()
        .replace_all(&without_reminders, "$1")
        .trim()
        .to_string();
    if message.is_empty() {
        None
    } else {
        Some(ChatViewItem::Message {
            id: id.to_string(),
            text: message,
            at: None,
            rewinds: None,
        })
    }
}

fn is_plan_mode(mode: &str) -> bool {
    PLAN_MODES.contains(&mode)
}

/// The plan Claude asks to go by; `None` for any other call, and for one that went wrong.
fn plan_of(use_: &ToolUse, result: Option<&ToolResult>) -> Option<PlanCall> {
    if use_.name != "ExitPlanMode" {
        return None;
    }
    let input = fields_of(&use_.input);
    let result_fields = result
        .and_then(|result| result.result.as_ref())
        .map(fields_of)
        .unwrap_or_default();
    let from_result = field_text(&result_fields, "plan");
    let text = if !from_result.is_empty() {
        from_result
    } else {
        field_text(&input, "plan")
    };
    if let Some(result) = result {
        if !result.is_error {
            let mode = result
                .mode
                .as_deref()
                .filter(|mode| is_plan_mode(mode))
                .map(str::to_string);
            return Some(PlanCall {
                text,
                approved: true,
                mode,
            });
        }
    }
    match result {
        None => Some(PlanCall {
            text,
            approved: false,
            mode: None,
        }),
        Some(result) if rejected_regex().is_match(&result.text) => Some(PlanCall {
            text,
            approved: false,
            mode: None,
        }),
        _ => None,
    }
}

/// What Claude asks the user, as it wrote that; empty while it has yet to.
fn questions_in(input: &Fields) -> Vec<AskedQuestion> {
    list_of(input.get("questions").unwrap_or(&Value::Null))
        .into_iter()
        .map(|fields| AskedQuestion {
            question: field_text(&fields, "question"),
            header: field_text(&fields, "header"),
            options: list_of(fields.get("options").unwrap_or(&Value::Null))
                .into_iter()
                .map(|option| {
                    let preview = field_text(&option, "preview");
                    QuestionOption {
                        label: field_text(&option, "label"),
                        description: field_text(&option, "description"),
                        preview: (!preview.is_empty()).then_some(preview),
                    }
                })
                .collect(),
            several: fields.get("multiSelect") == Some(&Value::Bool(true)),
            current: None,
        })
        .collect()
}

/// The questions Claude asks; `None` for any other call, and for one that went wrong.
fn questions_of(use_: &ToolUse, result: Option<&ToolResult>) -> Option<AnsweredQuestions> {
    let questions = if use_.name == "AskUserQuestion" {
        questions_in(&fields_of(&use_.input))
    } else {
        Vec::new()
    };
    if questions.is_empty() {
        return None;
    }
    let Some(result) = result else {
        return Some(AnsweredQuestions {
            questions,
            answers: None,
        });
    };
    if result.is_error {
        return rejected_regex()
            .is_match(&result.text)
            .then(|| unanswered(&questions));
    }
    let result_fields = result
        .result
        .as_ref()
        .map(fields_of)
        .unwrap_or_default();
    let answers_fields = result_fields
        .get("answers")
        .map(fields_of)
        .unwrap_or_default();
    let answers = questions
        .iter()
        .map(|question| {
            text_of(answers_fields.get(&question.question).unwrap_or(&Value::Null))
        })
        .collect();
    Some(AnsweredQuestions {
        questions,
        answers: Some(answers),
    })
}

/// What the user said of a call they turned down.
fn words_of(result: &ToolResult) -> String {
    let words = if result.is_error && result.text.starts_with(REJECTED_WITH) {
        &result.text[REJECTED_WITH.len()..]
    } else {
        ""
    };
    if its_own_words_regex().is_match(words) {
        String::new()
    } else {
        words.to_string()
    }
}

/// What one of Claude's tasks tools did, over the call as it already was.
struct TaskOver {
    subject: String,
    status: Option<ToolStatus>,
    parts: Vec<ToolPart>,
}

/// An ordered map, as the JavaScript `Map` the tasks are kept in.
#[derive(Clone, Debug, Default)]
struct OrderedMap {
    entries: Vec<(String, Todo)>,
}

impl OrderedMap {
    fn get(&self, key: &str) -> Option<&Todo> {
        self.entries
            .iter()
            .find(|(name, _)| name == key)
            .map(|(_, todo)| todo)
    }
    fn insert(&mut self, key: String, value: Todo) {
        if let Some(entry) = self.entries.iter_mut().find(|(name, _)| *name == key) {
            entry.1 = value;
        } else {
            self.entries.push((key, value));
        }
    }
    fn remove(&mut self, key: &str) {
        self.entries.retain(|(name, _)| name != key);
    }
    fn clear(&mut self) {
        self.entries.clear();
    }
    fn values(&self) -> impl Iterator<Item = &Todo> {
        self.entries.iter().map(|(_, todo)| todo)
    }
}

/// Reads the calls of Claude's task tools in the order they were made: what
/// each is about and all that Claude means to do, as far as the calls tell.
struct TaskReader {
    known: OrderedMap,
}

impl TaskReader {
    fn read(&mut self, use_: &ToolUse, result: Option<&ToolResult>) -> TaskOver {
        let given = fields_of(&use_.input);
        let result_fields = result
            .and_then(|result| result.result.as_ref())
            .map(fields_of)
            .unwrap_or_default();
        let record = result_fields.get("task");
        let success = result_fields.get("success");
        let tasks = result_fields.get("tasks");
        if let Some(result) = result {
            let record_is_null = matches!(record, Some(Value::Null));
            let failed = result.is_error || success == Some(&Value::Bool(false)) || record_is_null;
            if failed {
                let told = told_by(result);
                return TaskOver {
                    subject: String::new(),
                    status: Some(ToolStatus::Failed),
                    parts: output_parts(&Value::String(told), true),
                };
            }
        }
        let task = record.map(fields_of).unwrap_or_default();
        let id = {
            let given_id = field_text(&given, "taskId");
            if !given_id.is_empty() {
                given_id
            } else {
                field_text(&task, "id")
            }
        };
        let before = self.known.get(&id).cloned().unwrap_or(Todo {
            text: String::new(),
            status: TodoStatus::Open,
        });
        let text = {
            let given_subject = field_text(&given, "subject");
            if !given_subject.is_empty() {
                given_subject
            } else {
                let task_subject = field_text(&task, "subject");
                if !task_subject.is_empty() {
                    task_subject
                } else {
                    before.text.clone()
                }
            }
        };
        let status: Option<&Value> = match given.get("status") {
            Some(value) if !value.is_null() => Some(value),
            _ => task.get("status"),
        };
        let status_missing = match given.get("status") {
            Some(value) if !value.is_null() => false,
            _ => task.get("status").is_none(),
        };
        let mut all = self.known.clone();
        if use_.name == "TaskList" {
            all = OrderedMap::default();
            for each in list_of(tasks.unwrap_or(&Value::Null)) {
                all.insert(
                    field_text(&each, "id"),
                    todo_of(
                        each.get("subject").unwrap_or(&Value::Null),
                        each.get("status").unwrap_or(&Value::Null),
                    ),
                );
            }
        } else if status.and_then(Value::as_str) == Some("deleted") {
            all.remove(&id);
        } else {
            if use_.name == "TaskCreate"
                && self
                    .known
                    .values()
                    .all(|todo| todo.status == TodoStatus::Done)
            {
                all.clear();
            }
            let todo = if status_missing {
                Todo {
                    text: text.clone(),
                    ..before.clone()
                }
            } else {
                todo_of(
                    &Value::String(text.clone()),
                    status.unwrap_or(&Value::Null),
                )
            };
            all.insert(id, todo);
        }
        if result.is_some() {
            self.known = all.clone();
        }
        let todos: Vec<Todo> = all
            .entries
            .iter()
            .map(|(number, todo)| Todo {
                text: if todo.text.is_empty() {
                    format!("#{number}")
                } else {
                    todo.text.clone()
                },
                status: todo.status,
            })
            .collect();
        let (_, parts) = todo_list(todos);
        TaskOver {
            subject: first_line(&text),
            status: None,
            parts,
        }
    }
}

/// What there is to see of a call beyond its line, given and got.
fn hunks_of(result: Option<&ToolResult>) -> Vec<(String, Vec<String>)> {
    let fields = result
        .and_then(|result| result.result.as_ref())
        .map(fields_of)
        .unwrap_or_default();
    list_of(fields.get("structuredPatch").unwrap_or(&Value::Null))
        .into_iter()
        .map(|hunk| {
            let number = |key: &str| match hunk.get(key) {
                Some(Value::Number(value)) => value.to_string(),
                Some(Value::String(text)) => text.clone(),
                Some(Value::Null) => "null".to_string(),
                Some(other) => other.to_string(),
                None => "undefined".to_string(),
            };
            let head = format!(
                "@@ -{},{} +{},{} @@",
                number("oldStart"),
                number("oldLines"),
                number("newStart"),
                number("newLines")
            );
            let lines = match hunk.get("lines") {
                Some(Value::Array(items)) => items.iter().map(text_of).collect(),
                _ => Vec::new(),
            };
            (head, lines)
        })
        .collect()
}

/// What a tool did to a file, as a unified patch; `None` where it does not say.
fn patch_of(result: Option<&ToolResult>, path: &str) -> Option<String> {
    let hunks = hunks_of(result);
    if hunks.is_empty() {
        return None;
    }
    let mut parts: Vec<String> =
        vec![format!("--- a/{path}"), format!("+++ b/{path}")];
    for (head, lines) in hunks {
        parts.push(head);
        parts.extend(lines);
    }
    parts.push(String::new());
    Some(parts.join("\n"))
}

/// How many lines a tool added to a file and removed; `None` for one that changes none.
fn changed_lines_of(name: &str, input: &Fields, result: &ToolResult) -> Option<LineCount> {
    if !EDIT_TOOLS.contains(&name) {
        return None;
    }
    let lines: Vec<String> = hunks_of(Some(result))
        .into_iter()
        .flat_map(|(_, lines)| lines)
        .collect();
    // A new file is all there is to it.
    if lines.is_empty() {
        let added = if name == "Write" {
            line_count(&field_text(input, "content"))
        } else {
            0
        };
        return (added != 0).then_some(LineCount { added, removed: 0 });
    }
    let count = |sign: &str| lines.iter().filter(|line| line.starts_with(sign)).count() as i64;
    Some(LineCount {
        added: count("+"),
        removed: count("-"),
    })
}

/// What there is to see of what a tool was given.
fn given_parts(name: &str, input: &Fields, result: Option<&ToolResult>) -> Vec<ToolPart> {
    let path = field_text(input, "file_path");
    match name {
        "Edit" | "MultiEdit" => {
            if let Some(patch) = patch_of(result, &path) {
                return vec![ToolPart::Patch { patch }];
            }
            let edits: Vec<Fields> = if name == "Edit" {
                vec![input.clone()]
            } else {
                list_of(input.get("edits").unwrap_or(&Value::Null))
            };
            edits
                .into_iter()
                .map(|edit| ToolPart::Edit {
                    name: path.clone(),
                    before: field_text(&edit, "old_string"),
                    after: field_text(&edit, "new_string"),
                })
                .collect()
        }
        "Write" => match patch_of(result, &path) {
            Some(patch) => vec![ToolPart::Patch { patch }],
            None => vec![ToolPart::Code {
                text: field_text(input, "content"),
                name: path,
            }],
        },
        "NotebookEdit" => vec![ToolPart::Code {
            text: field_text(input, "new_source"),
            name: "cell.py".to_string(),
        }],
        "ExitPlanMode" => {
            let plan = field_text(input, "plan");
            if plan.is_empty() {
                Vec::new()
            } else {
                vec![ToolPart::Prose { text: plan }]
            }
        }
        "Agent" | "Task" => vec![ToolPart::Prose {
            text: field_text(input, "prompt"),
        }],
        "AskUserQuestion" | "TodoWrite" | "Read" | "Glob" | "Grep" | "WebFetch" | "WebSearch"
        | "Skill" => Vec::new(),
        _ => {
            if input.is_empty() {
                Vec::new()
            } else {
                vec![input_part(input)]
            }
        }
    }
}

/// What a tool says went wrong with how it was called, or else what it gave back.
fn told_by(result: &ToolResult) -> String {
    tagged(&result.text, "tool_use_error").unwrap_or_else(|| result.text.clone())
}

/// Which language the shell of a command goes by, if the tool runs one.
fn shell_of(name: &str) -> Option<ShellLanguage> {
    match name {
        "Bash" | "Monitor" => Some(ShellLanguage::Sh),
        "PowerShell" => Some(ShellLanguage::Ps1),
        _ => None,
    }
}

/// What there is to see of a command, with what came of it, if anything did yet.
fn command_call_parts(
    language: ShellLanguage,
    input: &Fields,
    result: Option<&ToolResult>,
) -> Vec<ToolPart> {
    let told = match result {
        None => String::new(),
        Some(result) => told_by(result),
    };
    let (output, exit) = exit_in(&told, exit_code_regex());
    let text = if output.trim() == "(Bash completed with no output)" {
        String::new()
    } else {
        output
    };
    let failed = result.map(|result| result.is_error).unwrap_or(false);
    command_parts(input, language, &Value::String(text), failed, exit)
}

/// What a subagent answered that Claude waited for.
fn waited_answer(result: &ToolResult) -> String {
    let fields = result
        .result
        .as_ref()
        .map(fields_of)
        .unwrap_or_default();
    if let Some(Value::Array(content)) = fields.get("content") {
        return printed(&Value::Array(content.clone()));
    }
    // Of one that goes on in the background it says how Claude is to go on.
    if fields.get("status").is_none() {
        result.text.clone()
    } else {
        String::new()
    }
}

/// What a search found, and what the model said of it that searched.
fn found_parts(result: &ToolResult) -> Vec<ToolPart> {
    let fields = result
        .result
        .as_ref()
        .map(fields_of)
        .unwrap_or_default();
    let Some(Value::Array(results)) = fields.get("results") else {
        return output_parts(&Value::String(result.text.clone()), false);
    };
    let mut pages: Vec<FoundPage> = Vec::new();
    for each in results {
        let content = fields_of(each)
            .get("content")
            .cloned()
            .unwrap_or(Value::Null);
        for page in list_of(&content) {
            pages.push(found_page(
                page.get("title").unwrap_or(&Value::Null),
                page.get("url").unwrap_or(&Value::Null),
                &Value::Null,
            ));
        }
    }
    let says: Vec<String> = results
        .iter()
        .map(text_of)
        .filter(|text| !text.is_empty())
        .collect();
    let joined = says.join("\n\n");
    let says = search_query_regex().replace_all(&joined, "");
    search_parts(&pages, &says)
}

/// What there is to see of what came of a tool call.
fn got_parts(name: &str, result: Option<&ToolResult>, answer: Option<&str>) -> Vec<ToolPart> {
    let Some(result) = result else {
        return Vec::new();
    };
    if SILENT_TOOLS.contains(&name) && !result.is_error {
        return Vec::new();
    }
    if (name == "Agent" || name == "Task") && !result.is_error {
        let text = match answer {
            Some(answer) => plain(answer),
            None => plain(&waited_answer(result)),
        };
        let text = text.trim().to_string();
        return if text.is_empty() {
            Vec::new()
        } else {
            vec![ToolPart::Prose { text }]
        };
    }
    if name == "WebSearch" && !result.is_error {
        return found_parts(result);
    }
    let told = told_by(result);
    let its_own = if name == "Read" {
        read_note_regex().replace_all(&told, "").into_owned()
    } else {
        told
    };
    let shown = if result.pictures.map(|count| count != 0).unwrap_or(false) {
        picture_note_regex().replace_all(&its_own, "").into_owned()
    } else {
        its_own
    };
    let text = plain(&shown).trim_end().to_string();
    // What a skill says is for Claude, to whom it is given.
    if text.is_empty() || (name == "Skill" && launching_skill_regex().is_match(&text)) {
        return Vec::new();
    }
    vec![ToolPart::Output {
        text,
        failed: result.is_error,
        exit: None,
    }]
}

/// A tool call, with what came of it, if anything did yet.
pub fn tool_call(
    use_: &ToolUse,
    result: Option<&ToolResult>,
    busy: bool,
    answer: Option<&str>,
) -> ToolCall {
    let input = fields_of(&use_.input);
    let file = {
        let by_file = field_text(&input, "file_path");
        if !by_file.is_empty() {
            Some(by_file)
        } else {
            let by_notebook = field_text(&input, "notebook_path");
            if !by_notebook.is_empty() {
                Some(by_notebook)
            } else {
                None
            }
        }
    };
    let question = text_of(
        list_of(input.get("questions").unwrap_or(&Value::Null))
            .first()
            .and_then(|question| question.get("question"))
            .unwrap_or(&Value::Null),
    );
    let shell = if field_text(&input, "command").is_empty() {
        None
    } else {
        shell_of(&use_.name)
    };
    let subject_source = match &file {
        Some(file) => file.clone(),
        None => {
            if !question.is_empty() {
                question.clone()
            } else {
                subject_of(&input)
            }
        }
    };
    let status = match result {
        None => {
            if busy {
                ToolStatus::Running
            } else {
                ToolStatus::Done
            }
        }
        Some(result) => {
            if result.is_error {
                ToolStatus::Failed
            } else {
                ToolStatus::Done
            }
        }
    };
    let parts = match shell {
        Some(language) => command_call_parts(language, &input, result),
        None => {
            let mut parts = given_parts(&use_.name, &input, result);
            parts.extend(got_parts(&use_.name, result, answer));
            parts
        }
    };
    let mut call = ToolCall {
        id: use_.id.clone(),
        name: tool_name(&use_.name),
        subject: first_line(&subject_source),
        file,
        lines: match result {
            None => None,
            Some(result) if result.is_error => None,
            Some(result) => changed_lines_of(&use_.name, &input, result),
        },
        status,
        writing: false,
        parts,
        changes: None,
        pictures: result
            .and_then(|result| result.pictures)
            .and_then(|count| pictured(&Value::from(count))),
        began: None,
        ended: None,
    };
    if use_.name == "TodoWrite" && !matches!(result, Some(result) if result.is_error) {
        let todos = list_of(input.get("todos").unwrap_or(&Value::Null))
            .into_iter()
            .map(|todo| {
                todo_of(
                    todo.get("content").unwrap_or(&Value::Null),
                    todo.get("status").unwrap_or(&Value::Null),
                )
            })
            .collect();
        let (subject, parts) = todo_list(todos);
        call.subject = subject;
        call.parts = parts;
    }
    call
}

/// What to allow from now on, of what Claude Code suggests; `None` where it suggests none, or what Hoot cannot tell.
fn always_allowed(suggestions: &[Value]) -> Option<AlwaysAllowed> {
    let mut these: Vec<String> = Vec::new();
    let mut edits = false;
    let mut session = true;
    for suggestion in suggestions {
        let fields = fields_of(suggestion);
        if fields.get("destination").and_then(Value::as_str) != Some("session") {
            session = false;
        }
        match fields.get("type").and_then(Value::as_str) {
            Some("setMode") => {
                if fields.get("mode").and_then(Value::as_str) != Some("acceptEdits") {
                    return None;
                }
                edits = true;
            }
            Some("addRules") => {
                if fields.get("behavior").and_then(Value::as_str) != Some("allow") {
                    return None;
                }
                for rule in list_of(fields.get("rules").unwrap_or(&Value::Null)) {
                    let content = field_text(&rule, "ruleContent");
                    if !content.is_empty() {
                        these.push(content);
                    } else {
                        these.push(tool_name(&field_text(&rule, "toolName")));
                    }
                }
            }
            Some("addDirectories") => {
                let Some(Value::Array(directories)) = fields.get("directories") else {
                    return None;
                };
                these.extend(directories.iter().map(text_of));
            }
            _ => return None,
        }
    }
    if edits && these.is_empty() {
        return Some(AlwaysAllowed::Edits);
    }
    let mut named: Vec<String> = Vec::new();
    for name in these {
        if !name.is_empty() && !named.contains(&name) {
            named.push(name);
        }
    }
    if edits || named.is_empty() {
        None
    } else {
        Some(AlwaysAllowed::These {
            these: named,
            session,
        })
    }
}

/// The file Claude Code keeps the plan in that it asks about; `None` where it names none.
pub fn claude_plan_file(tool: &str, input: &Fields) -> Option<String> {
    if tool != "ExitPlanMode" {
        return None;
    }
    let path = field_text(input, "planFilePath");
    (!path.is_empty()).then_some(path)
}

/// What Claude Code asks, as the chat view shows it.
pub fn claude_ask_card(ask: &ChatViewAsk) -> AskCard {
    if ask.tool == "AskUserQuestion" {
        let questions = questions_in(&ask.input);
        if !questions.is_empty() {
            return AskCard::Questions {
                questions,
                passes: false,
            };
        }
    }
    if ask.tool == "ExitPlanMode" && !field_text(&ask.input, "plan").is_empty() {
        return AskCard::Plan {
            plan: Some(field_text(&ask.input, "plan")),
            // What its terminal most likely offers, until that was read.
            modes: vec![
                if ask.skips == Some(true) {
                    "bypassPermissions".to_string()
                } else {
                    "auto".to_string()
                },
                "default".to_string(),
            ],
            edited: ask.edited.clone(),
            edits: claude_plan_file(&ask.tool, &ask.input).is_some(),
            stops: true,
            takes_words: true,
        };
    }
    let call = tool_call(
        &ToolUse {
            id: ask.id.to_string(),
            name: ask.tool.clone(),
            input: Value::Object(ask.input.clone()),
            began: None,
            ended: None,
        },
        None,
        false,
        None,
    );
    let mut parts = call.parts.clone();
    parts.extend(unsaid_parts(&call, &ask.input));
    let call = ToolCall { parts, ..call };
    AskCard::Approval {
        calls: vec![call],
        always: always_allowed(&ask.suggestions),
    }
}

fn allowed_decision(
    tool: &str,
    input: &Fields,
    suggestions: &[Value],
    edited: Option<&str>,
    answer: &ChatViewAnswer,
) -> Value {
    if let Some(answers) = &answer.answers {
        let mut updated = input.clone();
        updated.insert("answers".to_string(), Value::Object(answers.clone()));
        return json!({
            "behavior": "allow",
            "updatedInput": Value::Object(updated),
        });
    }
    if tool == "ExitPlanMode" {
        let mut updated = input.clone();
        if let Some(edited) = edited {
            updated.insert("plan".to_string(), Value::String(edited.to_string()));
        }
        let mut object = Map::new();
        object.insert("behavior".to_string(), json!("allow"));
        object.insert("updatedInput".to_string(), Value::Object(updated));
        if let Some(mode) = &answer.mode {
            object.insert(
                "updatedPermissions".to_string(),
                json!([{ "type": "setMode", "mode": mode, "destination": "session" }]),
            );
        }
        return Value::Object(object);
    }
    let mut object = Map::new();
    object.insert("behavior".to_string(), json!("allow"));
    if answer.always == Some(true) {
        object.insert(
            "updatedPermissions".to_string(),
            Value::Array(suggestions.to_vec()),
        );
    }
    Value::Object(object)
}

/// The decision of a `PermissionRequest` hook that gives Claude Code the
/// user's answer to `ask`. Saying no stops the turn, as it does in the terminal.
pub fn claude_decision(
    tool: &str,
    input: &Fields,
    suggestions: &[Value],
    edited: Option<&str>,
    answer: &ChatViewAnswer,
) -> Value {
    let decision = if answer.allow {
        allowed_decision(tool, input, suggestions, edited, answer)
    } else {
        json!({ "behavior": "deny", "interrupt": true })
    };
    json!({
        "hookSpecificOutput": {
            "hookEventName": "PermissionRequest",
            "decision": decision,
        }
    })
}

/// What the hook gives Claude Code where the user says something in place of an answer.
pub fn claude_words(words: &str) -> Value {
    json!({
        "hookSpecificOutput": {
            "hookEventName": "PermissionRequest",
            "decision": {
                "behavior": "deny",
                "message": format!("{REJECTED_WITH}{words}"),
            },
        }
    })
}

struct ClaudeReader {
    busy: bool,
    answers: HashMap<String, String>,
    uses: HashMap<String, ToolUse>,
    tasks: RefCell<TaskReader>,
}

impl ClaudeReader {
    fn call_of(&self, id: Option<&str>) -> Option<ToolCall> {
        let id = id?;
        let use_ = self.uses.get(id)?;
        Some(tool_call(use_, None, false, None))
    }
}

impl RowReader for ClaudeReader {
    fn message(&self, id: &str, text: &str) -> Option<ChatViewItem> {
        user_item(id, text, &|use_id| self.call_of(use_id))
    }

    fn calls(&self, use_: &ToolUse, result: Option<&ToolResult>) -> Vec<ToolCall> {
        // Not before it says what it asks.
        if use_.name == "AskUserQuestion" && result.is_none() {
            return Vec::new();
        }
        let answer = self.answers.get(&use_.id).map(String::as_str);
        let call = tool_call(use_, result, self.busy, answer);
        if TASK_TOOLS.contains(&use_.name.as_str()) {
            let over = self.tasks.borrow_mut().read(use_, result);
            let mut call = call;
            call.subject = over.subject;
            if let Some(status) = over.status {
                call.status = status;
            }
            call.parts = over.parts;
            vec![call]
        } else {
            vec![call]
        }
    }

    fn plan(&self, use_: &ToolUse, result: Option<&ToolResult>) -> Option<PlanCall> {
        plan_of(use_, result)
    }

    fn questions(&self, use_: &ToolUse, result: Option<&ToolResult>) -> Option<AnsweredQuestions> {
        questions_of(use_, result)
    }

    fn words(&self, _use: &ToolUse, result: &ToolResult) -> String {
        words_of(result)
    }
}

/// The conversation of `rows`: what the user and Claude wrote, and in between
/// the tool calls Claude made one after the other, each with what came of it.
pub fn claude_items(rows: &[ChatViewRow], busy: bool) -> Vec<ChatViewItem> {
    let answers = background_answers(rows);
    let mut uses: HashMap<String, ToolUse> = HashMap::new();
    for row in rows {
        for use_ in row.uses.iter().flatten() {
            uses.insert(use_.id.clone(), use_.clone());
        }
    }
    let reader = ClaudeReader {
        busy,
        answers,
        uses,
        tasks: RefCell::new(TaskReader {
            known: OrderedMap::default(),
        }),
    };
    items_of(rows, &reader)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn row(role: RowRole, text: &str) -> ChatViewRow {
        ChatViewRow {
            id: "r".into(),
            role,
            text: text.into(),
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

    fn named(mut row: ChatViewRow, id: &str) -> ChatViewRow {
        row.id = id.into();
        row
    }

    fn tool_use(id: &str, name: &str, input: Value) -> ToolUse {
        ToolUse {
            id: id.into(),
            name: name.into(),
            input,
            began: None,
            ended: None,
        }
    }

    fn bash(id: &str, command: &str) -> ToolUse {
        tool_use(id, "Bash", json!({ "command": command }))
    }

    fn with_uses(mut row: ChatViewRow, uses: Vec<ToolUse>) -> ChatViewRow {
        row.uses = Some(uses);
        row
    }

    fn tool_result(id: &str, text: &str, is_error: bool) -> ToolResult {
        ToolResult {
            id: id.into(),
            text: text.into(),
            is_error,
            result: None,
            pictures: None,
            began: None,
            ended: None,
            mode: None,
        }
    }

    fn result_row(id: &str) -> ChatViewRow {
        let mut row = row(RowRole::User, "");
        row.results = Some(vec![tool_result(id, "ok", false)]);
        row
    }

    fn shown(rows: &[ChatViewRow], busy: bool) -> Vec<Vec<String>> {
        claude_items(rows, busy)
            .into_iter()
            .map(|item| match item {
                ChatViewItem::Calls { calls, .. } => {
                    let mut out = vec!["calls".to_string()];
                    out.extend(calls.into_iter().map(|call| call.subject));
                    out
                }
                ChatViewItem::Compacted { summary, .. } => {
                    vec!["compacted".to_string(), summary]
                }
                ChatViewItem::Background { state, call, text, .. } => vec![
                    match state {
                        BackgroundState::Done => "done",
                        BackgroundState::Failed => "failed",
                        BackgroundState::Stopped => "stopped",
                        BackgroundState::Running => "running",
                    }
                    .to_string(),
                    match call {
                        Some(call) => call.subject.clone(),
                        None => "null".to_string(),
                    },
                    text,
                ],
                ChatViewItem::Questions { answers, .. } => {
                    vec!["questions".to_string(), format!("{answers:?}")]
                }
                ChatViewItem::Stopped { .. } => vec!["stopped".to_string()],
                ChatViewItem::Ended { .. } => vec!["ended".to_string()],
                ChatViewItem::Message { text, .. } => vec!["message".to_string(), text],
                ChatViewItem::Prose { text, .. } => vec!["prose".to_string(), text],
                ChatViewItem::Output { text, .. } => vec!["output".to_string(), text],
                ChatViewItem::Note { text, .. } => vec!["note".to_string(), text],
                ChatViewItem::Plan { text, .. } => vec!["plan".to_string(), text],
                ChatViewItem::Thought { text, .. } => vec!["thought".to_string(), text],
                ChatViewItem::Notice { text, .. } => vec!["notice".to_string(), text],
            })
            .collect()
    }

    fn strs(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| item.to_string()).collect()
    }

    #[test]
    fn tells_a_picture_in_claude_codes_input_box_alone() {
        assert!(names_pasted_picture("[Image #12] What is wrong?"));
        assert!(!names_pasted_picture("[Pasted text #1 +29 lines] [Image]"));
    }

    #[test]
    fn shows_what_the_user_and_claude_wrote_and_grouped_calls() {
        let rows = vec![
            named(row(RowRole::User, "Fix it"), "1"),
            with_uses(named(row(RowRole::Assistant, "Let me look."), "2"), vec![bash("1", "ls")]),
            result_row("1"),
            with_uses(named(row(RowRole::Assistant, ""), "3"), vec![bash("2", "cat a"), bash("3", "cat b")]),
            result_row("2"),
            result_row("3"),
            named(row(RowRole::Assistant, "Fixed."), "4"),
            with_uses(named(row(RowRole::Assistant, ""), "5"), vec![bash("4", "git diff")]),
        ];
        assert_eq!(
            shown(&rows, false),
            vec![
                strs(&["message", "Fix it"]),
                strs(&["prose", "Let me look."]),
                strs(&["calls", "ls", "cat a", "cat b"]),
                strs(&["prose", "Fixed."]),
                strs(&["calls", "git diff"]),
            ]
        );
    }

    #[test]
    fn a_call_runs_until_something_came_of_it_while_busy() {
        let calling = with_uses(
            row(RowRole::Assistant, ""),
            vec![tool_use("1", "Bash", json!({}))],
        );
        let came = |is_error: bool| {
            let mut r = row(RowRole::User, "");
            r.results = Some(vec![tool_result("1", "", is_error)]);
            r
        };
        let status = |rows: &[ChatViewRow], busy: bool| -> Option<ToolStatus> {
            match claude_items(rows, busy).into_iter().next() {
                Some(ChatViewItem::Calls { calls, .. }) => Some(calls[0].status),
                _ => None,
            }
        };
        assert_eq!(status(std::slice::from_ref(&calling), true), Some(ToolStatus::Running));
        assert_eq!(status(std::slice::from_ref(&calling), false), Some(ToolStatus::Done));
        assert_eq!(status(&[calling.clone(), came(false)], true), Some(ToolStatus::Done));
        assert_eq!(status(&[calling, came(true)], true), Some(ToolStatus::Failed));
    }

    #[test]
    fn a_call_has_when_it_began_and_was_done() {
        let mut calling = with_uses(
            row(RowRole::Assistant, ""),
            vec![ToolUse {
                id: "1".into(),
                name: "Bash".into(),
                input: json!({ "command": "ls" }),
                began: Some(10.0),
                ended: None,
            }],
        );
        calling.id = "c".into();
        let times = |began: Option<f64>, ended: Option<f64>| -> (Option<f64>, Option<f64>) {
            let mut came = row(RowRole::User, "");
            came.results = Some(vec![ToolResult {
                id: "1".into(),
                text: String::new(),
                is_error: false,
                result: None,
                pictures: None,
                began,
                ended,
                mode: None,
            }]);
            match claude_items(&[calling.clone(), came], false).into_iter().next() {
                Some(ChatViewItem::Calls { calls, .. }) => (calls[0].began, calls[0].ended),
                _ => (None, None),
            }
        };
        assert_eq!(times(None, None), (Some(10.0), None));
        assert_eq!(times(None, Some(30.0)), (Some(10.0), Some(30.0)));
        assert_eq!(times(Some(20.0), Some(30.0)), (Some(20.0), Some(30.0)));
    }

    #[test]
    fn ends_a_turn_once_with_how_long_it_took() {
        let answer = row(RowRole::Assistant, "Done.");
        let mut ended = named(row(RowRole::Ended, ""), "e");
        ended.took = Some(5000.0);
        let stopped = named(row(RowRole::User, "[Request interrupted by user]"), "s");
        let ends = |rows: &[ChatViewRow]| -> Vec<ChatViewItem> {
            let mut all = vec![row(RowRole::Assistant, "Done.")];
            all.extend(rows.iter().cloned());
            claude_items(&all, false).into_iter().skip(1).collect()
        };
        let only_ended = ends(&[ended.clone()]);
        assert_eq!(
            only_ended,
            vec![ChatViewItem::Ended {
                id: "e".into(),
                took: 5000.0
            }]
        );
        let only_stopped = ends(std::slice::from_ref(&stopped));
        assert_eq!(
            only_stopped,
            vec![ChatViewItem::Stopped {
                id: "s".into(),
                took: None
            }]
        );
        let both = vec![ChatViewItem::Stopped {
            id: "s".into(),
            took: Some(5000.0),
        }];
        assert_eq!(ends(&[stopped.clone(), ended.clone()]), both);
        assert_eq!(ends(&[ended.clone(), stopped.clone()]), both);
        let three = ends(&[ended, answer, stopped]);
        assert_eq!(three.len(), 3);
    }

    #[test]
    fn a_plan_by_itself_approved_or_not_and_words_as_a_message() {
        let input = json!({ "plan": "# Plan" });
        let asked = with_uses(
            row(RowRole::Assistant, ""),
            vec![tool_use("1", "ExitPlanMode", input)],
        );
        let after = |text: &str, is_error: bool| -> Vec<ChatViewItem> {
            let mut came = row(RowRole::User, "");
            came.results = Some(vec![tool_result("1", text, is_error)]);
            claude_items(&[asked.clone(), came], true)
        };
        let plan = ChatViewItem::Plan {
            id: "1".into(),
            text: "# Plan".into(),
            approved: false,
            writing: None,
            mode: None,
        };
        assert_eq!(claude_items(std::slice::from_ref(&asked), true), vec![plan.clone()]);
        assert_eq!(
            after("User has approved your plan.", false),
            vec![ChatViewItem::Plan {
                id: "1".into(),
                text: "# Plan".into(),
                approved: true,
                writing: None,
                mode: None,
            }]
        );
        let mut came = row(RowRole::User, "");
        let mut value = tool_result("1", "", false);
        value.result = Some(json!({ "plan": "# Another" }));
        value.mode = Some("auto".into());
        came.results = Some(vec![value]);
        assert_eq!(
            claude_items(&[asked.clone(), came], true),
            vec![ChatViewItem::Plan {
                id: "1".into(),
                text: "# Another".into(),
                approved: true,
                writing: None,
                mode: Some("auto".into()),
            }]
        );
        let stopped = "The user doesn't want to take this action right now. STOP what you are doing";
        assert_eq!(after(stopped, true), vec![plan.clone()]);
        let message = claude_words("Smaller steps")["hookSpecificOutput"]["decision"]["message"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(
            after(&message, true),
            vec![
                plan.clone(),
                ChatViewItem::Message {
                    id: "1/words".into(),
                    text: "Smaller steps".into(),
                    at: None,
                    rewinds: None,
                }
            ]
        );
        match after("You are not in plan mode.", true).as_slice() {
            [ChatViewItem::Calls { calls, .. }] => {
                assert_eq!(calls[0].status, ToolStatus::Failed);
                assert!(matches!(calls[0].parts[0], ToolPart::Prose { .. }));
                assert!(matches!(
                    calls[0].parts[1],
                    ToolPart::Output { failed: true, .. }
                ));
            }
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn questions_by_themselves_with_answers_and_words_as_a_message() {
        let input = json!({ "questions": [{ "question": "Which?", "options": [{ "label": "Blue" }] }] });
        let asks = tool_use("1", "AskUserQuestion", input);
        let came_row = |text: &str, is_error: bool, result: Option<Value>| {
            let mut came = row(RowRole::User, "");
            let mut value = tool_result("1", text, is_error);
            value.result = result;
            came.results = Some(vec![value]);
            came
        };
        let options = vec![QuestionOption {
            label: "Blue".into(),
            description: String::new(),
            preview: None,
        }];
        let questions = vec![AskedQuestion {
            question: "Which?".into(),
            header: String::new(),
            options,
            several: false,
            current: None,
        }];
        let asked = ChatViewItem::Questions {
            id: "1".into(),
            questions: questions.clone(),
            answers: None,
        };
        let waits = with_uses(row(RowRole::Assistant, ""), vec![asks.clone()]);
        assert_eq!(claude_items(std::slice::from_ref(&waits), true), vec![asked.clone()]);
        let unwritten = with_uses(
            row(RowRole::Assistant, ""),
            vec![tool_use("1", "AskUserQuestion", json!({}))],
        );
        assert_eq!(claude_items(&[unwritten], true), vec![]);
        let with_answers = claude_items(
            &[
                waits.clone(),
                came_row("", false, Some(json!({ "answers": { "Which?": "Blue" } }))),
            ],
            true,
        );
        assert_eq!(
            with_answers,
            vec![ChatViewItem::Questions {
                id: "1".into(),
                questions: questions.clone(),
                answers: Some(vec!["Blue".into()]),
            }]
        );
        let none = ChatViewItem::Questions {
            id: "1".into(),
            questions: questions.clone(),
            answers: Some(vec![String::new()]),
        };
        let stopped = "The user doesn't want to take this action right now. STOP what you are doing";
        assert_eq!(
            claude_items(&[waits.clone(), came_row(stopped, true, None)], true),
            vec![none.clone()]
        );
        let message = claude_words("Neither")["hookSpecificOutput"]["decision"]["message"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(
            claude_items(&[waits.clone(), came_row(&message, true, None)], true),
            vec![
                none.clone(),
                ChatViewItem::Message {
                    id: "1/words".into(),
                    text: "Neither".into(),
                    at: None,
                    rewinds: None,
                }
            ]
        );
        let talks = claude_words("The user wants to clarify these questions.")["hookSpecificOutput"]
            ["decision"]["message"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(
            claude_items(&[waits.clone(), came_row(&talks, true, None)], true),
            vec![none]
        );
        match claude_items(&[waits, came_row("InputValidationError", true, None)], true).as_slice() {
            [ChatViewItem::Calls { calls, .. }] => {
                assert_eq!(calls[0].status, ToolStatus::Failed);
                assert_eq!(calls[0].subject, "Which?");
            }
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn tells_what_the_user_wrote_from_what_claude_writes_in_their_name() {
        let rows = vec![
            row(
                RowRole::User,
                "<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>opus</command-args>",
            ),
            row(
                RowRole::User,
                "<local-command-stdout>Set to \u{1b}[1mOpus\u{1b}[22m</local-command-stdout>",
            ),
            row(RowRole::User, "<bash-input>git status</bash-input>"),
            row(
                RowRole::User,
                "<bash-stdout>clean</bash-stdout><bash-stderr></bash-stderr>",
            ),
            row(
                RowRole::User,
                "<bash-stdout></bash-stdout><bash-stderr></bash-stderr>",
            ),
            row(
                RowRole::User,
                "<task-notification>\n<task-id>b1</task-id>\n<summary>The build is done</summary>\n</task-notification>",
            ),
            row(RowRole::User, "[Request interrupted by user for tool use]"),
            row(
                RowRole::User,
                "<system-reminder>\nBe brief.\n</system-reminder>",
            ),
            row(
                RowRole::User,
                "Look\n<system-reminder>\nBe brief.\n</system-reminder>",
            ),
            row(
                RowRole::User,
                "<system-reminder>\nBe brief.\n</system-reminder>\nWhat is <task-notification>?",
            ),
            row(
                RowRole::User,
                "Read this:\n<pasted_content id=\"a1\">\nline 1\nline 2\n</pasted_content>\nand go on",
            ),
            row(
                RowRole::User,
                "This session is being continued from a previous conversation that ran out of context. So far…",
            ),
            row(RowRole::Notice, "\u{1b}[2mUnknown command: /nothing\u{1b}[22m"),
        ];
        assert_eq!(
            shown(&rows, false),
            vec![
                strs(&["message", "/model opus"]),
                strs(&["output", "Set to Opus"]),
                strs(&["message", "! git status"]),
                strs(&["output", "clean"]),
                strs(&["note", "The build is done"]),
                strs(&["stopped"]),
                strs(&["message", "Look"]),
                strs(&["message", "What is <task-notification>?"]),
                strs(&["message", "Read this:\nline 1\nline 2\nand go on"]),
                strs(&["compacted", "So far…"]),
                strs(&["note", "Unknown command: /nothing"]),
            ]
        );
    }

    #[test]
    fn a_message_has_when_it_was_sent_and_whether_one_can_go_back() {
        let mut look = row(RowRole::User, "Look");
        look.at = Some(5.0);
        look.rewinds = Some(true);
        let items = claude_items(
            &[look, row(RowRole::User, "Go"), row(RowRole::Assistant, "Yes")],
            false,
        );
        assert_eq!(
            items[0],
            ChatViewItem::Message {
                id: "r".into(),
                text: "Look".into(),
                at: Some(5.0),
                rewinds: Some(true)
            }
        );
        assert_eq!(
            items[1],
            ChatViewItem::Message {
                id: "r".into(),
                text: "Go".into(),
                at: None,
                rewinds: None
            }
        );
        assert_eq!(
            items[2],
            ChatViewItem::Prose {
                id: "r".into(),
                text: "Yes".into()
            }
        );
    }

    #[test]
    fn tells_of_something_in_the_background_by_the_call_that_began_it() {
        let told = |lines: &[&str]| {
            row(
                RowRole::User,
                &format!(
                    "<task-notification>\n<task-id>b1</task-id>\n{}\n</task-notification>",
                    lines.join("\n")
                ),
            )
        };
        let ended = |id: &str, state: &str| {
            told(&[
                &format!("<tool-use-id>{id}</tool-use-id>"),
                &format!("<status>{state}</status>"),
                "<summary>Background command \"Run the tests\" ended</summary>",
            ])
        };
        let rows = vec![
            with_uses(row(RowRole::Assistant, ""), vec![bash("1", "npm test")]),
            result_row("1"),
            ended("1", "completed"),
            ended("1", "failed"),
            ended("1", "killed"),
            ended("0", "completed"),
            told(&[
                "<summary>Monitor event: \"Watch the server\"</summary>",
                "<event>Ready\n<status>failed</status></event>",
            ]),
        ];
        assert_eq!(
            shown(&rows, false),
            vec![
                strs(&["calls", "npm test"]),
                strs(&["done", "npm test", ""]),
                strs(&["failed", "npm test", ""]),
                strs(&["stopped", "npm test", ""]),
                strs(&["done", "null", ""]),
                strs(&["running", "null", "Ready\n<status>failed</status>"]),
            ]
        );
    }

    #[test]
    fn summaries_leave_out_what_claude_tells_the_model_around_them() {
        let start = "This session is being continued from a previous conversation that ran out of context.";
        let reminder = "<system-reminder>\n<tools-used>Bash</tools-used>\n</system-reminder>";
        let more = "If you need specific details from before compaction (like code), read it at: /a";
        let summary = "1. The task:\n   Fix it.";
        let whole = format!("{start} The summary below covers it.\n\n{reminder}\nSummary:\n{summary}");
        let go_on = "\nContinue the conversation from where it left off.";
        assert_eq!(
            shown(&[row(RowRole::User, &format!("{whole}\n\n{more}{go_on}"))], false),
            vec![strs(&["compacted", summary])]
        );
        assert_eq!(
            shown(&[row(RowRole::User, &format!("{whole}\n\n{more}\n\n{more}{go_on}"))], false),
            vec![strs(&["compacted", summary])]
        );
        assert_eq!(
            shown(&[row(RowRole::User, &whole)], false),
            vec![strs(&["compacted", summary])]
        );
    }

    #[test]
    fn background_subagent_answers_go_with_the_call_that_started_it() {
        let agent = tool_use(
            "a",
            "Agent",
            json!({ "description": "Count", "prompt": "Count it" }),
        );
        let started = vec![
            with_uses(row(RowRole::Assistant, ""), vec![agent]),
            {
                let mut r = row(RowRole::User, "");
                let mut value = tool_result(
                    "a",
                    "Async agent launched successfully. (This tool result is internal metadata.)",
                    false,
                );
                value.result = Some(json!({ "isAsync": true, "status": "async_launched", "agentId": "x" }));
                r.results = Some(vec![value]);
                r
            },
        ];
        let told = |result: &str| {
            row(
                RowRole::User,
                &format!(
                    "<task-notification>\n<tool-use-id>a</tool-use-id>\n<summary>Done</summary>\n<result>{result}</result>\n</task-notification>"
                ),
            )
        };
        let parts = |rows: &[ChatViewRow]| -> Vec<String> {
            let mut all = started.clone();
            all.extend(rows.iter().cloned());
            match claude_items(&all, false).into_iter().next() {
                Some(ChatViewItem::Calls { calls, .. }) => calls[0]
                    .parts
                    .iter()
                    .filter_map(|part| part.text().map(str::to_string))
                    .collect(),
                _ => Vec::new(),
            }
        };
        assert_eq!(parts(&[]), vec!["Count it".to_string()]);
        assert_eq!(
            parts(&[told("It has **1** line.\n\n- `a.txt`")]),
            vec![
                "Count it".to_string(),
                "It has **1** line.\n\n- `a.txt`".to_string()
            ]
        );
        assert_eq!(
            parts(&[told("One."), told("Two.")]),
            vec!["Count it".to_string(), "Two.".to_string()]
        );
        let reminder = row(
            RowRole::User,
            &format!(
                "<system-reminder>\nThis is an automated event.\n\n{}\n</system-reminder>",
                told("It has 1.").text
            ),
        );
        assert_eq!(
            parts(std::slice::from_ref(&reminder)),
            vec!["Count it".to_string(), "It has 1.".to_string()]
        );
        assert!(shown(&[reminder], false).is_empty());
    }

    type TaskCase = (&'static str, Value, Option<Value>, &'static str);

    fn tasks(calls: &[TaskCase]) -> Vec<Vec<String>> {
        let mut rows: Vec<ChatViewRow> = Vec::new();
        for (index, (name, input, result, text)) in calls.iter().enumerate() {
            rows.push(with_uses(
                row(RowRole::Assistant, ""),
                vec![tool_use(&format!("t{index}"), name, input.clone())],
            ));
            if let Some(result) = result {
                let mut r = row(RowRole::User, "");
                let mut value = tool_result(&format!("t{index}"), text, false);
                value.result = Some(result.clone());
                r.results = Some(vec![value]);
                rows.push(r);
            }
        }
        let item = claude_items(&rows, true).into_iter().next();
        let calls = match item {
            Some(ChatViewItem::Calls { calls, .. }) => calls,
            _ => Vec::new(),
        };
        calls
            .into_iter()
            .map(|call| {
                let mut out = vec![call.subject];
                for part in &call.parts {
                    match part {
                        ToolPart::Todos { todos } => {
                            let marks = |status: TodoStatus| match status {
                                TodoStatus::Open => " ",
                                TodoStatus::Now => ">",
                                TodoStatus::Done => "x",
                                TodoStatus::Dropped => "-",
                            };
                            let text = todos
                                .iter()
                                .map(|todo| format!("{} {}", marks(todo.status), todo.text))
                                .collect::<Vec<_>>()
                                .join(", ");
                            out.push(text);
                        }
                        other => {
                            let text = other.text().map(str::to_string).unwrap_or_else(|| {
                                format!("{other:?}")
                            });
                            let status = match call.status {
                                ToolStatus::Running => "running",
                                ToolStatus::Done => "done",
                                ToolStatus::Failed => "failed",
                            };
                            out.push(format!("{status}: {text}"));
                        }
                    }
                }
                out
            })
            .collect()
    }

    fn create(id: &str, subject: &str) -> TaskCase {
        (
            "TaskCreate",
            json!({ "subject": subject, "description": "At length" }),
            Some(json!({ "task": { "id": id, "subject": subject } })),
            "",
        )
    }

    fn update(task_id: &str, input: Value) -> TaskCase {
        let mut object = match input {
            Value::Object(map) => map,
            _ => Map::new(),
        };
        object.insert("taskId".into(), json!(task_id));
        (
            "TaskUpdate",
            Value::Object(object),
            Some(json!({ "success": true, "taskId": task_id })),
            "",
        )
    }

    #[test]
    fn what_claude_means_to_do_is_all_of_it_at_each_call() {
        let cases = vec![
            create("1", "Look"),
            create("2", "Build"),
            update("1", json!({ "status": "in_progress" })),
            update("1", json!({ "status": "completed" })),
            update("2", json!({ "subject": "Build it" })),
            update("2", json!({ "status": "deleted" })),
        ];
        assert_eq!(
            tasks(&cases),
            vec![
                strs(&["Look", "  Look"]),
                strs(&["Build", "  Look,   Build"]),
                strs(&["Look", "> Look,   Build"]),
                strs(&["Look", "x Look,   Build"]),
                strs(&["Build it", "x Look,   Build it"]),
                strs(&["Build it", "x Look"]),
            ]
        );
    }

    #[test]
    fn tasks_start_anew_once_all_of_them_are_done() {
        let done = update("1", json!({ "status": "completed" }));
        let result = tasks(&[create("1", "Look"), done, create("2", "Build")]);
        assert_eq!(result.last().unwrap(), &strs(&["Build", "  Build"]));
    }

    #[test]
    fn tasks_are_known_by_a_list_or_by_the_number_of_one_nothing_names() {
        let listed = json!([
            { "id": "3", "subject": "Test", "status": "in_progress" },
            { "id": "4", "subject": "Ship", "status": "pending" }
        ]);
        let cases = vec![
            update("3", json!({ "status": "completed" })),
            ("TaskList", json!({}), Some(json!({ "tasks": listed })), ""),
            ("TaskGet", json!({ "taskId": "4" }), Some(json!({ "task": { "id": "4", "subject": "Ship", "status": "pending" } })), ""),
        ];
        assert_eq!(
            tasks(&cases),
            vec![
                strs(&["", "x #3"]),
                strs(&["", "> Test,   Ship"]),
                strs(&["Ship", "> Test,   Ship"]),
            ]
        );
    }

    #[test]
    fn tasks_stay_as_they_were_where_a_call_failed_or_is_not_done() {
        let cases = vec![
            create("1", "Look"),
            (
                "TaskUpdate",
                json!({ "taskId": "9", "status": "completed" }),
                Some(json!({ "success": false, "taskId": "9" })),
                "Task not found",
            ),
            ("TaskCreate", json!({ "subject": "Build" }), None, ""),
            update("1", json!({ "status": "completed" })),
        ];
        assert_eq!(
            tasks(&cases),
            vec![
                strs(&["Look", "  Look"]),
                strs(&["", "failed: Task not found"]),
                strs(&["Build", "  Look,   Build"]),
                strs(&["Look", "x Look"]),
            ]
        );
    }

    fn call(
        name: &str,
        input: Value,
        result: Option<(&str, bool, Option<Value>)>,
    ) -> ToolCall {
        let use_ = tool_use("1", name, input);
        let result = result.map(|(text, is_error, result_value)| ToolResult {
            id: "1".into(),
            text: text.into(),
            is_error,
            result: result_value,
            pictures: None,
            began: None,
            ended: None,
            mode: None,
        });
        tool_call(&use_, result.as_ref(), true, None)
    }

    fn ok_call(name: &str, input: Value) -> ToolCall {
        call(name, input, Some(("ok", false, None)))
    }

    fn failed_parts(text: &str) -> Vec<ToolPart> {
        call("Bash", json!({ "command": "npm test" }), Some((text, true, None)))
            .parts[1..]
            .to_vec()
    }

    #[test]
    fn a_call_says_what_it_is_for_on_one_line() {
        assert_eq!(
            ok_call(
                "Bash",
                json!({ "command": "ls", "description": "List the files" })
            )
            .subject,
            "ls"
        );
        assert_eq!(
            ok_call("Bash", json!({ "command": "\n  ls -la\n  pwd" })).subject,
            "ls -la"
        );
        assert_eq!(
            ok_call("Grep", json!({ "pattern": "TODO", "path": "src" })).subject,
            "TODO"
        );
        let read = ok_call("Read", json!({ "file_path": "/work/a.ts" }));
        assert_eq!(read.subject, "/work/a.ts");
        assert_eq!(read.file.as_deref(), Some("/work/a.ts"));
        assert_eq!(
            ok_call("AskUserQuestion", json!({ "questions": [{ "question": "Which one?" }] })).subject,
            "Which one?"
        );
        let mcp = ok_call("mcp__github__list_issues", json!({ "query": "bug" }));
        assert_eq!(mcp.name, "github: list_issues");
        assert_eq!(mcp.subject, "bug");
        for input in [json!(null), json!("ls"), json!([]), json!({}), json!({ "command": 3 })] {
            assert_eq!(ok_call("Bash", input).subject, "");
        }
    }

    #[test]
    fn a_command_shows_what_it_printed_in_colors() {
        let printed = "\u{1b}[32ma.txt\u{1b}[0m";
        let result = call(
            "Bash",
            json!({ "command": "ls" }),
            Some((
                &format!("\u{1b}[2K\u{1b}[?25l{printed}\n"),
                false,
                None,
            )),
        );
        assert_eq!(
            result.parts,
            vec![
                ToolPart::Command {
                    text: "ls".into(),
                    language: ShellLanguage::Sh,
                    purpose: None,
                },
                ToolPart::Output {
                    text: printed.into(),
                    failed: false,
                    exit: None,
                },
            ]
        );
        assert_eq!(
            call(
                "Bash",
                json!({ "command": "true" }),
                Some(("(Bash completed with no output)", false, None))
            )
            .parts
            .len(),
            1
        );
    }

    #[test]
    fn a_command_has_its_purpose_and_watched_ones_too() {
        let purpose = "See what fails";
        let given = json!({ "command": "tail -f a.log", "description": purpose });
        let command = ToolPart::Command {
            text: "tail -f a.log".into(),
            language: ShellLanguage::Sh,
            purpose: Some(purpose.into()),
        };
        assert_eq!(call("Bash", given.clone(), None).parts, vec![command.clone()]);
        assert_eq!(
            call("PowerShell", given.clone(), None).parts,
            vec![ToolPart::Command {
                text: "tail -f a.log".into(),
                language: ShellLanguage::Ps1,
                purpose: Some(purpose.into()),
            }]
        );
        let mut monitor_input = given;
        monitor_input.as_object_mut().unwrap().insert("timeout_ms".into(), json!(1));
        let monitored = call("Monitor", monitor_input, None);
        assert_eq!(monitored.subject, "tail -f a.log");
        assert_eq!(monitored.parts, vec![command]);
        let socket = json!({ "ws": { "url": "wss://a.dev" }, "description": "Deploys" });
        let watched = call("Monitor", socket.clone(), None);
        assert_eq!(watched.subject, "Deploys");
        assert_eq!(
            watched.parts,
            vec![input_part(&fields_of(&socket))]
        );
    }

    #[test]
    fn a_failing_command_tells_its_exit_code_apart() {
        assert_eq!(
            failed_parts("Exit code 1\nIt broke"),
            vec![ToolPart::Output {
                text: "It broke".into(),
                failed: true,
                exit: Some(1)
            }]
        );
        assert_eq!(
            failed_parts("Exit code 127"),
            vec![ToolPart::Output {
                text: String::new(),
                failed: true,
                exit: Some(127)
            }]
        );
        assert_eq!(
            failed_parts("Command timed out after 2m"),
            vec![ToolPart::Output {
                text: "Command timed out after 2m".into(),
                failed: true,
                exit: None
            }]
        );
    }

    #[test]
    fn shows_what_went_wrong_with_how_a_tool_was_called() {
        let result = call(
            "Read",
            json!({ "file_path": "/a" }),
            Some(("<tool_use_error>No file</tool_use_error>", true, None)),
        );
        assert_eq!(result.status, ToolStatus::Failed);
        assert_eq!(
            result.parts,
            vec![ToolPart::Output {
                text: "No file".into(),
                failed: true,
                exit: None
            }]
        );
    }

    #[test]
    fn an_edit_shows_what_was_asked_and_then_what_it_did() {
        let input = json!({ "file_path": "/a.txt", "old_string": "two", "new_string": "TWO" });
        let asked = call("Edit", input.clone(), None);
        assert_eq!(asked.lines, None);
        assert_eq!(
            asked.parts,
            vec![ToolPart::Edit {
                name: "/a.txt".into(),
                before: "two".into(),
                after: "TWO".into(),
            }]
        );
        let hunk = json!({
            "oldStart": 1, "oldLines": 3, "newStart": 1, "newLines": 4,
            "lines": [" one", "-two", "+TWO", "+two and a half", " three"]
        });
        let done = call(
            "Edit",
            input.clone(),
            Some(("", false, Some(json!({ "structuredPatch": [hunk] })))),
        );
        assert_eq!(done.lines, Some(LineCount { added: 2, removed: 1 }));
        assert_eq!(
            done.parts,
            vec![ToolPart::Patch {
                patch: [
                    "--- a//a.txt",
                    "+++ b//a.txt",
                    "@@ -1,3 +1,4 @@",
                    " one",
                    "-two",
                    "+TWO",
                    "+two and a half",
                    " three",
                    "",
                ]
                .join("\n"),
            }]
        );
        let failed = call("Edit", input, Some(("String not found", true, None)));
        assert_eq!(failed.lines, None);
        assert_eq!(failed.status, ToolStatus::Failed);
        assert!(matches!(failed.parts[0], ToolPart::Edit { .. }));
        assert_eq!(
            failed.parts[1],
            ToolPart::Output {
                text: "String not found".into(),
                failed: true,
                exit: None
            }
        );
    }

    #[test]
    fn a_new_file_is_shown_whole_with_its_lines() {
        let input = json!({ "file_path": "/a.txt", "content": "one\ntwo\n" });
        let written = call(
            "Write",
            input.clone(),
            Some(("", false, Some(json!({ "structuredPatch": [] })))),
        );
        assert_eq!(written.lines, Some(LineCount { added: 2, removed: 0 }));
        assert_eq!(
            written.parts,
            vec![ToolPart::Code {
                text: "one\ntwo\n".into(),
                name: "/a.txt".into(),
            }]
        );
        let empty = call(
            "Write",
            json!({ "file_path": "/a.txt", "content": "" }),
            Some(("", false, Some(json!({})))),
        );
        assert_eq!(empty.lines, None);
    }

    #[test]
    fn pictures_are_counted_and_their_words_left_out() {
        let shot = "[Image: source: /me/.claude/cache/a [1].png]";
        let read_item = tool_call(
            &tool_use("1", "Read", json!({ "file_path": "/a.png" })),
            Some(&ToolResult {
                id: "1".into(),
                text: String::new(),
                is_error: false,
                result: None,
                pictures: Some(1),
                began: None,
                ended: None,
                mode: None,
            }),
            true,
            None,
        );
        assert_eq!(read_item.pictures, Some(1));
        assert_eq!(read_item.parts, vec![]);
        let both = tool_call(
            &tool_use("1", "mcp__shots__both", json!({})),
            Some(&ToolResult {
                id: "1".into(),
                text: format!("{shot}\nTwo of them.\n{shot}"),
                is_error: false,
                result: None,
                pictures: Some(2),
                began: None,
                ended: None,
                mode: None,
            }),
            true,
            None,
        );
        assert_eq!(both.pictures, Some(2));
        assert_eq!(
            both.parts,
            vec![ToolPart::Output {
                text: "Two of them.".into(),
                failed: false,
                exit: None,
            }]
        );
        let without = call("mcp__shots__both", json!({}), Some((shot, false, None)));
        assert_eq!(without.pictures, None);
        assert_eq!(
            without.parts,
            vec![ToolPart::Output {
                text: shot.into(),
                failed: false,
                exit: None
            }]
        );
    }

    #[test]
    fn a_read_leaves_out_what_claude_adds_for_the_model() {
        let note = "<system-reminder>This memory is 3 days old.</system-reminder>";
        let read = |text: String| {
            call("Read", json!({ "file_path": "/a.md" }), Some((&text, false, None))).parts
        };
        assert_eq!(
            read(format!("{note}\n1\tone\n2\t{note}")),
            vec![ToolPart::Output {
                text: format!("1\tone\n2\t{note}"),
                failed: false,
                exit: None,
            }]
        );
        assert_eq!(read(note.into()), vec![]);
        assert_eq!(
            call("Bash", json!({ "command": "cat a" }), Some((note, false, None)))
                .parts
                .len(),
            2
        );
    }

    #[test]
    fn a_todo_list_and_a_subagent_are_shown() {
        let todo = ok_call(
            "TodoWrite",
            json!({ "todos": [
                { "content": "One", "status": "completed" },
                { "content": "Two", "status": "in_progress" },
                { "content": "Three", "status": "pending" }
            ] }),
        );
        assert_eq!(todo.subject, "Two");
        assert_eq!(
            todo.parts,
            vec![ToolPart::Todos {
                todos: vec![
                    Todo { text: "One".into(), status: TodoStatus::Done },
                    Todo { text: "Two".into(), status: TodoStatus::Now },
                    Todo { text: "Three".into(), status: TodoStatus::Open },
                ]
            }]
        );
        assert_eq!(
            call("Agent", json!({ "prompt": "Look" }), Some(("Found it", false, None))).parts,
            vec![
                ToolPart::Prose { text: "Look".into() },
                ToolPart::Prose { text: "Found it".into() },
            ]
        );
    }

    #[test]
    fn leaves_out_framing_around_a_subagent_and_skill_words() {
        let framed = "[Subagent hand-back] The report follows:\n  It has 1 line.\nagentId: x";
        let content = json!([{ "type": "text", "text": "It has 1 line." }]);
        let parts = call(
            "Agent",
            json!({ "prompt": "Look" }),
            Some((
                framed,
                false,
                Some(json!({ "status": "completed", "content": content })),
            )),
        )
        .parts;
        assert_eq!(
            parts[1],
            ToolPart::Prose {
                text: "It has 1 line.".into()
            }
        );
        assert_eq!(
            call(
                "Skill",
                json!({ "skill": "commit" }),
                Some(("Launching skill: commit", false, None))
            )
            .parts,
            vec![]
        );
    }

    fn pages(items: &[(&str, &str)]) -> ToolPart {
        ToolPart::Pages {
            pages: items
                .iter()
                .map(|(title, url)| FoundPage {
                    title: (*title).into(),
                    address: (*url).into(),
                    excerpt: String::new(),
                })
                .collect(),
        }
    }

    fn search(results: Value) -> Vec<ToolPart> {
        call(
            "WebSearch",
            json!({ "query": "owls" }),
            Some(("Links: […]", false, Some(json!({ "results": results })))),
        )
        .parts
    }

    #[test]
    fn a_search_shows_pages_once_and_what_the_model_says() {
        let owls = json!({ "title": "Owls", "url": "https://owls.dev/a" });
        let bats = json!({ "title": "Bats", "url": "https://bats.dev/" });
        assert_eq!(
            search(json!([
                { "content": [owls, bats] },
                "Owls hunt at **night**.",
                { "content": [owls] }
            ])),
            vec![
                pages(&[("Owls", "https://owls.dev/a"), ("Bats", "https://bats.dev/")]),
                ToolPart::Prose {
                    text: "Owls hunt at **night**.".into()
                },
            ]
        );
        assert_eq!(
            search(json!(["<search_query>owls</search_query>"])),
            vec![pages(&[])]
        );
        assert_eq!(
            search(json!(["Owls hunt at night."])),
            vec![ToolPart::Prose {
                text: "Owls hunt at night.".into()
            }]
        );
        assert_eq!(
            search(json!([{ "content": [{ "title": "Bad", "url": "file:///etc/hosts" }] }])),
            vec![pages(&[])]
        );
    }

    fn ask(tool: &str, input: Value, suggestions: Vec<Value>) -> AskCard {
        claude_ask_card(&ChatViewAsk {
            id: 7,
            tool: tool.into(),
            input: fields_of(&input),
            agent: None,
            suggestions,
            skips: None,
            edited: None,
        })
    }

    fn rules(destination: &str, rule_contents: &[&str]) -> Value {
        json!({
            "type": "addRules",
            "behavior": "allow",
            "destination": destination,
            "rules": rule_contents.iter().map(|rule| json!({ "toolName": "Bash", "ruleContent": rule })).collect::<Vec<_>>(),
        })
    }

    fn always(suggestions: Vec<Value>) -> Option<AlwaysAllowed> {
        match ask("Bash", json!({ "command": "npm test" }), suggestions) {
            AskCard::Approval { always, .. } => always,
            _ => None,
        }
    }

    fn parts_of(tool: &str, input: Value) -> Option<Vec<ToolPart>> {
        match ask(tool, input, vec![]) {
            AskCard::Approval { calls, .. } => Some(calls[0].parts.clone()),
            _ => None,
        }
    }

    #[test]
    fn asks_to_allow_a_call_and_says_what_always_allow_takes_in() {
        match ask("Bash", json!({ "command": "npm test" }), vec![]) {
            AskCard::Approval { calls, always } => {
                assert_eq!(calls[0].name, "Bash");
                assert_eq!(calls[0].subject, "npm test");
                assert_eq!(always, None);
            }
            other => panic!("unexpected: {other:?}"),
        }
        assert_eq!(
            always(vec![rules("localSettings", &["npm test:*", "npm run:*"])]),
            Some(AlwaysAllowed::These {
                these: vec!["npm test:*".into(), "npm run:*".into()],
                session: false
            })
        );
        assert_eq!(
            always(vec![rules("session", &["npm test:*"])]),
            Some(AlwaysAllowed::These {
                these: vec!["npm test:*".into()],
                session: true
            })
        );
        assert_eq!(
            always(vec![json!({
                "type": "addRules", "behavior": "allow", "destination": "session",
                "rules": [{ "toolName": "mcp__github__get" }]
            })]),
            Some(AlwaysAllowed::These {
                these: vec!["github: get".into()],
                session: true
            })
        );
        assert_eq!(
            always(vec![json!({ "type": "setMode", "mode": "acceptEdits", "destination": "session" })]),
            Some(AlwaysAllowed::Edits)
        );
        assert_eq!(
            always(vec![json!({ "type": "addDirectories", "directories": ["/tmp"], "destination": "session" })]),
            Some(AlwaysAllowed::These {
                these: vec!["/tmp".into()],
                session: true
            })
        );
    }

    #[test]
    fn a_call_to_allow_has_all_of_what_it_is_to_do_in_sight() {
        let command = json!({ "command": "npm test", "description": "Run the tests", "timeout": 60000 });
        let mut with_flag = command.clone();
        with_flag.as_object_mut().unwrap().insert("dangerouslyDisableSandbox".into(), json!(true));
        assert_eq!(
            parts_of("Bash", with_flag),
            Some(vec![
                ToolPart::Command {
                    text: "npm test".into(),
                    language: ShellLanguage::Sh,
                    purpose: Some("Run the tests".into()),
                },
                ToolPart::Input {
                    input: fields_of(&json!({ "dangerouslyDisableSandbox": true }))
                },
            ])
        );
        let mut background = command;
        background.as_object_mut().unwrap().insert("run_in_background".into(), json!(false));
        assert_eq!(parts_of("Bash", background).unwrap().len(), 1);
        assert_eq!(
            parts_of("Grep", json!({ "pattern": "key", "path": "/etc" })),
            Some(vec![ToolPart::Input {
                input: fields_of(&json!({ "path": "/etc" }))
            }])
        );
        assert_eq!(parts_of("Read", json!({ "file_path": "/etc/hosts" })), Some(vec![]));
        let edit = json!({ "file_path": "/a.ts", "old_string": "one", "new_string": "two" });
        assert_eq!(parts_of("Edit", edit.clone()).unwrap().len(), 1);
        let mut replace_all = edit;
        replace_all.as_object_mut().unwrap().insert("replace_all".into(), json!(true));
        let parts = parts_of("Edit", replace_all).unwrap();
        assert_eq!(parts.len(), 2);
        assert!(matches!(parts[0], ToolPart::Edit { .. }));
        assert_eq!(
            parts[1],
            ToolPart::Input {
                input: fields_of(&json!({ "replace_all": true }))
            }
        );
        let query = json!({ "sql": "drop table issues", "force": true });
        assert_eq!(
            parts_of("mcp__db__query", query.clone()),
            Some(vec![ToolPart::Input {
                input: fields_of(&query)
            }])
        );
    }

    #[test]
    fn offers_nothing_for_good_that_it_cannot_say_all_of() {
        assert_eq!(always(vec![json!({ "type": "setMode", "mode": "bypassPermissions" })]), None);
        assert_eq!(always(vec![json!({ "type": "addRules", "behavior": "deny", "rules": [] })]), None);
        assert_eq!(always(vec![json!({ "type": "somethingNew" })]), None);
        assert_eq!(
            always(vec![
                json!({ "type": "setMode", "mode": "acceptEdits", "destination": "session" }),
                json!({ "type": "addDirectories", "directories": ["/tmp"], "destination": "session" }),
            ]),
            None
        );
    }

    #[test]
    fn asks_the_questions_of_its_tool_and_to_approve_a_plan() {
        let input = json!({
            "questions": [{
                "question": "Which color?",
                "header": "Color",
                "multiSelect": true,
                "options": [
                    { "label": "Red", "description": "A red one" },
                    { "label": "Blue", "preview": "blue" }
                ]
            }]
        });
        assert_eq!(
            ask("AskUserQuestion", input, vec![]),
            AskCard::Questions {
                questions: vec![AskedQuestion {
                    question: "Which color?".into(),
                    header: "Color".into(),
                    several: true,
                    options: vec![
                        QuestionOption {
                            label: "Red".into(),
                            description: "A red one".into(),
                            preview: None
                        },
                        QuestionOption {
                            label: "Blue".into(),
                            description: String::new(),
                            preview: Some("blue".into())
                        },
                    ],
                    current: None,
                }],
                passes: false,
            }
        );
        assert_eq!(
            ask("ExitPlanMode", json!({ "plan": "# Plan" }), vec![]),
            AskCard::Plan {
                plan: Some("# Plan".into()),
                modes: vec!["auto".into(), "default".into()],
                edited: None,
                edits: false,
                stops: true,
                takes_words: true,
            }
        );
        assert!(matches!(
            ask("ExitPlanMode", json!({}), vec![]),
            AskCard::Approval { .. }
        ));
        assert!(matches!(
            ask("AskUserQuestion", json!({}), vec![]),
            AskCard::Approval { .. }
        ));
    }

    #[test]
    fn a_plan_with_a_known_file_can_be_edited_and_a_skipping_session_offers_its_mode() {
        let input = json!({ "plan": "# Plan", "planFilePath": "/plans/a.md" });
        let card = claude_ask_card(&ChatViewAsk {
            id: 1,
            tool: "ExitPlanMode".into(),
            input: fields_of(&input),
            agent: None,
            suggestions: vec![],
            skips: Some(true),
            edited: Some("# Another".into()),
        });
        match card {
            AskCard::Plan {
                plan,
                modes,
                edited,
                edits,
                ..
            } => {
                assert_eq!(plan.as_deref(), Some("# Plan"));
                assert_eq!(edited.as_deref(), Some("# Another"));
                assert!(edits);
                assert_eq!(modes, vec!["bypassPermissions".to_string(), "default".to_string()]);
            }
            other => panic!("unexpected: {other:?}"),
        }
        assert_eq!(
            claude_plan_file("ExitPlanMode", &fields_of(&input)).as_deref(),
            Some("/plans/a.md")
        );
        assert_eq!(
            claude_plan_file("ExitPlanMode", &fields_of(&json!({ "plan": "# Plan" }))),
            None
        );
        assert_eq!(claude_plan_file("Write", &fields_of(&json!({}))), None);
    }

    fn decision(
        tool: &str,
        input: Value,
        suggestions: Vec<Value>,
        edited: Option<&str>,
        answer: ChatViewAnswer,
    ) -> Value {
        claude_decision(tool, &fields_of(&input), &suggestions, edited, &answer)["hookSpecificOutput"]
            ["decision"]
            .clone()
    }

    fn allow() -> ChatViewAnswer {
        ChatViewAnswer {
            allow: true,
            always: None,
            answers: None,
            mode: None,
        }
    }

    #[test]
    fn decides_allow_once_or_from_now_on_or_stop_the_turn() {
        let suggestions = vec![json!({ "type": "addRules" })];
        assert_eq!(
            decision("Bash", json!({}), suggestions.clone(), None, allow()),
            json!({ "behavior": "allow" })
        );
        assert_eq!(
            decision(
                "Bash",
                json!({}),
                suggestions.clone(),
                None,
                ChatViewAnswer {
                    always: Some(true),
                    ..allow()
                }
            ),
            json!({ "behavior": "allow", "updatedPermissions": suggestions })
        );
        assert_eq!(
            decision(
                "Bash",
                json!({}),
                vec![],
                None,
                ChatViewAnswer {
                    allow: false,
                    always: None,
                    answers: None,
                    mode: None
                }
            ),
            json!({ "behavior": "deny", "interrupt": true })
        );
    }

    #[test]
    fn gives_answers_with_the_questions() {
        let input = json!({ "questions": [{ "question": "Which?" }] });
        let answers = fields_of(&json!({ "Which?": "Blue" }));
        assert_eq!(
            decision(
                "AskUserQuestion",
                input.clone(),
                vec![],
                None,
                ChatViewAnswer {
                    always: None,
                    answers: Some(answers),
                    mode: None,
                    ..allow()
                }
            ),
            json!({
                "behavior": "allow",
                "updatedInput": { "questions": [{ "question": "Which?" }], "answers": { "Which?": "Blue" } }
            })
        );
    }

    #[test]
    fn words_go_on_with_a_plan_without_an_end_to_the_turn() {
        let decision = claude_words("Smaller steps")["hookSpecificOutput"]["decision"].clone();
        assert_eq!(decision["behavior"], json!("deny"));
        assert!(decision["message"]
            .as_str()
            .unwrap()
            .ends_with("the user said:\nSmaller steps"));
    }

    #[test]
    fn approves_a_plan_into_the_mode_the_user_picked() {
        let input = json!({ "plan": "# Plan" });
        assert_eq!(
            decision("ExitPlanMode", input.clone(), vec![], None, allow()),
            json!({ "behavior": "allow", "updatedInput": input })
        );
        assert_eq!(
            decision(
                "ExitPlanMode",
                input.clone(),
                vec![],
                None,
                ChatViewAnswer {
                    mode: Some("acceptEdits".into()),
                    ..allow()
                }
            ),
            json!({
                "behavior": "allow",
                "updatedInput": input,
                "updatedPermissions": [{ "type": "setMode", "mode": "acceptEdits", "destination": "session" }]
            })
        );
        assert_eq!(
            decision("ExitPlanMode", input, vec![], Some("# Another"), allow()),
            json!({ "behavior": "allow", "updatedInput": { "plan": "# Another" } })
        );
    }

    #[test]
    fn a_row_of_the_summary_is_told_from_another() {
        assert!(is_claude_compaction(RowRole::User, SUMMARY_START));
        assert!(!is_claude_compaction(RowRole::Assistant, SUMMARY_START));
    }
}
