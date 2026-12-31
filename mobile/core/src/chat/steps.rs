//! What a tool call does, in words, and how a run of steps reads: ports of
//! `call-words.ts`, `steps.ts` and the mobile app's `time.ts` and summary
//! lines of `steps.tsx`.

use std::collections::HashSet;
use std::sync::OnceLock;

use regex::Regex;
use unicode_segmentation::UnicodeSegmentation;

use crate::chat::plain_markdown::unmarked;
use crate::chat::types::*;
use crate::i18n::catalog;
use crate::i18n::languages::Language;
use crate::readers::parts::{first_line, per_file};

// ---------------------------------------------------------------------------
// call-words.ts
// ---------------------------------------------------------------------------

/// What a call does, by the messages that say so.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Verb {
    Run,
    Agent,
    Read,
    Edit,
    Create,
    Delete,
    Search,
    Fetch,
    Skill,
    Script,
    Todos,
    ReadTodos,
}

impl Verb {
    pub fn as_str(self) -> &'static str {
        match self {
            Verb::Run => "run",
            Verb::Agent => "agent",
            Verb::Read => "read",
            Verb::Edit => "edit",
            Verb::Create => "create",
            Verb::Delete => "delete",
            Verb::Search => "search",
            Verb::Fetch => "fetch",
            Verb::Skill => "skill",
            Verb::Script => "script",
            Verb::Todos => "todos",
            Verb::ReadTodos => "readTodos",
        }
    }
}

/// A tool call in words.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CallWords {
    /// `None` where `what` says it all, as the name of a tool does.
    pub verb: Option<Verb>,
    /// What it does that to, such as a file; empty while the agent has yet to write it.
    pub what: String,
    /// The files it does that to, where it changes several at once, in place of `what`.
    pub files: Option<Vec<String>>,
    /// What else there is to say of it, such as the server of its tool.
    pub more: String,
    pub is_code: bool,
}

/// What the tools do, by the names their calls have.
fn verb_of(name: &str) -> Option<Verb> {
    let verb = match name {
        "Bash" | "PowerShell" | "Shell" => Verb::Run,
        "Agent" | "Task" => Verb::Agent,
        "Read" | "List" | "View image" => Verb::Read,
        "Edit" | "MultiEdit" | "NotebookEdit" | "Write" => Verb::Edit,
        "Delete" => Verb::Delete,
        "Glob" | "Find" | "Grep" | "Search" | "WebSearch" | "Web search" => Verb::Search,
        "WebFetch" => Verb::Fetch,
        "Skill" => Verb::Skill,
        "Script" => Verb::Script,
        "Plan" | "TodoWrite" | "TaskCreate" | "TaskUpdate" => Verb::Todos,
        "TaskGet" | "TaskList" => Verb::ReadTodos,
        _ => return None,
    };
    Some(verb)
}

fn is_word_tool(name: &str) -> bool {
    matches!(name, "WebSearch" | "Web search")
}

fn is_told_tool(name: &str) -> bool {
    matches!(name, "AskUserQuestion" | "ExitPlanMode")
}

/// Whether a tool has another agent do something.
pub fn is_agent_tool(name: &str) -> bool {
    verb_of(name) == Some(Verb::Agent)
}

/// The path of a file, from the session's folder on where it is in it.
pub fn path_in(folder: &str, file: &str) -> String {
    if let Some(rest) = file.strip_prefix(folder) {
        if rest.starts_with('/') || rest.starts_with('\\') {
            return rest[1..].to_string();
        }
    }
    file.to_string()
}

/// What stands between where a file was and where a call moved it.
const MOVED: &str = " → ";

/// What a call is for on one line: what it says, or its file, and where that went.
pub fn call_subject(call: &ToolCall, folder: &str) -> String {
    let Some(file) = &call.file else {
        return call.subject.clone();
    };
    let paths: Vec<&str> = if call.subject == *file {
        vec![file.as_str()]
    } else {
        call.subject.split(MOVED).collect()
    };
    paths
        .into_iter()
        .map(|path| path_in(folder, path))
        .collect::<Vec<_>>()
        .join(MOVED)
}

/// A path as its last name and the folder of that.
pub fn split_path(path: &str) -> (String, String) {
    let end = match path.rfind('/').max(path.rfind('\\')) {
        Some(index) => index,
        None => {
            return (path.to_string(), String::new());
        }
    };
    (path[end + 1..].to_string(), path[..end].to_string())
}

/// The address of a page as it is read; `None` for what is none.
pub fn page_of(address: &str) -> Option<String> {
    if !(address.starts_with("http://") || address.starts_with("https://")) {
        return None;
    }
    let url = url::Url::parse(address).ok()?;
    let host = url.host_str()?;
    let host = if host.contains(':') {
        format!("[{host}]")
    } else {
        host.to_string()
    };
    let host = host.strip_prefix("www.").unwrap_or(&host).to_string();
    let host = match url.port() {
        Some(port) => format!("{host}:{port}"),
        None => host,
    };
    let pathname = url.path();
    let search = match url.query() {
        Some(query) => format!("?{query}"),
        None => String::new(),
    };
    let joined = format!("{host}{pathname}{search}");
    Some(joined.strip_suffix('/').unwrap_or(&joined).to_string())
}

/// The name of a tool as words: `Take screenshot` for `take_screenshot`, `Task stop` for `TaskStop`.
fn tool_words(name: &str) -> String {
    let mut spaced = String::with_capacity(name.len() + 4);
    let mut previous: Option<char> = None;
    for ch in name.chars() {
        if ch.is_ascii_uppercase()
            && previous.is_some_and(|prev| prev.is_ascii_lowercase() || prev.is_ascii_digit())
        {
            spaced.push(' ');
        }
        spaced.push(ch);
        previous = Some(ch);
    }
    let separated = split_regex().replace_all(&spaced, " ");
    let lower = separated.to_lowercase();
    let mut chars = lower.chars();
    match chars.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
        None => String::new(),
    }
}

fn split_regex() -> &'static Regex {
    static SPLIT: OnceLock<Regex> = OnceLock::new();
    SPLIT.get_or_init(|| Regex::new(r"[_-]+").expect("valid regex"))
}

fn whitespace_regex() -> &'static Regex {
    static SPACE: OnceLock<Regex> = OnceLock::new();
    SPACE.get_or_init(|| Regex::new(r"\s+").expect("valid regex"))
}

/// JS `\s` for the characters the terminal titles and commands use.
fn is_space(ch: char) -> bool {
    ch.is_whitespace() || ch == '\u{feff}'
}

fn in_command_word_set(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '_' | '.' | '~' | '/' | '-')
}

fn in_command_tail_set(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '_' | '.' | '-')
}

/// Leaves the session's folder out of a command as `…`, where it is the folder itself.
fn shorten_folder(command: &str, folder: &str) -> String {
    if folder.len() < 2 {
        return command.to_string();
    }
    let mut out = String::with_capacity(command.len());
    let mut last = 0;
    for (at, _) in command.match_indices(folder) {
        if at < last {
            continue;
        }
        out.push_str(&command[last..at]);
        let before = command[..at].chars().next_back();
        let after = command[at + folder.len()..].chars().next();
        let in_other = before.is_some_and(in_command_word_set) || after.is_some_and(in_command_tail_set);
        if in_other {
            out.push_str(folder);
        } else {
            out.push('…');
        }
        last = at + folder.len();
    }
    out.push_str(&command[last..]);
    out
}

/// Removes a leading `cd … && ` from a command, where it first goes to where it runs.
fn strip_cd_prefix(text: &str) -> &str {
    let Some(rest) = text.strip_prefix("cd ") else {
        return text;
    };
    let mut rest = rest;
    let quote = match rest.chars().next() {
        Some(ch @ ('"' | '\'')) => {
            rest = &rest[ch.len_utf8()..];
            Some(ch)
        }
        _ => None,
    };
    let Some(after_ellipsis) = rest.strip_prefix('…') else {
        return text;
    };
    rest = after_ellipsis.strip_prefix('/').unwrap_or(after_ellipsis);
    if let Some(quote) = quote {
        match rest.strip_prefix(quote) {
            Some(stripped) => rest = stripped,
            None => return text,
        }
    }
    let trimmed = rest.trim_start_matches(is_space);
    let after_separator = if let Some(stripped) = trimmed.strip_prefix("&&") {
        stripped
    } else if let Some(stripped) = trimmed.strip_prefix(';') {
        stripped
    } else if rest[..rest.len() - trimmed.len()].contains('\n') {
        // The whitespace it skips may hold the newline that separates the commands.
        trimmed
    } else {
        return text;
    };
    after_separator.trim_start_matches(is_space)
}

/// A command on one line, no more of it than the widest line shows.
fn one_line(command: &str, folder: &str) -> String {
    let start: String = command.trim().chars().take(1_000).collect();
    let short = shorten_folder(&start, folder);
    let stripped = strip_cd_prefix(&short);
    whitespace_regex().replace_all(stripped, " ").into_owned()
}

