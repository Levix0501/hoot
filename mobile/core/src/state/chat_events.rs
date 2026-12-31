//! What the phone has of a session's chat view once its events are told.
//! Port of `mobile/src/state/chat-events.ts`.

use std::collections::HashSet;

use super::view::{AddedRow, MobileChatView, SendingMessage};
use crate::chat::events::with_chat_view_event;
use crate::chat::types::*;
use crate::protocol::constants::{MAX_CHAT_VIEW_ROWS, SHORT_TURN_MS};
use crate::readers::{ask_card_of, asked_id, items_of_tool, kept_questions};

/// A message that waits for the agent of a chat to read it, as it shows.
#[derive(Clone, Debug, PartialEq)]
pub struct WaitingMessage {
    pub text: String,
    /// Whether it can be taken back.
    pub can_go: bool,
}

/// The draft key of what the user writes under the plan a session's agent asks about.
pub fn plan_draft_key(session_id: &str) -> String {
    format!("{session_id}/plan")
}

/// The rows of the calls that `rows` tell the outcome of, where they came before.
fn call_rows(content: &ChatViewContent, rows: &[ChatViewRow]) -> Vec<ChatViewRow> {
    let mut ids: HashSet<&str> = HashSet::new();
    for row in rows {
        for result in row.results.iter().flatten() {
            ids.insert(result.id.as_str());
        }
    }
    if ids.is_empty() {
        return Vec::new();
    }
    content
        .rows
        .clone()
        .unwrap_or_default()
        .into_iter()
        .filter(|row| {
            row.uses
                .iter()
                .flatten()
                .any(|use_| ids.contains(use_.id.as_str()))
        })
        .collect()
}

/// The messages of the user's that `event` is the first to tell of.
fn messages_told(view: &MobileChatView, event: &ChatViewEvent) -> Vec<String> {
    let mut texts: Vec<String> = Vec::new();
    if let ChatViewEvent::Queued { texts: queued, .. } = event {
        texts.extend(queued.iter().cloned());
    }
    if let ChatViewEvent::Rows { rows, .. } = event {
        if let Some(tool) = view.tool {
            let told: HashSet<&str> = view
                .content
                .rows
                .iter()
                .flatten()
                .map(|row| row.id.as_str())
                .collect();
            let fresh: Vec<ChatViewRow> = rows
                .iter()
                .filter(|row| !told.contains(row.id.as_str()))
                .cloned()
                .collect();
            let mut combined = call_rows(&view.content, &fresh);
            combined.extend(fresh);
            let items = items_of_tool(tool, &combined, false);
            for item in items {
                if let ChatViewItem::Message { text, .. } = item {
                    texts.push(text);
                }
            }
        }
    }
    for text in &view.content.queued {
        if let Some(at) = texts.iter().position(|candidate| candidate == text) {
            texts.remove(at);
        }
    }
    texts
}

/// Those of `sending` that are still on their way once a message of `text` came.
fn still_sending(sending: &[SendingMessage], text: &str) -> Vec<SendingMessage> {
    let same = sending
        .iter()
        .position(|message| message.text == text)
        .unwrap_or(0);
    let mut out = sending.to_vec();
    if same < out.len() {
        out.remove(same);
    }
    out
}

/// Whether a message is the command that has the agent write what came before down in short.
fn compacts(message: &SendingMessage) -> bool {
    let rest = match message.text.strip_prefix("/compact") {
        Some(rest) => rest,
        None => return false,
    };
    rest.is_empty() || rest.chars().next().is_some_and(|ch| ch.is_whitespace())
}

/// Those of a chat's messages that are still on their way once `event` is told.
fn sending_after(view: &MobileChatView, event: &ChatViewEvent) -> Vec<SendingMessage> {
    if let ChatViewEvent::State {
        compacting: Some(true),
        ..
    } = event
    {
        if !view.content.compacting {
            return view
                .sending
                .iter()
                .filter(|message| !compacts(message))
                .cloned()
                .collect();
        }
    }
    let told = messages_told(view, event);
    let is_first = matches!(event, ChatViewEvent::Rows { .. }) && view.content.rows.is_none();
    let news: Vec<String> = if is_first {
        told.into_iter()
            .filter(|text| view.sending.iter().any(|message| &message.text == text))
            .collect()
    } else {
        told
    };
    let mut sending = view.sending.clone();
    for text in &news {
        sending = still_sending(&sending, text);
    }
    sending
}

