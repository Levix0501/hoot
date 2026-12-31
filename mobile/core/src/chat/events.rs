//! What a chat view knows once it is told an event. Port of
//! `withChatViewEvent`, `unsaidNotices` and `matchingCommands` in
//! `hoot/src/shared/chat-view.ts`.

use std::sync::OnceLock;

use regex::Regex;

use super::types::*;

fn worked_by(content: &ChatViewContent, next_status: ChatViewStatus, next_since: Option<f64>) -> Option<f64> {
    if content.status == ChatViewStatus::Idle {
        return Some(0.0);
    }
    if content.status == ChatViewStatus::Waiting || content.worked.is_none() {
        return content.worked;
    }
    if content.since.is_none() && next_status == ChatViewStatus::Busy {
        return content.worked;
    }
    match (content.since, next_since) {
        (Some(since), Some(next)) => Some(content.worked.unwrap_or(0.0) + next - since),
        _ => None,
    }
}

/// JavaScript's `String.prototype.slice(0, end)` on UTF-16 code units, as far
/// as a valid Rust string can hold.
fn utf16_prefix(text: &str, end: usize) -> String {
    let mut units = 0usize;
    let mut out = String::new();
    for ch in text.chars() {
        let len = ch.len_utf16();
        if units + len > end {
            break;
        }
        units += len;
        out.push(ch);
    }
    out
}

/// The fields a chat view keeps of what is still being written.
fn rows_alone(content: &mut ChatViewContent) {
    content.thought = None;
    content.answer = None;
    content.calls = Vec::new();
    content.queued = Vec::new();
    content.retractable = 0;
}

/// What a chat view knows once it is told `event`.
pub fn with_chat_view_event(content: &ChatViewContent, event: &ChatViewEvent) -> ChatViewContent {
    let mut next = content.clone();
    match event {
        ChatViewEvent::Available { .. } => return ChatViewContent::default(),
        ChatViewEvent::State {
            status,
            since,
            waiting_for,
            turn,
            compacting,
        } => {
            let worked = worked_by(content, *status, *since);
            let turn_changed = *turn != content.turn;
            let had_turn = *status != ChatViewStatus::Idle
                && (turn.is_some() || content.had_turn);
            next.status = *status;
            next.since = *since;
            next.worked = worked;
            next.waiting_for = waiting_for.clone();
            next.turn = turn.clone();
            next.had_turn = had_turn;
            next.compacting = compacting.unwrap_or(false);
            if turn_changed {
                next.written = 0.0;
                next.before_thought = None;
            }
        }
        ChatViewEvent::Rows {
            rows,
            reset,
            earlier,
        } => {
            if *reset {
                rows_alone(&mut next);
                next.rows = Some(rows.clone());
                next.earlier = *earlier;
            } else {
                let mut all = content.rows.clone().unwrap_or_default();
                all.extend(rows.iter().cloned());
                next.rows = Some(all);
            }
        }
        ChatViewEvent::Thought {
            id,
            from,
            text,
            began,
            ended,
            before,
        } => match id {
            None => {
                next.thought = None;
            }
            Some(id) => {
                let told = match &content.thought {
                    Some(thought) if &thought.id == id => thought.text.clone(),
                    _ => String::new(),
                };
                let merged = format!("{}{}", utf16_prefix(&told, *from), text);
                next.thought = Some(ThoughtState {
                    id: id.clone(),
                    text: merged,
                    began: *began,
                    ended: *ended,
                });
                next.before_thought = match &content.before_thought {
                    Some(before_thought) if &before_thought.id == id => {
                        Some(before_thought.clone())
                    }
                    _ => Some(BeforeThought {
                        id: id.clone(),
                        written: before.unwrap_or(content.written),
                    }),
                };
            }
        },
        ChatViewEvent::Answer { id, from, text } => match id {
            None => {
                next.answer = None;
            }
            Some(id) => {
                let before = match &content.answer {
                    Some(answer) if answer.id == *id => answer.text.clone(),
                    _ => String::new(),
                };
                next.answer = Some(AnswerState {
                    id: *id,
                    text: format!("{}{}", utf16_prefix(&before, *from), text),
                });
            }
        },
        ChatViewEvent::Calls { uses } => {
            next.calls = uses.clone();
        }
        ChatViewEvent::Queued { texts, retractable } => {
            next.queued = texts.clone();
            next.retractable = retractable.unwrap_or(0);
        }
        ChatViewEvent::Asks { asks } => {
            next.asks = asks.clone();
        }
        ChatViewEvent::Notices { began, now } => {
            next.began = began.clone();
            next.now = now.clone();
        }
        ChatViewEvent::Offered { modes } => {
            next.offered = modes.clone();
        }
        ChatViewEvent::Warned { row } => {
            let mut rows = content.rows.clone().unwrap_or_default();
            rows.push(row.clone());
            next.rows = Some(rows);
        }
        ChatViewEvent::Written { tokens } => {
            next.written = *tokens;
        }
        ChatViewEvent::Settings { settings } => {
            next.settings = Some(settings.clone());
        }
        ChatViewEvent::Context { context } => {
            next.context = *context;
        }
    }
    next
}

fn words_of(text: &str) -> String {
    static SPACE: OnceLock<Regex> = OnceLock::new();
    let pattern = SPACE.get_or_init(|| Regex::new(r"\s+").expect("valid regex"));
    pattern.replace_all(text, "").into_owned()
}

/// Those of `notices` that `rows` does not say already.
pub fn unsaid_notices(notices: &[Notice], rows: &[ChatViewRow]) -> Vec<Notice> {
    if notices.is_empty() {
        return Vec::new();
    }
    let said: Vec<(RowRole, String)> = rows
        .iter()
        .map(|row| {
            let detail = row.detail.as_deref().unwrap_or("");
            (row.role, words_of(&format!("{}{detail}", row.text)))
        })
        .collect();
    notices
        .iter()
        .filter(|notice| {
            let all = words_of(&format!("{}{}", notice.text, notice.detail));
            let why_only = words_of(&notice.detail);
            let why = if why_only.is_empty() { all.clone() } else { why_only };
            !said.iter().any(|(role, words)| {
                let needle = if *role == RowRole::Notice { &why } else { &all };
                words.contains(needle.as_str())
            })
        })
        .cloned()
        .collect()
}

/// The commands a name begun with `typed` can become, in the order they are listed.
pub fn matching_commands(
    commands: &[ChatViewCommand],
    typed: &str,
    anywhere: bool,
) -> Vec<ChatViewCommand> {
    let wanted = typed.to_lowercase();
    let names: Vec<(&ChatViewCommand, String)> = commands
        .iter()
        .map(|command| (command, command.name.to_lowercase()))
        .collect();
    let mut out: Vec<ChatViewCommand> = Vec::new();
    for (command, name) in &names {
        if *name == wanted {
            out.push((*command).clone());
        }
    }
    for (command, name) in &names {
        if *name != wanted && name.starts_with(&wanted) {
            out.push((*command).clone());
        }
    }
    if anywhere {
        for (command, name) in &names {
            if !name.starts_with(&wanted) && name.contains(&wanted) {
                out.push((*command).clone());
            }
        }
    }
    out
}