/// What a call does, in words.
pub fn call_words(call: &ToolCall, folder: &str) -> CallWords {
    let tool = call.name.as_str();
    let said = unmarked(&call.subject);
    let told = CallWords {
        verb: None,
        what: said.clone(),
        files: None,
        more: String::new(),
        is_code: false,
    };
    if let Some(changes) = &call.changes {
        let each: Vec<CallWords> = changes.iter().map(|change| call_words(change, folder)).collect();
        let verb = match each.first() {
            Some(first) if each.iter().all(|one| one.verb == first.verb) => first.verb,
            _ => Some(Verb::Edit),
        };
        let mut files: Vec<String> = Vec::new();
        for one in &each {
            if !files.contains(&one.what) {
                files.push(one.what.clone());
            }
        }
        return CallWords {
            verb,
            what: String::new(),
            files: Some(files),
            more: String::new(),
            is_code: true,
        };
    }
    if is_told_tool(tool) && !call.subject.is_empty() {
        return told;
    }
    let given = call.parts.first();
    let verb = verb_of(tool).or(match given {
        Some(ToolPart::Command { .. }) => Some(Verb::Run),
        _ => None,
    });
    let Some(verb) = verb else {
        return match tool.split_once(": ") {
            None => CallWords {
                what: tool_words(tool),
                more: call_subject(call, folder),
                ..told
            },
            Some((server, of_server)) => CallWords {
                what: tool_words(of_server),
                more: if call.subject.is_empty() {
                    server.to_string()
                } else {
                    call.subject.clone()
                },
                ..told
            },
        };
    };
    let doing = |what: String, does: Verb| -> CallWords {
        if what.is_empty() && !call.writing {
            CallWords {
                what: tool_words(tool),
                ..told.clone()
            }
        } else {
            CallWords {
                verb: Some(does),
                what,
                files: None,
                more: String::new(),
                is_code: !is_word_tool(tool),
            }
        }
    };
    match verb {
        Verb::Agent => CallWords {
            verb: Some(verb),
            ..told
        },
        Verb::Script | Verb::Todos | Verb::ReadTodos => CallWords {
            verb: Some(verb),
            what: String::new(),
            more: said,
            ..told
        },
        Verb::Skill => CallWords {
            is_code: false,
            ..doing(call.subject.clone(), verb)
        },
        Verb::Run => {
            let text = match given {
                Some(ToolPart::Command { text, .. }) => text.clone(),
                _ => call.subject.clone(),
            };
            doing(one_line(&text, folder), verb)
        }
        _ => {
            if let Some(page) = page_of(&call.subject) {
                return doing(page, Verb::Fetch);
            }
            if tool == "List" {
                let listed = if call.subject.is_empty() || call.subject == "." {
                    folder.to_string()
                } else {
                    call.subject.clone()
                };
                let what = if listed == folder {
                    split_path(folder).0
                } else {
                    path_in(folder, &listed)
                };
                return doing(what, verb);
            }
            let Some(file) = &call.file else {
                return doing(call.subject.clone(), verb);
            };
            if call.subject != *file && call.subject.contains(MOVED) {
                return doing(call_subject(call, folder), verb);
            }
            let is_new = tool == "Write"
                && call.lines.is_some()
                && !call.parts.iter().any(|part| matches!(part, ToolPart::Patch { .. }));
            doing(path_in(folder, file), if is_new { Verb::Create } else { verb })
        }
    }
}

// ---------------------------------------------------------------------------
// steps.ts
// ---------------------------------------------------------------------------

/// Something an agent did in a run of steps, as the line of that says it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Deed {
    pub text: String,
    /// How many lines of files it changed.
    pub added: i64,
    pub removed: i64,
}

/// Some of what a line says; `is_code` for code's font, as a command or a file name.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Piece {
    pub text: String,
    pub is_code: bool,
}

/// What an agent is at, which the end of its conversation says.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Doing {
    /// Nothing that shows.
    Working,
    /// A tool of no kind of its own.
    Calling,
    Thinking,
    Writing,
    Searching,
    /// Writing what came before down in short, to go on from.
    Compacting,
    AwaitsApproval,
    AwaitsAnswer,
    AwaitsTasks,
    Counted { is: DoingKind, count: usize },
}

/// How many running calls of a kind are counted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DoingKind {
    Running,
    Reading,
    Editing,
    Fetching,
}

/// What the agent says a step is for, which only a command comes with; empty for nothing.
pub fn purpose_of(step: &Step) -> String {
    match step {
        Step::Thought { .. } => String::new(),
        Step::Call { call } => {
            if call.writing {
                return String::new();
            }
            match call.parts.first() {
                Some(ToolPart::Command { purpose, .. }) => purpose.clone().unwrap_or_default(),
                _ => String::new(),
            }
        }
    }
}

/// What it says `steps` are for, each thing once, in their order.
pub fn purposes_of(steps: &[Step]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for step in steps {
        let purpose = purpose_of(step);
        if !purpose.is_empty() && !out.contains(&purpose) {
            out.push(purpose);
        }
    }
    out
}

/// The tools called in `steps`.
pub fn calls_in(steps: &[Step]) -> Vec<&ToolCall> {
    steps
        .iter()
        .filter_map(|step| match step {
            Step::Call { call } => Some(call),
            Step::Thought { .. } => None,
        })
        .collect()
}

/// How a thought item becomes a step.
fn step_of_item(item: &ChatViewItem) -> Option<(String, Vec<Step>)> {
    match item {
        ChatViewItem::Calls { id, calls } => Some((
            id.clone(),
            calls
                .iter()
                .cloned()
                .map(|call| Step::Call { call })
                .collect(),
        )),
        ChatViewItem::Thought {
            id,
            text,
            status,
            began,
            ended,
        } => Some((
            id.clone(),
            vec![Step::Thought {
                id: id.clone(),
                text: text.clone(),
                status: *status,
                began: *began,
                ended: *ended,
            }],
        )),
        _ => None,
    }
}

/// `items` with the thoughts and calls an agent made one after the other put together.
pub fn with_steps(items: &[ShownItem], more: &[ChatViewItem]) -> Vec<ShownItem> {
    let mut shown: Vec<ShownItem> = items.to_vec();
    for item in more {
        let Some((id, steps)) = step_of_item(item) else {
            shown.push(ShownItem::Item(item.clone()));
            continue;
        };
        match shown.last_mut() {
            Some(ShownItem::Steps(last)) => last.steps.extend(steps),
            _ => shown.push(ShownItem::Steps(StepsItem { id, steps })),
        }
    }
    shown
}

fn bold_regex() -> &'static Regex {
    static BOLD: OnceLock<Regex> = OnceLock::new();
    BOLD.get_or_init(|| Regex::new(r"^\*\*(.+?)\*\*").expect("valid regex"))
}

fn quote_regex() -> &'static Regex {
    static QUOTE: OnceLock<Regex> = OnceLock::new();
    QUOTE.get_or_init(|| Regex::new(r"^(?:[>*-]\s+)+").expect("valid regex"))
}

/// What a thought is about, by its first line: the bold at its start, or else its first sentence.
pub fn thought_title(text: &str) -> String {
    let line = first_line(text);
    let line = quote_regex().replace(&line, "");
    let title = bold_regex()
        .captures(&line)
        .and_then(|captures| captures.get(1))
        .map(|m| m.as_str().to_string());
    let title = match title {
        Some(title) => title,
        None => line
            .unicode_sentences()
            .next()
            .unwrap_or("")
            .to_string(),
    };
    unmarked(&title)
}

/// The last of `calls` by the time they began, or ended, or by their order where that is not known.
fn last_by<'a>(calls: &[&'a ToolCall], time: impl Fn(&ToolCall) -> Option<f64>) -> Option<&'a ToolCall> {
    let mut last: Option<&'a ToolCall> = None;
    for call in calls {
        let before = last.and_then(&time);
        let now = time(call);
        let keep = match (before, now) {
            (Some(before), Some(now)) => now < before,
            _ => false,
        };
        if !keep {
            last = Some(call);
        }
    }
    last
}

/// The call an agent that goes on in these steps is at.
pub fn current_call(steps: &[Step]) -> Option<ToolCall> {
    let calls = calls_in(steps);
    let running: Vec<&ToolCall> = calls
        .iter()
        .copied()
        .filter(|call| call.status == ToolStatus::Running)
        .collect();
    let written: Vec<&ToolCall> = running
        .iter()
        .copied()
        .filter(|call| !call.writing)
        .collect();
    last_by(&written, |call| call.began)
        .or_else(|| last_by(&running, |call| call.began))
        .or_else(|| last_by(&calls, |call| call.ended))
        .cloned()
}

/// What steps have in common that are counted together.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Run,
    Agent,
    Read,
    Edit,
    Create,
    Delete,
    Search,
    Fetch,
    Todos,
    Other,
}

impl Kind {
    fn times_key(self) -> &'static str {
        match self {
            Kind::Run => "run",
            Kind::Agent => "agent",
            Kind::Search => "search",
            Kind::Fetch => "fetch",
            _ => "other",
        }
    }
}