/// A chat whose conversation was told anew, with what was added to it where it came.
fn with_added(view: &MobileChatView, before: &MobileChatView) -> MobileChatView {
    let mut rows = view.content.rows.clone().unwrap_or_default();
    let has = |rows: &[ChatViewRow], id: &str| rows.iter().any(|row| row.id == id);
    let is_same = !view.content.earlier
        && before
            .content
            .rows
            .iter()
            .flatten()
            .any(|row| has(&rows, &row.id));
    for AddedRow { row, after } in &view.added {
        let at: isize = match after {
            Some(after) => rows
                .iter()
                .position(|candidate| &candidate.id == after)
                .map(|index| index as isize)
                .unwrap_or(-1),
            None => -1,
        };
        let next_after = if at + 1 >= 0 {
            rows.get((at + 1) as usize)
        } else {
            None
        };
        if has(&rows, &row.id)
            || (row.role == RowRole::Ended && next_after.is_some_and(|next| next.role == RowRole::Ended))
        {
            continue;
        }
        if at != -1 || (after.is_none() && is_same) {
            let index = (at + 1) as usize;
            rows.insert(index, row.clone());
        }
    }
    let mut next = view.clone();
    next.content.rows = Some(rows);
    next
}

fn number_id(since: Option<f64>) -> String {
    match since {
        Some(value) if value.fract() == 0.0 => format!("{}", value as i64),
        Some(value) => format!("{value}"),
        None => "null".to_string(),
    }
}

/// The row that says how long an agent worked that is done `now`, but was not `before`.
fn end_row(before: &ChatViewContent, now: &ChatViewContent) -> Option<ChatViewRow> {
    if now.status != ChatViewStatus::Idle || before.status == ChatViewStatus::Idle {
        return None;
    }
    let worked = now.worked?;
    if worked < SHORT_TURN_MS {
        return None;
    }
    let last = now.rows.as_ref()?.last()?;
    if last.role == RowRole::Ended {
        return None;
    }
    Some(ChatViewRow {
        id: format!("ended:{}", number_id(now.since)),
        role: RowRole::Ended,
        text: String::new(),
        at: None,
        rewinds: None,
        began: None,
        ended: None,
        level: None,
        detail: None,
        took: Some(worked),
        asked: None,
        uses: None,
        results: None,
    })
}

/// Whether an agent that works, as it did before, was done in between.
fn was_done(
    content: &ChatViewContent,
    status: ChatViewStatus,
    since: Option<f64>,
    turn: Option<&str>,
) -> bool {
    if content.status == ChatViewStatus::Idle || status != ChatViewStatus::Busy {
        return false;
    }
    if content.since.is_none() || since == content.since {
        return false;
    }
    turn != content.turn.as_deref()
        || (content.turn.is_none() && content.status == ChatViewStatus::Busy)
}

/// Whether a row tells of what an agent did, rather than of what it was told.
fn is_own(row: &ChatViewRow) -> bool {
    matches!(
        row.role,
        RowRole::Assistant | RowRole::Thought | RowRole::Stopped | RowRole::Compacted
    ) || row.level.is_some()
}

/// How many of `rows` are of the turn that is over.
fn rows_over(rows: &[ChatViewRow]) -> usize {
    rows.iter()
        .rposition(is_own)
        .map(|index| index + 1)
        .unwrap_or(0)
}

/// The row with the questions the user has just answered in the chat, or not.
fn answered_row(view: &MobileChatView, asks: &[ChatViewAsk]) -> Option<ChatViewRow> {
    let answered = view.answered.as_ref()?;
    let ask = view.content.asks.iter().find(|ask| ask.id == answered.ask)?;
    if asks.iter().any(|candidate| candidate.id == ask.id) {
        return None;
    }
    let tool = view.tool?;
    let card = ask_card_of(tool, ask)?;
    let (questions, passes) = match card {
        AskCard::Questions { questions, passes } => (questions, passes),
        _ => return None,
    };
    if passes {
        return None;
    }
    let items = items_of_tool(tool, view.content.rows.as_deref().unwrap_or(&[]), true);
    if kept_questions(&items, &questions).is_some() {
        return None;
    }
    let answers = questions
        .iter()
        .map(|question| answered.answers.get(&question.question).cloned().unwrap_or_default())
        .collect();
    Some(ChatViewRow {
        id: asked_id(ask),
        role: RowRole::Assistant,
        text: String::new(),
        at: None,
        rewinds: None,
        began: None,
        ended: None,
        level: None,
        detail: None,
        took: None,
        asked: Some(AnsweredQuestions {
            questions,
            answers: Some(answers),
        }),
        uses: None,
        results: None,
    })
}