fn kind_of(words: &CallWords) -> Kind {
    match words.verb {
        None | Some(Verb::Skill) => Kind::Other,
        Some(Verb::Script) => Kind::Run,
        Some(Verb::ReadTodos) | Some(Verb::Todos) => Kind::Todos,
        Some(Verb::Run) => Kind::Run,
        Some(Verb::Agent) => Kind::Agent,
        Some(Verb::Read) => Kind::Read,
        Some(Verb::Edit) => Kind::Edit,
        Some(Verb::Create) => Kind::Create,
        Some(Verb::Delete) => Kind::Delete,
        Some(Verb::Search) => Kind::Search,
        Some(Verb::Fetch) => Kind::Fetch,
    }
}

/// Paths by their last names, those that have the same one by their folders too.
fn names_of(paths: &[String]) -> Vec<String> {
    let split: Vec<(String, String)> = paths.iter().map(|path| split_path(path)).collect();
    split
        .iter()
        .enumerate()
        .map(|(index, (name, place))| {
            let is_alone = split
                .iter()
                .enumerate()
                .all(|(at, (other, _))| at == index || other != name);
            let folder = split_path(place).0;
            if is_alone || folder.is_empty() {
                name.clone()
            } else {
                format!("{folder}/{name}")
            }
        })
        .collect()
}

/// How many files a line names, of those that the same was done to.
const NAMED_FILES: usize = 2;

/// Files, by their paths, as a line says them: the first by their names, and how many others.
pub fn named_files(files: &[String], language: Language) -> Vec<Piece> {
    let shown = &files[..files.len().min(NAMED_FILES)];
    let names = names_of(shown);
    let mut pieces: Vec<Piece> = Vec::new();
    for (index, name) in names.into_iter().enumerate() {
        if index > 0 {
            pieces.push(Piece {
                text: catalog::text(language, "chatView.betweenNames"),
                is_code: false,
            });
        }
        pieces.push(Piece {
            text: name,
            is_code: true,
        });
    }
    if files.len() <= NAMED_FILES {
        return pieces;
    }
    let others = (files.len() - NAMED_FILES) as f64;
    let marker = "\u{e100}";
    let full = catalog::count_with(language, "chatView.andMore", marker, others);
    let (before, after) = match full.split_once(marker) {
        Some((before, after)) => (before.to_string(), after.to_string()),
        None => (String::new(), full),
    };
    let mut out: Vec<Piece> = Vec::new();
    if !before.is_empty() {
        out.push(Piece {
            text: before,
            is_code: false,
        });
    }
    out.extend(pieces);
    if !after.is_empty() {
        out.push(Piece {
            text: after,
            is_code: false,
        });
    }
    out
}

fn plain_deed(text: String) -> Deed {
    Deed {
        text,
        added: 0,
        removed: 0,
    }
}

/// What an agent did in a run of steps: each kind of thing once, in the order it began.
pub fn deeds_of(steps: &[Step], folder: &str, language: Language) -> Vec<Deed> {
    let mut kinds: Vec<(Kind, Vec<(ToolCall, CallWords)>)> = Vec::new();
    let mut created: HashSet<String> = HashSet::new();
    for call in calls_in(steps).into_iter().flat_map(per_file) {
        let words = call_words(&call, folder);
        let mut kind = kind_of(&words);
        if kind == Kind::Create {
            created.insert(words.what.clone());
        }
        if kind == Kind::Edit && created.contains(&words.what) {
            kind = Kind::Create;
        }
        match kinds.iter_mut().find(|(known, _)| *known == kind) {
            Some((_, calls)) => calls.push((call, words)),
            None => kinds.push((kind, vec![(call, words)])),
        }
    }
    kinds
        .into_iter()
        .map(|(kind, calls)| match kind {
            Kind::Todos => {
                let updated = calls.iter().any(|(_, words)| words.verb == Some(Verb::Todos));
                plain_deed(catalog::text(
                    language,
                    if updated {
                        "chatView.did.todos"
                    } else {
                        "chatView.did.readTodos"
                    },
                ))
            }
            Kind::Run | Kind::Agent | Kind::Search | Kind::Fetch | Kind::Other => plain_deed(
                catalog::count(
                    language,
                    &format!("chatView.times.{}", kind.times_key()),
                    calls.len() as f64,
                ),
            ),
            Kind::Read | Kind::Edit | Kind::Create | Kind::Delete => {
                let mut files: Vec<String> = Vec::new();
                for (_, words) in &calls {
                    if !files.contains(&words.what) {
                        files.push(words.what.clone());
                    }
                }
                let names: String = named_files(&files, language)
                    .iter()
                    .map(|piece| piece.text.clone())
                    .collect();
                let key = match kind {
                    Kind::Read => "chatView.did.read",
                    Kind::Create => "chatView.did.create",
                    Kind::Delete => "chatView.did.delete",
                    _ => "chatView.did.edit",
                };
                let added = calls
                    .iter()
                    .map(|(call, _)| call.lines.map(|lines| lines.added).unwrap_or(0))
                    .sum();
                let removed = calls
                    .iter()
                    .map(|(call, _)| call.lines.map(|lines| lines.removed).unwrap_or(0))
                    .sum();
                Deed {
                    text: catalog::format(language, key, &[&names]),
                    added,
                    removed,
                }
            }
        })
        .collect()
}

/// What an agent is at that has taken `steps` last.
fn doing_in(steps: &[Step], folder: &str) -> Doing {
    let running: Vec<ToolCall> = calls_in(steps)
        .into_iter()
        .flat_map(per_file)
        .filter(|call| call.status == ToolStatus::Running)
        .collect();
    let kinds: Vec<Kind> = running
        .iter()
        .map(|call| kind_of(&call_words(call, folder)))
        .collect();
    let Some(kind) = kinds.last().copied() else {
        return Doing::Working;
    };
    match kind {
        Kind::Search => Doing::Searching,
        Kind::Agent | Kind::Todos | Kind::Other => Doing::Calling,
        _ => {
            let counted = |kind: Kind| -> Option<DoingKind> {
                match kind {
                    Kind::Run => Some(DoingKind::Running),
                    Kind::Read => Some(DoingKind::Reading),
                    Kind::Edit | Kind::Create | Kind::Delete => Some(DoingKind::Editing),
                    Kind::Fetch => Some(DoingKind::Fetching),
                    _ => None,
                }
            };
            let Some(is) = counted(kind) else {
                return Doing::Working;
            };
            let count = kinds
                .iter()
                .filter(|other| counted(**other) == Some(is))
                .count();
            Doing::Counted { is, count }
        }
    }
}

/// What an agent is at by what is known of it, with `last` at the end of the conversation.
pub fn doing_of(
    content: &ChatViewContent,
    last: Option<&ShownItem>,
    folder: &str,
    is_question: &dyn Fn(&ChatViewAsk) -> bool,
) -> Option<Doing> {
    if content.status == ChatViewStatus::Idle {
        return None;
    }
    if content.status == ChatViewStatus::Waiting {
        let asks_leave = match content.asks.first() {
            None => content.waiting_for.as_deref() == Some("permission prompt"),
            Some(ask) => !is_question(ask),
        };
        return Some(if asks_leave {
            Doing::AwaitsApproval
        } else {
            Doing::AwaitsAnswer
        });
    }
    if content.compacting {
        return Some(Doing::Compacting);
    }
    if content.turn.is_none() {
        return Some(if content.had_turn {
            Doing::AwaitsTasks
        } else {
            Doing::Working
        });
    }
    if content
        .thought
        .as_ref()
        .is_some_and(|thought| thought.ended.is_none())
    {
        return Some(Doing::Thinking);
    }
    if content.answer.is_some() && content.calls.is_empty() {
        return Some(Doing::Writing);
    }
    Some(match last {
        Some(ShownItem::Steps(item)) => doing_in(&item.steps, folder),
        _ => Doing::Working,
    })
}

/// Whether the last that came of an agent is something it wrote, or thought.
pub fn ends_in_words(content: &ChatViewContent, last: Option<&ShownItem>) -> bool {
    if content.answer.is_some() && content.calls.is_empty() {
        return true;
    }
    match last {
        Some(ShownItem::Steps(item)) => item.steps.last().is_some_and(Step::is_thought),
        Some(ShownItem::Item(ChatViewItem::Prose { .. })) => true,
        _ => false,
    }
}

// ---------------------------------------------------------------------------
// Icons (mobile `steps.tsx`)
// ---------------------------------------------------------------------------

/// The icon of a tool, by the names its calls have; the wrench for the others.
fn icon_of_tool(name: &str) -> &'static str {
    match name {
        "Bash" | "PowerShell" | "Shell" | "Script" | "Monitor" => "square-terminal",
        "Read" => "file-text",
        "List" | "External directory" => "folder",
        "Edit" | "MultiEdit" | "Write" | "NotebookEdit" => "edit",
        "Delete" => "trash",
        "Glob" | "Find" | "Grep" | "Search" | "WebSearch" | "Web search" => "search",
        "WebFetch" | "Network" => "globe",
        "View image" | "Generate image" => "image",
        "Wait" => "clock",
        "Plan" | "TodoWrite" | "TaskCreate" | "TaskUpdate" | "TaskGet" | "TaskList"
        | "ExitPlanMode" => "list-todo",
        "Agent" | "Task" => "bot",
        "Skill" => "sparkles",
        "AskUserQuestion" => "question",
        _ => "wrench",
    }
}

/// The icon a step shows with.
pub fn step_icon(step: &Step) -> &'static str {
    match step {
        Step::Thought { .. } => "brain",
        Step::Call { call } => icon_of_tool(&call.name),
    }
}

/// How many icons the line of a run of steps has at most.
const MOST_ICONS: usize = 3;

/// The steps whose icons the line of a run shows: the last few distinct icons, in order.
pub fn icon_steps(steps: &[Step]) -> Vec<&Step> {
    let mut own: Vec<(&'static str, &Step)> = Vec::new();
    for step in steps.iter().rev() {
        let icon = step_icon(step);
        if let Some(entry) = own.iter_mut().find(|(known, _)| *known == icon) {
            entry.1 = step;
        } else if own.len() < MOST_ICONS {
            own.push((icon, step));
        }
    }
    own.into_iter().rev().map(|(_, step)| step).collect()
}

/// The icon names `icon_steps` picks, in order.
pub fn step_icons(steps: &[Step]) -> Vec<&'static str> {
    icon_steps(steps).into_iter().map(step_icon).collect()
}

// ---------------------------------------------------------------------------
// Summary lines (mobile `steps.tsx`)
// ---------------------------------------------------------------------------

fn has_starts(verb: Verb) -> bool {
    matches!(
        verb,
        Verb::Run | Verb::Read | Verb::Edit | Verb::Delete | Verb::Search | Verb::Fetch
    )
}

/// What a step does, or did, on one line.
pub fn step_text(step: &Step, folder: &str, language: Language) -> String {
    match step {
        Step::Thought { status, text, .. } => {
            let label = catalog::text(
                language,
                if *status == ThoughtStatus::Running {
                    "chatView.thinks"
                } else {
                    "chatView.thought"
                },
            );
            format!("{label} {}", thought_title(text))
        }
        Step::Call { call } => {
            let words = call_words(call, folder);
            let besides = if words.more.is_empty() {
                String::new()
            } else {
                format!(" {}", words.more)
            };
            let Some(verb) = words.verb else {
                return format!("{}{besides}", words.what);
            };
            if verb == Verb::Agent {
                return format!(
                    "{} {}{besides}",
                    catalog::text(language, "chatView.subagent"),
                    words.what
                );
            }
            let about = match &words.files {
                None => words.what.clone(),
                Some(files) => named_files(files, language)
                    .iter()
                    .map(|piece| piece.text.clone())
                    .collect(),
            };
            if words.files.is_none() && words.what.is_empty() && has_starts(verb) {
                return catalog::text(language, &format!("chatView.starts.{}", verb.as_str()));
            }
            let say_key = format!(
                "chatView.{}.{}",
                if call.status == ToolStatus::Running {
                    "doing"
                } else {
                    "did"
                },
                verb.as_str()
            );
            let base = match verb {
                Verb::Script | Verb::Todos | Verb::ReadTodos => catalog::text(language, &say_key),
                _ => catalog::format(language, &say_key, &[&about]),
            };
            format!("{base}{besides}")
        }
    }
}

/// What the line of a run says while the agent goes on in it.
pub fn now_text(steps: &[Step], folder: &str, language: Language) -> String {
    let Some(last) = steps.last() else {
        return String::new();
    };
    let Some(call) = current_call(steps) else {
        return step_text(last, folder, language);
    };
    let text = step_text(&Step::Call { call: call.clone() }, folder, language);
    let title = match (call.status, last) {
        (status, Step::Thought { text, .. }) if status != ToolStatus::Running => {
            thought_title(text)
        }
        _ => String::new(),
    };
    if title.is_empty() {
        text
    } else {
        format!("{text} · {title}")
    }
}

// ---------------------------------------------------------------------------
// Time (mobile `time.ts`)
// ---------------------------------------------------------------------------

/// How long something took, or has taken so far.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Elapsed {
    pub ms: f64,
    /// When it started, while it goes on; `None` when it does not.
    pub since: Option<f64>,
}

fn pad2(value: u64) -> String {
    format!("{value:02}")
}

/// How long `ms` milliseconds are, in whole seconds: `4s`, `1m 24s` or `2h 5m`.
pub fn duration_text(ms: f64) -> String {
    let all = (ms / 1_000.0).floor().max(0.0) as u64;
    let hours = all / 3_600;
    let minutes = (all / 60) % 60;
    if hours > 0 {
        return format!("{hours}h {minutes}m");
    }
    if all < 60 {
        return format!("{all}s");
    }
    format!("{}m {}s", all / 60, pad2(all % 60))
}

/// How long a step took, or takes so far where it `goes_on`: `318ms`, `4.2s`, `2m 05s` or `3h 12m`.
pub fn step_time_text(ms: f64, goes_on: bool) -> String {
    if ms < 1_000.0 && !goes_on {
        return format!("{}ms", ms.round() as i64);
    }
    if ms < 60_000.0 {
        let tenths = (ms / 100.0).floor() as i64;
        return format!("{}.{}s", tenths / 10, tenths % 10);
    }
    let seconds = (ms / 1_000.0).floor() as u64;
    let minutes = seconds / 60;
    if minutes < 60 {
        format!("{minutes}m {}s", pad2(seconds % 60))
    } else {
        format!("{}h {}m", minutes / 60, minutes % 60)
    }
}

struct Span {
    from: f64,
    to: Option<f64>,
}

/// Combines the spans of steps into how long they took in all, what several did at once counted once.
fn time_of_spans(spans: Vec<Span>) -> Elapsed {
    let latest = spans
        .iter()
        .map(|span| span.to.unwrap_or(span.from))
        .fold(f64::NEG_INFINITY, f64::max);
    let mut sorted = spans;
    sorted.sort_by(|a, b| a.from.partial_cmp(&b.from).unwrap_or(std::cmp::Ordering::Equal));
    let mut ms = 0.0;
    let mut counted = 0.0_f64;
    let mut ongoing = false;
    for span in &sorted {
        if span.to.is_none() {
            ongoing = true;
        }
        let until = span.to.unwrap_or(latest);
        ms += (until - span.from.max(counted)).max(0.0);
        counted = counted.max(until);
    }
    Elapsed {
        ms,
        since: if ongoing { Some(latest) } else { None },
    }
}

fn call_span(call: &ToolCall, works_since: Option<f64>) -> Option<Span> {
    let began = call.began?;
    if let Some(ended) = call.ended {
        return Some(Span {
            from: began,
            to: Some(ended),
        });
    }
    if call.status == ToolStatus::Running {
        if let Some(works_since) = works_since {
            return Some(Span {
                from: began.max(works_since),
                to: None,
            });
        }
    }
    None
}

fn thought_span(
    status: ThoughtStatus,
    began: Option<f64>,
    ended: Option<f64>,
    works_since: Option<f64>,
) -> Option<Span> {
    let began = began?;
    if let Some(ended) = ended {
        return Some(Span {
            from: began,
            to: Some(ended),
        });
    }
    if status == ThoughtStatus::Running {
        if let Some(works_since) = works_since {
            return Some(Span {
                from: began.max(works_since),
                to: None,
            });
        }
    }
    None
}

/// How long steps took, what several did at once counted once. Running steps go on
/// while the agent works, since `works_since` at the earliest.
pub fn time_of_steps(steps: &[Step], works_since: Option<f64>) -> Elapsed {
    let spans: Vec<Span> = steps
        .iter()
        .filter_map(|step| match step {
            Step::Call { call } => call_span(call, works_since),
            Step::Thought {
                status,
                began,
                ended,
                ..
            } => thought_span(*status, *began, *ended, works_since),
        })
        .collect();
    time_of_spans(spans)
}