fn rows_event(rows: Vec<ChatViewRow>) -> ChatViewEvent {
    ChatViewEvent::Rows {
        rows,
        reset: false,
        earlier: false,
    }
}

/// A chat told `event`, whose last row says its agent was done, with the late rows before it.
fn with_late(view: &MobileChatView, event: &ChatViewEvent) -> Option<MobileChatView> {
    let content = &view.content;
    if content.status != ChatViewStatus::Idle {
        return None;
    }
    let end = content.rows.as_ref()?.last()?.clone();
    if end.role != RowRole::Ended {
        return None;
    }
    let mut rows = content.rows.clone().unwrap_or_default();
    rows.pop();
    let mut before = view.clone();
    before.content.rows = Some(rows);
    before.added.retain(|entry| entry.row != end);
    let ended = ChatViewEvent::Warned { row: end };
    if matches!(event, ChatViewEvent::Warned { .. }) {
        return Some(
            [event.clone(), ended]
                .iter()
                .fold(before, |view, event| with_chat_event(&view, event)),
        );
    }
    let ChatViewEvent::Rows { rows, reset, .. } = event else {
        return None;
    };
    if *reset {
        return None;
    }
    let over = rows_over(rows);
    if over == 0 {
        return None;
    }
    let late = rows[..over].to_vec();
    let next = rows[over..].to_vec();
    Some(
        [rows_event(late), ended, rows_event(next)]
            .iter()
            .fold(before, |view, event| with_chat_event(&view, event)),
    )
}

/// What the phone has of a chat once `event` is told.
pub fn with_chat_event(view: &MobileChatView, event: &ChatViewEvent) -> MobileChatView {
    if let ChatViewEvent::Available { tool } = event {
        return MobileChatView {
            tool: *tool,
            rows: view.rows,
            ..MobileChatView::default()
        };
    }
    if let ChatViewEvent::State {
        status,
        since,
        turn,
        ..
    } = event
    {
        if was_done(&view.content, *status, *since, turn.as_deref()) {
            let done = ChatViewEvent::State {
                status: ChatViewStatus::Idle,
                since: *since,
                waiting_for: match event {
                    ChatViewEvent::State { waiting_for, .. } => waiting_for.clone(),
                    _ => None,
                },
                turn: None,
                compacting: match event {
                    ChatViewEvent::State { compacting, .. } => *compacting,
                    _ => None,
                },
            };
            return [done, event.clone()]
                .iter()
                .fold(view.clone(), |view, event| with_chat_event(&view, event));
        }
    }
    if let Some(late) = with_late(view, event) {
        return late;
    }
    let content = with_chat_view_event(&view.content, event);
    let mut next = MobileChatView {
        content,
        sending: sending_after(view, event),
        ..view.clone()
    };
    if let ChatViewEvent::Warned { row } = event {
        let after = view
            .content
            .rows
            .as_ref()
            .and_then(|rows| rows.last())
            .map(|last| last.id.clone());
        next.added.push(AddedRow {
            row: row.clone(),
            after,
        });
        return next;
    }
    let row = match event {
        ChatViewEvent::Asks { asks } => answered_row(view, asks),
        _ => end_row(&view.content, &next.content),
    };
    if let Some(row) = row {
        return with_chat_event(&next, &ChatViewEvent::Warned { row });
    }
    if matches!(event, ChatViewEvent::Rows { reset: true, .. }) {
        with_added(&next, view)
    } else {
        next
    }
}