/// How long calls took in all, what several did at once counted once.
pub fn time_of_calls(calls: &[&ToolCall], works_since: Option<f64>) -> Elapsed {
    let spans: Vec<Span> = calls
        .iter()
        .filter_map(|call| call_span(call, works_since))
        .collect();
    time_of_spans(spans)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(name: &str, subject: &str, more: ToolCallMore) -> ToolCall {
        ToolCall {
            id: more.id.unwrap_or_else(|| "c1".to_string()),
            name: name.to_string(),
            subject: subject.to_string(),
            file: more.file,
            lines: more.lines,
            status: more.status.unwrap_or(ToolStatus::Done),
            writing: more.writing,
            parts: more.parts,
            changes: more.changes,
            pictures: None,
            began: more.began,
            ended: more.ended,
        }
    }

    #[derive(Default)]
    struct ToolCallMore {
        id: Option<String>,
        file: Option<String>,
        lines: Option<LineCount>,
        status: Option<ToolStatus>,
        writing: bool,
        parts: Vec<ToolPart>,
        changes: Option<Vec<ToolCall>>,
        began: Option<f64>,
        ended: Option<f64>,
    }

    fn simple(name: &str, subject: &str, more: ToolCallMore) -> ToolCall {
        call(
            name,
            subject,
            ToolCallMore {
                status: Some(more.status.unwrap_or(ToolStatus::Done)),
                ..more
            },
        )
    }

    fn of_file(name: &str, path: &str, more: ToolCallMore) -> ToolCall {
        simple(
            name,
            path,
            ToolCallMore {
                file: Some(path.to_string()),
                ..more
            },
        )
    }

    fn command(text: &str, more: ToolCallMore) -> ToolCall {
        let first_line = text.split('\n').next().unwrap_or("");
        simple(
            "Bash",
            first_line,
            ToolCallMore {
                parts: vec![ToolPart::Command {
                    text: text.to_string(),
                    language: ShellLanguage::Sh,
                    purpose: None,
                }],
                ..more
            },
        )
    }

    fn command_for(purpose: &str, more: ToolCallMore) -> ToolCall {
        simple(
            "Bash",
            "npm test",
            ToolCallMore {
                parts: vec![ToolPart::Command {
                    text: "npm test".to_string(),
                    language: ShellLanguage::Sh,
                    purpose: Some(purpose.to_string()),
                }],
                ..more
            },
        )
    }

    fn thought(id: &str, text: &str, more: ToolCallMore) -> Step {
        Step::Thought {
            id: id.to_string(),
            text: text.to_string(),
            status: more.status.map(|s| match s {
                ToolStatus::Running => ThoughtStatus::Running,
                _ => ThoughtStatus::Done,
            }).unwrap_or(ThoughtStatus::Done),
            began: more.began,
            ended: more.ended,
        }
    }

    fn thought_plain(text: &str) -> Step {
        thought("t", text, ToolCallMore::default())
    }

    fn step(call: ToolCall) -> Step {
        Step::Call { call }
    }

    fn running() -> ToolCallMore {
        ToolCallMore {
            status: Some(ToolStatus::Running),
            ..Default::default()
        }
    }

    fn lines(added: i64, removed: i64) -> ToolCallMore {
        ToolCallMore {
            lines: Some(LineCount { added, removed }),
            ..Default::default()
        }
    }

    // ---- call-words.test.ts ----

    fn words(call: &ToolCall, folder: &str) -> Vec<String> {
        let CallWords { verb, what, more, .. } = call_words(call, folder);
        let verb_text = verb.map(|v| v.as_str().to_string()).unwrap_or_else(|| "null".to_string());
        if more.is_empty() {
            vec![verb_text, what]
        } else {
            vec![verb_text, what, more]
        }
    }

    fn line(text: &str, folder: &str) -> String {
        words(&command(text, ToolCallMore::default()), folder)[1].clone()
    }

    fn several(changes: Vec<ToolCall>) -> CallWords {
        call_words(
            &simple(
                "Edit",
                "…",
                ToolCallMore {
                    changes: Some(changes),
                    ..Default::default()
                },
            ),
            "/work",
        )
    }

    #[test]
    fn goes_by_the_path_of_a_file() {
        assert_eq!(words(&of_file("Read", "/work/src/lib/a.ts", ToolCallMore::default()), "/work"), ["read", "src/lib/a.ts"]);
        assert_eq!(words(&of_file("Read", "/etc/hosts", ToolCallMore::default()), "/work"), ["read", "/etc/hosts"]);
        assert_eq!(
            words(&of_file("Edit", "C:\\work\\src\\a.ts", ToolCallMore::default()), "C:\\work"),
            ["edit", "src\\a.ts"]
        );
        let moved = call(
            "Edit",
            "/work/src/a.ts → /work/lib/b.ts",
            ToolCallMore {
                file: Some("/work/lib/b.ts".to_string()),
                ..Default::default()
            },
        );
        assert_eq!(words(&moved, "/work"), ["edit", "src/a.ts → lib/b.ts"]);
        assert_eq!(call_subject(&moved, "/work"), "src/a.ts → lib/b.ts");
    }

    #[test]
    fn goes_by_all_the_files_a_call_changes_at_once() {
        let added = lines(1, 0);
        let made = of_file("Write", "/work/new.ts", added);
        let both = several(vec![
            of_file("Edit", "/work/src/a.ts", ToolCallMore::default()),
            made.clone(),
        ]);
        assert_eq!(both.verb, Some(Verb::Edit));
        assert_eq!(both.files, Some(vec!["src/a.ts".to_string(), "new.ts".to_string()]));
        let created = several(vec![made.clone(), made]);
        assert_eq!(created.verb, Some(Verb::Create));
        assert_eq!(created.files, Some(vec!["new.ts".to_string()]));
        let gone = several(vec![
            of_file("Delete", "/work/a.ts", ToolCallMore::default()),
            of_file("Delete", "/work/b.ts", ToolCallMore::default()),
        ]);
        assert_eq!(gone.verb, Some(Verb::Delete));
    }

    #[test]
    fn tells_a_new_file_from_one_written_over() {
        let code = ToolPart::Code {
            text: "one\ntwo".to_string(),
            name: "a.ts".to_string(),
        };
        let with_code = of_file("Write", "/work/a.ts", ToolCallMore {
            lines: Some(LineCount { added: 2, removed: 0 }),
            parts: vec![code.clone()],
            ..Default::default()
        });
        assert_eq!(words(&with_code, "/work")[0], "create");
        let with_patch = of_file("Write", "/work/a.ts", ToolCallMore {
            lines: Some(LineCount { added: 2, removed: 0 }),
            parts: vec![ToolPart::Patch { patch: String::new() }],
            ..Default::default()
        });
        assert_eq!(words(&with_patch, "/work")[0], "edit");
        let no_lines = of_file("Write", "/work/a.ts", ToolCallMore {
            parts: vec![code],
            ..Default::default()
        });
        assert_eq!(words(&no_lines, "/work")[0], "edit");
    }

    #[test]
    fn goes_by_a_command_on_one_line() {
        let cw = call_words(&command("pnpm test\n  pwd", ToolCallMore::default()), "/work");
        assert_eq!(
            cw,
            CallWords {
                verb: Some(Verb::Run),
                what: "pnpm test pwd".to_string(),
                files: None,
                more: String::new(),
                is_code: true,
            }
        );
        let tail = simple(
            "Monitor",
            "tail -f a.log",
            ToolCallMore {
                parts: vec![ToolPart::Command {
                    text: "tail -f a.log".to_string(),
                    language: ShellLanguage::Sh,
                    purpose: Some("Do something".to_string()),
                }],
                ..Default::default()
            },
        );
        assert_eq!(words(&tail, "/work"), ["run", "tail -f a.log"]);
        assert_eq!(words(&simple("Monitor", "Deploys", ToolCallMore::default()), "/work"), ["null", "Monitor", "Deploys"]);
    }

    #[test]
    fn leaves_the_folder_out_of_a_command() {
        assert_eq!(
            line("cd /home/me/shop/src && cat \"/home/me/shop/src/a.ts\" /home/me/shop", "/home/me/shop"),
            "cd …/src && cat \"…/src/a.ts\" …"
        );
        for other in ["cat /home/me/shop-2/a.ts", "cat /mnt/home/me/shop/a.ts", "ls /home/me"] {
            assert_eq!(line(other, "/home/me/shop"), other);
        }
        assert_eq!(line("cd C:\\shop\\src", "C:\\shop"), "cd …\\src");
        assert_eq!(line("ls /", "/"), "ls /");
    }

    #[test]
    fn leaves_out_the_leading_cd() {
        for goes in ["cd /home/me/shop && ", "cd \"/home/me/shop/\"; ", "cd '/home/me/shop'\n"] {
            assert_eq!(line(&format!("{goes}pnpm test"), "/home/me/shop"), "pnpm test");
        }
        assert_eq!(line("cd /home/me/shop", "/home/me/shop"), "cd …");
    }

    #[test]
    fn goes_by_folder_page_and_search_words() {
        assert_eq!(words(&simple("List", "/work/src/lib", ToolCallMore::default()), "/work"), ["read", "src/lib"]);
        for folder in [".", "", "/work"] {
            assert_eq!(words(&simple("List", folder, ToolCallMore::default()), "/work"), ["read", "work"]);
        }
        let page = "https://www.react.dev/learn/?a=1";
        assert_eq!(words(&simple("WebFetch", page, ToolCallMore::default()), "/work"), ["fetch", "react.dev/learn/?a=1"]);
        assert_eq!(words(&simple("Web search", "https://react.dev/", ToolCallMore::default()), "/work"), ["fetch", "react.dev"]);
        let ws = call_words(&simple("Web search", "owls", ToolCallMore::default()), "/work");
        assert_eq!(ws.verb, Some(Verb::Search));
        assert!(!ws.is_code);
        let grep = call_words(&simple("Grep", "use\\w+", ToolCallMore::default()), "/work");
        assert_eq!(grep.what, "use\\w+");
        assert!(grep.is_code);
    }

    #[test]
    fn goes_by_tool_name_and_told_tools() {
        assert_eq!(words(&simple("chrome-devtools: take_screenshot", "", ToolCallMore::default()), "/work"), ["null", "Take screenshot", "chrome-devtools"]);
        assert_eq!(words(&simple("github: get_issue", "Bug", ToolCallMore::default()), "/work"), ["null", "Get issue", "Bug"]);
        assert_eq!(words(&simple("TaskStop", "", ToolCallMore::default()), "/work"), ["null", "Task stop"]);
        assert_eq!(words(&simple("Skill", "commit", ToolCallMore::default()), "/work"), ["skill", "commit"]);
        assert_eq!(words(&simple("TodoWrite", "Change `a.ts`", ToolCallMore::default()), "/work"), ["todos", "", "Change a.ts"]);
        assert_eq!(words(&simple("TaskList", "", ToolCallMore::default()), "/work"), ["readTodos", ""]);
        assert_eq!(words(&simple("Agent", "Review `the diff`", ToolCallMore::default()), "/work"), ["agent", "Review the diff"]);
        assert_eq!(
            words(&simple("AskUserQuestion", "Change **all** of `a.ts`?", ToolCallMore::default()), "/work"),
            ["null", "Change all of a.ts?"]
        );
    }

    #[test]
    fn has_no_more_of_a_writing_call_than_what_it_does() {
        let writing = ToolCallMore {
            writing: true,
            ..Default::default()
        };
        assert_eq!(words(&simple("Read", "", writing), "/work"), ["read", ""]);
        let writing2 = ToolCallMore {
            writing: true,
            ..Default::default()
        };
        assert_eq!(words(&of_file("Read", "/work/a.ts", writing2), "/work"), ["read", "a.ts"]);
        assert_eq!(words(&simple("Bash", "", ToolCallMore { writing: true, ..Default::default() }), "/work"), ["run", ""]);
        assert_eq!(words(&command("pnpm test", ToolCallMore { writing: true, ..Default::default() }), "/work"), ["run", "pnpm test"]);
        assert_eq!(words(&simple("Agent", "", ToolCallMore { writing: true, ..Default::default() }), "/work"), ["agent", ""]);
        assert_eq!(words(&simple("Bash", "", ToolCallMore::default()), "/work"), ["null", "Bash"]);
    }

    #[test]
    fn path_in_leaves_out_the_folder() {
        assert_eq!(path_in("/work", "/work/src/a.ts"), "src/a.ts");
        assert_eq!(path_in("/work", "/workshop/a.ts"), "/workshop/a.ts");
    }

    // ---- steps.test.ts ----

    fn shape(items: &[ShownItem]) -> Vec<String> {
        items
            .iter()
            .map(|item| match item {
                ShownItem::Steps(steps) => format!(
                    "{}:[{}]",
                    steps.id,
                    steps
                        .steps
                        .iter()
                        .map(|step| match step {
                            Step::Call { call } => call.id.clone(),
                            Step::Thought { id, .. } => id.clone(),
                        })
                        .collect::<Vec<_>>()
                        .join(",")
                ),
                ShownItem::Item(item) => match item {
                    ChatViewItem::Prose { .. } => "prose".to_string(),
                    _ => "item".to_string(),
                },
            })
            .collect()
    }

    fn item_call(call: ToolCall) -> ChatViewItem {
        ChatViewItem::Calls {
            id: call.id.clone(),
            calls: vec![call],
        }
    }

    fn item_calls(calls: Vec<ToolCall>) -> ChatViewItem {
        ChatViewItem::Calls {
            id: calls[0].id.clone(),
            calls,
        }
    }

    fn item_thought(step: &Step) -> ChatViewItem {
        match step {
            Step::Thought { id, text, status, began, ended } => ChatViewItem::Thought {
                id: id.clone(),
                text: text.clone(),
                status: *status,
                began: *began,
                ended: *ended,
            },
            _ => unreachable!(),
        }
    }

    #[test]
    fn with_steps_puts_thoughts_and_calls_together() {
        let a = simple("Read", "", ToolCallMore { id: Some("a".into()), ..Default::default() });
        let b = simple("Read", "", ToolCallMore { id: Some("b".into()), ..Default::default() });
        let c = simple("Read", "", ToolCallMore { id: Some("c".into()), ..Default::default() });
        let t = thought_plain("Hm.");
        let u = thought_plain("So.");
        let items = [
            item_thought(&t),
            item_calls(vec![a, b]),
            item_thought(&u),
            ChatViewItem::Prose { id: "p".into(), text: "So.".into() },
            item_calls(vec![c]),
        ];
        assert_eq!(shape(&with_steps(&[], &items)), ["t:[t,a,b,t]", "prose", "c:[c]"]);
    }

    #[test]
    fn with_steps_goes_on_with_the_last_steps_and_leaves_before() {
        let a = simple("Read", "", ToolCallMore { id: Some("a".into()), ..Default::default() });
        let b = simple("Read", "", ToolCallMore { id: Some("b".into()), ..Default::default() });
        let before = with_steps(
            &[],
            &[ChatViewItem::Prose { id: "p".into(), text: "So.".into() }, item_call(a)],
        );
        assert_eq!(shape(&with_steps(&before, &[item_call(b)])), ["prose", "a:[a,b]"]);
        assert_eq!(shape(&before), ["prose", "a:[a]"]);
        assert_eq!(shape(&with_steps(&before, &[])), shape(&before));
    }

    #[test]
    fn purpose_of_is_what_a_command_is_for_once_written() {
        assert_eq!(purpose_of(&step(command_for("Run the tests", running()))), "Run the tests");
        assert_eq!(
            purpose_of(&step(command_for("Run the tests", ToolCallMore { status: Some(ToolStatus::Running), writing: true, ..Default::default() }))),
            ""
        );
        for s in [
            step(command("ls", ToolCallMore::default())),
            step(simple("Read", "", ToolCallMore::default())),
            thought_plain("Hm."),
        ] {
            assert_eq!(purpose_of(&s), "");
        }
    }

    #[test]
    fn purposes_of_has_each_once_in_order() {
        let steps = [
            thought_plain("Hm."),
            step(command_for("Run the tests", ToolCallMore::default())),
            step(simple("Read", "", ToolCallMore::default())),
            step(command("ls", ToolCallMore::default())),
            step(command_for("List the sources", ToolCallMore::default())),
            step(command_for("Run the tests", ToolCallMore::default())),
        ];
        assert_eq!(purposes_of(&steps), ["Run the tests", "List the sources"]);
        assert!(purposes_of(&[step(simple("Read", "", ToolCallMore::default()))]).is_empty());
    }

    #[test]
    fn thought_title_is_bold_or_first_sentence() {
        assert_eq!(thought_title("**Reading the store**\n\nI need to see it."), "Reading the store");
        assert_eq!(thought_title("\n**Reading `a.ts`** I need to"), "Reading a.ts");
        assert_eq!(
            thought_title("I need to see the store. Then I will edit it."),
            "I need to see the store."
        );
        assert_eq!(thought_title("先看一下库存。再改。"), "先看一下库存。");
        assert_eq!(
            thought_title("- See [the *docs*](https://a.dev) of snake_case"),
            "See the docs of snake_case"
        );
        assert_eq!(thought_title(""), "");
    }

    #[test]
    fn current_call_picks_the_latest_running_or_done() {
        let first = simple("Read", "a", ToolCallMore { status: Some(ToolStatus::Running), began: Some(5.0), ..Default::default() });
        let last = simple("Read", "b", ToolCallMore { status: Some(ToolStatus::Running), began: Some(3.0), ..Default::default() });
        let written = simple("Edit", "", ToolCallMore { status: Some(ToolStatus::Running), began: Some(9.0), writing: true, ..Default::default() });
        assert_eq!(current_call(&[step(first.clone()), step(last.clone()), thought_plain("Hm.")]), Some(first.clone()));
        assert_eq!(current_call(&[step(first.clone()), step(last), step(written.clone())]), Some(first.clone()));
        let done = simple("Read", "c", ToolCallMore { ended: Some(4.0), ..Default::default() });
        assert_eq!(current_call(&[step(done), step(written.clone())]), Some(written));

        let long = simple("Bash", "a", ToolCallMore { ended: Some(9.0), ..Default::default() });
        let short = simple("Bash", "b", ToolCallMore { ended: Some(4.0), ..Default::default() });
        assert_eq!(
            current_call(&[
                step(long.clone()),
                step(short),
                thought("t9", "Hm.", ToolCallMore { status: Some(ToolStatus::Running), ..Default::default() })
            ]),
            Some(long)
        );
        let a = simple("Read", "", ToolCallMore { id: Some("a".into()), ..Default::default() });
        let b = simple("Read", "", ToolCallMore { id: Some("b".into()), ..Default::default() });
        assert_eq!(current_call(&[step(a), step(b.clone())]), Some(b));
        assert_eq!(current_call(&[thought_plain("Hm.")]), None);
    }

    fn said(steps: &[Step]) -> Vec<String> {
        deeds_of(steps, "/work", Language::En).into_iter().map(|deed| deed.text).collect()
    }

    fn reads(paths: &[&str]) -> Vec<String> {
        let steps: Vec<Step> = paths
            .iter()
            .map(|path| step(of_file("Read", path, ToolCallMore::default())))
            .collect();
        said(&steps)
    }

    #[test]
    fn deeds_has_each_kind_once_in_order() {
        let steps = [
            thought_plain("Hm."),
            step(of_file("Read", "/work/src/a.ts", ToolCallMore::default())),
            step(command("pnpm test", ToolCallMore::default())),
            step(of_file("Read", "/work/b.ts", ToolCallMore::default())),
            step(of_file("Read", "/work/src/a.ts", ToolCallMore::default())),
            step(command("pnpm tsc", ToolCallMore::default())),
            step(simple("Grep", "owl", ToolCallMore::default())),
            step(simple("WebSearch", "owls", ToolCallMore::default())),
            step(simple("github: get_issue", "Bug", ToolCallMore::default())),
            step(simple("Skill", "commit", ToolCallMore::default())),
            step(simple("TodoWrite", "", ToolCallMore::default())),
        ];
        assert_eq!(
            said(&steps),
            [
                "Read a.ts, b.ts",
                "Ran 2 commands",
                "Searched 2 times",
                "Used 2 tools",
                "Updated the to-do list"
            ]
        );
    }

    #[test]
    fn deeds_tells_read_todos_from_updated() {
        assert_eq!(
            said(&[
                step(simple("TaskList", "", ToolCallMore::default())),
                step(simple("TaskGet", "", ToolCallMore::default()))
            ]),
            ["Read the to-do list"]
        );
        assert_eq!(
            said(&[
                step(simple("TaskList", "", ToolCallMore::default())),
                step(simple("TaskUpdate", "", ToolCallMore::default()))
            ]),
            ["Updated the to-do list"]
        );
    }

    #[test]
    fn deeds_names_two_files_at_most() {
        assert_eq!(reads(&["/work/a", "/work/b", "/work/c", "/work/d"]), ["Read a, b and 2 more"]);
        assert_eq!(
            reads(&["/work/cart/index.ts", "/work/user/index.ts"]),
            ["Read cart/index.ts, user/index.ts"]
        );
        assert_eq!(
            reads(&["/work/cart/index.ts", "/work/index.ts"]),
            ["Read cart/index.ts, index.ts"]
        );
    }

    #[test]
    fn deeds_counts_commands_subagents_and_tools() {
        let read = step(of_file("Read", "/work/a.ts", ToolCallMore::default()));
        let review = simple("Agent", "Review the diff", ToolCallMore::default());
        assert_eq!(said(&[read.clone(), step(command("pnpm test", ToolCallMore::default()))]), ["Read a.ts", "Ran a command"]);
        assert_eq!(said(&[read.clone(), step(review.clone())]), ["Read a.ts", "Started a subagent"]);
        assert_eq!(
            said(&[
                step(review),
                step(simple("Task", "Try it", ToolCallMore::default())),
                step(command("pnpm test", ToolCallMore::default()))
            ]),
            ["Started 2 subagents", "Ran a command"]
        );
        assert_eq!(
            said(&[read, step(simple("github: get_issue", "Bug", ToolCallMore::default()))]),
            ["Read a.ts", "Used a tool"]
        );
    }

    #[test]
    fn deeds_counts_lines_and_new_files() {
        let steps = [
            step(of_file("Write", "/work/new.ts", lines(9, 0))),
            step(of_file("Edit", "/work/a.ts", lines(3, 1))),
            step(of_file("Edit", "/work/new.ts", lines(2, 2))),
            step(of_file("Edit", "/work/b.ts", ToolCallMore { status: Some(ToolStatus::Failed), ..Default::default() })),
            step(of_file("Edit", "/work/a.ts", lines(1, 4))),
        ];
        assert_eq!(
            deeds_of(&steps, "/work", Language::En),
            [
                Deed { text: "Created new.ts".into(), added: 11, removed: 2 },
                Deed { text: "Edited a.ts, b.ts".into(), added: 4, removed: 5 }
            ]
        );
    }

    #[test]
    fn deeds_has_each_file_of_a_multi_file_call() {
        let changes = vec![
            of_file("Edit", "/work/a.ts", lines(1, 1)),
            of_file("Write", "/work/new.ts", lines(4, 0)),
            of_file("Edit", "/work/b.ts", lines(2, 0)),
        ];
        let steps = [
            step(simple("Edit", "…", ToolCallMore {
                lines: Some(LineCount { added: 7, removed: 1 }),
                changes: Some(changes),
                ..Default::default()
            })),
            step(of_file("Edit", "/work/c.ts", ToolCallMore::default())),
        ];
        assert_eq!(
            deeds_of(&steps, "/work", Language::En),
            [
                Deed { text: "Edited a.ts, b.ts and 1 more".into(), added: 3, removed: 1 },
                Deed { text: "Created new.ts".into(), added: 4, removed: 0 }
            ]
        );
    }

    #[test]
    fn deeds_has_nothing_for_thoughts_alone() {
        assert!(said(&[thought_plain("Hm.")]).is_empty());
    }

    fn ask(tool: &str) -> ChatViewAsk {
        ChatViewAsk {
            id: 1,
            tool: tool.to_string(),
            input: serde_json::Map::new(),
            agent: None,
            suggestions: Vec::new(),
            skips: None,
            edited: None,
        }
    }

    fn doing(
        change: impl FnOnce(&mut ChatViewContent),
        steps: &[Step],
    ) -> Option<Doing> {
        let mut content = ChatViewContent {
            status: ChatViewStatus::Busy,
            turn: Some("t".into()),
            ..Default::default()
        };
        change(&mut content);
        let last = if steps.is_empty() {
            ShownItem::Item(ChatViewItem::Prose { id: "p".into(), text: "So.".into() })
        } else {
            ShownItem::Steps(StepsItem {
                id: match &steps[0] {
                    Step::Call { call } => call.id.clone(),
                    Step::Thought { id, .. } => id.clone(),
                },
                steps: steps.to_vec(),
            })
        };
        doing_of(&content, Some(&last), "/work", &|ask| ask.tool == "AskUserQuestion")
    }

    #[test]
    fn doing_of_thoughts_writes_and_calls() {
        assert_eq!(doing(|c| c.status = ChatViewStatus::Idle, &[]), None);
        assert_eq!(doing(|_| {}, &[]), Some(Doing::Working));
        assert_eq!(
            doing(|c| c.thought = Some(ThoughtState { id: "t".into(), text: String::new(), began: None, ended: None }), &[]),
            Some(Doing::Thinking)
        );
        assert_eq!(
            doing(
                |c| c.thought = Some(ThoughtState { id: "t".into(), text: "Hm.".into(), began: None, ended: None }),
                &[thought_plain("Hm.")]
            ),
            Some(Doing::Thinking)
        );
        assert_eq!(
            doing(
                |c| {
                    c.thought = Some(ThoughtState { id: "t".into(), text: "Hm.".into(), began: None, ended: Some(5.0) });
                    c.answer = Some(AnswerState { id: 1, text: "So".into() });
                },
                &[]
            ),
            Some(Doing::Writing)
        );
        let write = simple("Edit", "", ToolCallMore {
            status: Some(ToolStatus::Running),
            writing: true,
            id: Some("w".into()),
            ..Default::default()
        });
        let uses = vec![ToolUse {
            id: write.id.clone(),
            name: "Edit".into(),
            input: serde_json::Value::Null,
            began: None,
            ended: None,
        }];
        assert_eq!(
            doing(
                |c| {
                    c.answer = Some(AnswerState { id: 1, text: "So".into() });
                    c.calls = uses;
                },
                &[step(write)]
            ),
            Some(Doing::Counted { is: DoingKind::Editing, count: 1 })
        );
    }

    #[test]
    fn doing_of_goes_by_the_last_running_call() {
        let read = of_file("Read", "/work/a.ts", ToolCallMore { status: Some(ToolStatus::Running), ..Default::default() });
        let list = simple("List", ".", running());
        let run = command("pnpm test", running());
        assert_eq!(
            doing(|_| {}, &[step(read.clone()), step(run.clone()), step(list.clone())]),
            Some(Doing::Counted { is: DoingKind::Reading, count: 2 })
        );
        assert_eq!(
            doing(|_| {}, &[step(read.clone()), step(list.clone()), step(run.clone())]),
            Some(Doing::Counted { is: DoingKind::Running, count: 1 })
        );
        let grep = simple("Grep", "owl", running());
        assert_eq!(doing(|_| {}, &[step(run.clone()), step(grep)]), Some(Doing::Searching));
        let other = simple("github: get_issue", "Bug", running());
        assert_eq!(doing(|_| {}, &[step(run.clone()), step(other)]), Some(Doing::Calling));
        assert_eq!(
            doing(|_| {}, &[step(command("pnpm test", ToolCallMore::default()))]),
            Some(Doing::Working)
        );
        let changes = vec![
            of_file("Edit", "/work/a.ts", ToolCallMore { status: Some(ToolStatus::Running), ..Default::default() }),
            of_file("Write", "/work/b.ts", ToolCallMore { status: Some(ToolStatus::Running), ..Default::default() }),
        ];
        assert_eq!(
            doing(|_| {}, &[step(simple("Edit", "…", ToolCallMore { status: Some(ToolStatus::Running), changes: Some(changes), ..Default::default() }))]),
            Some(Doing::Counted { is: DoingKind::Editing, count: 2 })
        );
    }

    #[test]
    fn doing_of_says_what_it_waits_for() {
        let waiting = |c: &mut ChatViewContent| c.status = ChatViewStatus::Waiting;
        assert_eq!(
            doing(|c| { waiting(c); c.asks = vec![ask("AskUserQuestion")]; }, &[]),
            Some(Doing::AwaitsAnswer)
        );
        assert_eq!(
            doing(|c| { waiting(c); c.asks = vec![ask("AskUserQuestion"), ask("Bash")]; }, &[]),
            Some(Doing::AwaitsAnswer)
        );
        assert_eq!(
            doing(|c| { waiting(c); c.asks = vec![ask("Bash"), ask("AskUserQuestion")]; }, &[]),
            Some(Doing::AwaitsApproval)
        );
        assert_eq!(
            doing(|c| { waiting(c); c.waiting_for = Some("permission prompt".into()); }, &[]),
            Some(Doing::AwaitsApproval)
        );
        assert_eq!(
            doing(|c| { waiting(c); c.waiting_for = Some("input needed".into()); }, &[]),
            Some(Doing::AwaitsAnswer)
        );
        assert_eq!(doing(waiting, &[]), Some(Doing::AwaitsAnswer));
        assert_eq!(
            doing(
                |c| { c.turn = None; c.had_turn = true; },
                &[step(command("pnpm dev", running()))]
            ),
            Some(Doing::AwaitsTasks)
        );
        assert_eq!(doing(|c| c.turn = None, &[]), Some(Doing::Working));
    }

    #[test]
    fn doing_of_compacting() {
        let compacting = |c: &mut ChatViewContent| c.compacting = true;
        assert_eq!(doing(compacting, &[step(command("pnpm test", ToolCallMore::default()))]), Some(Doing::Compacting));
        assert_eq!(
            doing(|c| { c.compacting = true; c.turn = None; }, &[]),
            Some(Doing::Compacting)
        );
        assert_eq!(
            doing(|c| { c.compacting = true; c.status = ChatViewStatus::Idle; }, &[]),
            None
        );
        assert_eq!(
            doing(|c| { c.compacting = true; c.status = ChatViewStatus::Waiting; c.asks = vec![ask("Bash")]; }, &[]),
            Some(Doing::AwaitsApproval)
        );
    }

    fn ends(change: impl FnOnce(&mut ChatViewContent), last: Option<&ShownItem>) -> bool {
        let mut content = ChatViewContent::default();
        change(&mut content);
        ends_in_words(&content, last)
    }

    #[test]
    fn ends_in_words_goes_by_prose_or_thought() {
        let prose = ShownItem::Item(ChatViewItem::Prose { id: "p".into(), text: "So.".into() });
        assert!(ends(|_| {}, Some(&prose)));
        let read = step(simple("Read", "", ToolCallMore::default()));
        let th = thought_plain("Hm.");
        let steps_thought_last = ShownItem::Steps(StepsItem { id: "a".into(), steps: vec![read.clone(), th.clone()] });
        assert!(ends(|_| {}, Some(&steps_thought_last)));
        let steps_call_last = ShownItem::Steps(StepsItem { id: "t".into(), steps: vec![th.clone(), read.clone()] });
        assert!(!ends(|_| {}, Some(&steps_call_last)));
        let message = ShownItem::Item(ChatViewItem::Message { id: "m".into(), text: "Go on".into(), at: None, rewinds: None });
        assert!(!ends(|_| {}, Some(&message)));
        assert!(!ends(|_| {}, None));

        let single = ShownItem::Steps(StepsItem { id: "a".into(), steps: vec![read.clone()] });
        assert!(ends(|c| c.answer = Some(AnswerState { id: 1, text: "So".into() }), Some(&single)));
        let write = simple("Edit", "", ToolCallMore { status: Some(ToolStatus::Running), writing: true, id: Some("w".into()), ..Default::default() });
        let uses = vec![ToolUse {
            id: write.id.clone(),
            name: "Edit".into(),
            input: serde_json::Value::Null,
            began: None,
            ended: None,
        }];
        let written = ShownItem::Steps(StepsItem { id: "w".into(), steps: vec![step(write)] });
        assert!(!ends(
            |c| {
                c.answer = Some(AnswerState { id: 1, text: "So".into() });
                c.calls = uses;
            },
            Some(&written)
        ));
    }

    // ---- time.ts ----

    const SECOND_MS: f64 = 1_000.0;
    const MINUTE_MS: f64 = 60.0 * SECOND_MS;

    #[test]
    fn duration_text_formats_seconds_minutes_hours() {
        assert_eq!(duration_text(0.0), "0s");
        assert_eq!(duration_text(499.0), "0s");
        assert_eq!(duration_text(4_000.0), "4s");
        assert_eq!(duration_text(84_000.0), "1m 24s");
        assert_eq!(duration_text(5_000.0), "5s");
        assert_eq!(duration_text(125_000.0), "2m 05s");
        assert_eq!(duration_text(3_600_000.0), "1h 0m");
        assert_eq!(duration_text(7_500_000.0), "2h 5m");
        assert_eq!(duration_text(-5.0), "0s");
    }

    #[test]
    fn step_time_text_formats() {
        assert_eq!(step_time_text(318.0, false), "318ms");
        assert_eq!(step_time_text(318.4, false), "318ms");
        assert_eq!(step_time_text(318.0, true), "0.3s");
        assert_eq!(step_time_text(4_200.0, true), "4.2s");
        assert_eq!(step_time_text(60_000.0, true), "1m 00s");
        assert_eq!(step_time_text(125_000.0, false), "2m 05s");
        assert_eq!(step_time_text(3.0 * 3_600_000.0 + 12.0 * MINUTE_MS, false), "3h 12m");
    }

    #[test]
    fn time_of_counts_each_part_once() {
        let empty: Vec<Step> = Vec::new();
        assert_eq!(time_of_steps(&empty, None), Elapsed { ms: 0.0, since: None });

        let done = step(simple("Read", "", ToolCallMore { began: Some(1_000.0), ended: Some(3_000.0), ..Default::default() }));
        let done2 = step(simple("Read", "", ToolCallMore { began: Some(2_000.0), ended: Some(5_000.0), ..Default::default() }));
        assert_eq!(time_of_steps(&[done, done2], None), Elapsed { ms: 4_000.0, since: None });

        let running = step(simple("Read", "", ToolCallMore { status: Some(ToolStatus::Running), began: Some(1_000.0), ..Default::default() }));
        assert_eq!(time_of_steps(std::slice::from_ref(&running), Some(4_000.0)), Elapsed { ms: 0.0, since: Some(4_000.0) });
        assert_eq!(time_of_steps(&[running], None), Elapsed { ms: 0.0, since: None });
    }

    #[test]
    fn time_of_overlaps() {
        let a = step(simple("Read", "", ToolCallMore { status: Some(ToolStatus::Running), began: Some(0.0), ..Default::default() }));
        let b = step(simple("Read", "", ToolCallMore { began: Some(100_000.0), ended: Some(101_000.0), ..Default::default() }));
        assert_eq!(time_of_steps(&[a, b], Some(50_000.0)), Elapsed { ms: 51_000.0, since: Some(101_000.0) });
    }

    #[test]
    fn icons_pick_the_last_three_distinct_in_order() {
        let a = step(simple("Read", "", ToolCallMore { id: Some("a".into()), ..Default::default() }));
        let b = step(simple("Edit", "", ToolCallMore { id: Some("b".into()), ..Default::default() }));
        let c = step(command("ls", ToolCallMore { id: Some("c".into()), ..Default::default() }));
        let d = thought_plain("Hm.");
        let e = step(simple("Grep", "owl", ToolCallMore { id: Some("e".into()), ..Default::default() }));
        let icons = step_icons(&[a, b, c, d.clone(), e]);
        assert_eq!(icons, ["square-terminal", "brain", "search"]);
        assert_eq!(step_icon(&d), "brain");
    }

    #[test]
    fn step_text_and_now_text() {
        let read = step(of_file("Read", "/work/a.ts", ToolCallMore { status: Some(ToolStatus::Running), ..Default::default() }));
        assert_eq!(step_text(&read, "/work", Language::En), "Read a.ts");
        let run = step(command("pnpm test", running()));
        let th = thought("t", "Hm.", ToolCallMore::default());
        assert_eq!(now_text(&[run, th], "/work", Language::En), "Run pnpm test");
        let done = step(of_file("Read", "/work/a.ts", ToolCallMore::default()));
        assert_eq!(step_text(&done, "/work", Language::En), "Read a.ts");
        assert_eq!(
            now_text(&[done.clone(), thought("t", "Hm.", ToolCallMore::default())], "/work", Language::En),
            "Read a.ts · Hm."
        );
    }
}