/// The messages that wait for the agent of a chat to read them, the next one first.
pub fn waiting_messages(view: &MobileChatView) -> Vec<WaitingMessage> {
    let (content, sending, retracted) = (&view.content, &view.sending, &view.retracted);
    let mut waiting: Vec<WaitingMessage> = content
        .queued
        .iter()
        .enumerate()
        .map(|(index, text)| WaitingMessage {
            text: text.clone(),
            can_go: index as i64 >= content.queued.len() as i64 - content.retractable as i64,
        })
        .collect();
    for text in retracted {
        if let Some(at) = waiting
            .iter()
            .rposition(|message| message.can_go && &message.text == text)
        {
            waiting.remove(at);
        }
    }
    for message in sending.iter().filter(|message| message.waits) {
        waiting.push(WaitingMessage {
            text: message.text.clone(),
            can_go: false,
        });
    }
    waiting
}

/// The events in the order they are to be told: what was done before rows that waited for it.
pub fn in_order(view: &MobileChatView, events: &[ChatViewEvent]) -> Vec<ChatViewEvent> {
    let content = &view.content;
    let state = events
        .iter()
        .find(|event| matches!(event, ChatViewEvent::State { .. }));
    let told: Vec<&ChatViewEvent> = events
        .iter()
        .filter(|event| matches!(event, ChatViewEvent::Rows { .. }))
        .collect();
    let Some(state) = state else {
        return events.to_vec();
    };
    if told
        .iter()
        .any(|event| matches!(event, ChatViewEvent::Rows { reset: true, .. }))
    {
        return events.to_vec();
    }
    let (state_status, state_since, state_turn) = match state {
        ChatViewEvent::State {
            status,
            since,
            turn,
            ..
        } => (*status, *since, turn.as_deref()),
        _ => unreachable!(),
    };
    let is_done = content.status != ChatViewStatus::Idle && state_status == ChatViewStatus::Idle;
    if !is_done && !was_done(content, state_status, state_since, state_turn) {
        return events.to_vec();
    }
    let rows: Vec<ChatViewRow> = told
        .iter()
        .flat_map(|event| match event {
            ChatViewEvent::Rows { rows, .. } => rows.clone(),
            _ => Vec::new(),
        })
        .collect();
    let over = rows_over(&rows);
    if over == rows.len() {
        return events.to_vec();
    }
    let done = match state {
        ChatViewEvent::State {
            waiting_for,
            compacting,
            ..
        } => ChatViewEvent::State {
            status: ChatViewStatus::Idle,
            since: state_since,
            waiting_for: waiting_for.clone(),
            turn: None,
            compacting: *compacting,
        },
        _ => unreachable!(),
    };
    let others: Vec<ChatViewEvent> = events
        .iter()
        .filter(|event| !matches!(event, ChatViewEvent::Rows { .. }))
        .cloned()
        .collect();
    let mut out = vec![
        rows_event(rows[..over].to_vec()),
        done,
        rows_event(rows[over..].to_vec()),
    ];
    out.extend(others);
    out
}

/// What the phone has of a chat once its events are told.
pub fn apply_chat_events(view: Option<&MobileChatView>, events: &[ChatViewEvent]) -> MobileChatView {
    let before = view.cloned().unwrap_or_default();
    in_order(&before, events)
        .iter()
        .fold(before, |view, event| with_chat_event(&view, event))
}

/// The events of a session's chat state, as `listChatViews` told it.
pub fn events_from_chat_state(state: &ChatViewState) -> Vec<ChatViewEvent> {
    let mut events = vec![
        ChatViewEvent::Available {
            tool: Some(state.tool),
        },
        ChatViewEvent::State {
            status: state.status,
            since: state.since,
            waiting_for: state.waiting_for.clone(),
            turn: state.turn.clone(),
            compacting: state.compacting,
        },
        ChatViewEvent::Asks {
            asks: state.asks.clone(),
        },
    ];
    if let Some(settings) = &state.settings {
        events.push(ChatViewEvent::Settings {
            settings: settings.clone(),
        });
    }
    if let Some(context) = state.context {
        events.push(ChatViewEvent::Context { context });
    }
    events
}

/// Whether earlier rows of a conversation can be shown than those it has.
pub fn has_earlier(view: &MobileChatView) -> bool {
    view.content.earlier && view.rows < MAX_CHAT_VIEW_ROWS
}
