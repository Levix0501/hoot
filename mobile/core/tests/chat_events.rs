//! Chat event engine and session selectors, ported from the phone's vitest suite.

use std::collections::HashMap;

use hoot_mobile_core::chat::types::*;
use hoot_mobile_core::host::schemas::RemoteProject;
use hoot_mobile_core::state::chat_events::{
    apply_chat_events, events_from_chat_state, has_earlier, in_order, plan_draft_key,
    waiting_messages,
};
use hoot_mobile_core::state::view::{
    Answered, ComputerView, LinkState, MobileChatView, SendingMessage, SessionState, SessionView,
};
use hoot_mobile_core::state::selectors::{coding_sessions, state_of};

fn row(id: &str, role: RowRole, text: &str) -> ChatViewRow {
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

fn available_claude() -> ChatViewEvent {
    ChatViewEvent::Available {
        tool: Some(ToolId::Claude),
    }
}

fn state(status: ChatViewStatus, since: Option<f64>, turn: Option<&str>) -> ChatViewEvent {
    ChatViewEvent::State {
        status,
        since,
        waiting_for: None,
        turn: turn.map(str::to_string),
        compacting: None,
    }
}

fn rows(rows: Vec<ChatViewRow>, reset: bool, earlier: bool) -> ChatViewEvent {
    ChatViewEvent::Rows {
        rows,
        reset,
        earlier,
    }
}

#[test]
fn takes_availability_state_rows_and_streaming_parts_in_order() {
    let mut view = apply_chat_events(
        None,
        &[
            available_claude(),
            state(ChatViewStatus::Busy, Some(1_000.0), Some("t1")),
        ],
    );
    assert_eq!(view.tool, Some(ToolId::Claude));
    assert_eq!(view.content.status, ChatViewStatus::Busy);
    assert_eq!(view.rows, 400);
    view = apply_chat_events(
        Some(&view),
        &[
            rows(vec![row("u1", RowRole::User, "Hi")], true, false),
            ChatViewEvent::Thought {
                id: Some("th".into()),
                from: 0,
                text: "Think".into(),
                began: None,
                ended: None,
                before: None,
            },
        ],
    );
    assert_eq!(view.content.rows.as_ref().unwrap()[0].id, "u1");
    assert_eq!(view.content.thought.as_ref().unwrap().text, "Think");
    view = apply_chat_events(
        Some(&view),
        &[ChatViewEvent::Thought {
            id: Some("th".into()),
            from: 5,
            text: "ing".into(),
            began: None,
            ended: None,
            before: None,
        }],
    );
    assert_eq!(view.content.thought.as_ref().unwrap().text, "Thinking");
    view = apply_chat_events(
        Some(&view),
        &[
            ChatViewEvent::Answer {
                id: Some(1),
                from: 0,
                text: "Hel".into(),
            },
            ChatViewEvent::Answer {
                id: Some(1),
                from: 3,
                text: "lo".into(),
            },
        ],
    );
    assert_eq!(view.content.answer.as_ref().unwrap().text, "Hello");
}

#[test]
fn adds_an_ended_row_when_a_long_enough_turn_goes_idle() {
    let mut view = apply_chat_events(
        None,
        &[
            available_claude(),
            state(ChatViewStatus::Busy, Some(1_000.0), Some("t1")),
            rows(vec![row("u1", RowRole::User, "Hi")], true, false),
        ],
    );
    view = apply_chat_events(
        Some(&view),
        &[state(ChatViewStatus::Idle, Some(6_000.0), None)],
    );
    let ended = view.content.rows.as_ref().unwrap().last().unwrap();
    assert_eq!(ended.id, "ended:6000");
    assert_eq!(ended.role, RowRole::Ended);
    assert_eq!(ended.text, "");
    assert_eq!(ended.took, Some(5_000.0));
}

#[test]
fn places_late_rows_before_the_ended_row() {
    let view = apply_chat_events(
        None,
        &[
            available_claude(),
            state(ChatViewStatus::Busy, Some(1_000.0), Some("t1")),
            rows(vec![row("u1", RowRole::User, "Hi")], true, false),
            state(ChatViewStatus::Idle, Some(6_000.0), None),
        ],
    );
    assert_eq!(
        view.content.rows.as_ref().unwrap().last().unwrap().role,
        RowRole::Ended
    );
    let view = apply_chat_events(
        Some(&view),
        &[rows(vec![row("a1", RowRole::Assistant, "Done")], false, false)],
    );
    let ids: Vec<&str> = view
        .content
        .rows
        .as_ref()
        .unwrap()
        .iter()
        .map(|row| row.id.as_str())
        .collect();
    assert_eq!(ids, vec!["u1", "a1", "ended:6000"]);
}

#[test]
fn reorders_a_turn_end_state_that_came_before_trailing_rows() {
    let busy = apply_chat_events(
        None,
        &[
            available_claude(),
            state(ChatViewStatus::Busy, Some(1_000.0), Some("t1")),
        ],
    );
    let done = state(ChatViewStatus::Idle, Some(2_000.0), None);
    let more = rows(
        vec![
            row("a1", RowRole::Assistant, "Answer"),
            row("u2", RowRole::User, "Queued"),
        ],
        false,
        false,
    );
    let ordered = in_order(&busy, &[done, more]);
    let kinds: Vec<&str> = ordered
        .iter()
        .map(|event| match event {
            ChatViewEvent::Rows { .. } => "rows",
            ChatViewEvent::State { .. } => "state",
            _ => "other",
        })
        .collect();
    assert_eq!(kinds, vec!["rows", "state", "rows", "state"]);
    match &ordered[0] {
        ChatViewEvent::Rows { rows, .. } => assert_eq!(rows.len(), 1),
        _ => panic!("expected rows"),
    }
    match &ordered[1] {
        ChatViewEvent::State { status, .. } => assert_eq!(*status, ChatViewStatus::Idle),
        _ => panic!("expected state"),
    }
    match &ordered[2] {
        ChatViewEvent::Rows { rows, .. } => assert_eq!(rows[0].id, "u2"),
        _ => panic!("expected rows"),
    }
}

#[test]
fn clears_optimistic_messages_once_echoed() {
    let base = apply_chat_events(None, &[available_claude()]);
    let sending = MobileChatView {
        sending: vec![
            SendingMessage {
                id: 1,
                text: "Hello".into(),
                waits: false,
            },
            SendingMessage {
                id: 2,
                text: "Queued".into(),
                waits: true,
            },
        ],
        ..base
    };
    let next = apply_chat_events(
        Some(&sending),
        &[rows(vec![row("u1", RowRole::User, "Hello")], true, false)],
    );
    let texts: Vec<&str> = next.sending.iter().map(|m| m.text.as_str()).collect();
    assert_eq!(texts, vec!["Queued"]);
}

#[test]
fn lists_waiting_messages_and_hides_retracted_ones() {
    let base = apply_chat_events(None, &[available_claude()]);
    let mut content = base.content.clone();
    content.queued = vec!["one".into(), "two".into(), "three".into()];
    content.retractable = 2;
    let view = MobileChatView {
        content,
        retracted: vec!["three".into()],
        sending: vec![
            SendingMessage {
                id: 1,
                text: "on the way".into(),
                waits: true,
            },
            SendingMessage {
                id: 2,
                text: "sent".into(),
                waits: false,
            },
        ],
        ..base
    };
    let waiting: Vec<(String, bool)> = waiting_messages(&view)
        .into_iter()
        .map(|message| (message.text, message.can_go))
        .collect();
    assert_eq!(
        waiting,
        vec![
            ("one".to_string(), false),
            ("two".to_string(), true),
            ("on the way".to_string(), false),
        ]
    );
}

#[test]
fn keeps_questions_the_user_just_answered_as_a_row() {
    let ask = ChatViewEvent::Asks {
        asks: vec![ChatViewAsk {
            id: 3,
            tool: "AskUserQuestion".into(),
            input: serde_json::json!({
                "questions": [
                    {
                        "question": "Which one?",
                        "header": "Pick",
                        "multiSelect": false,
                        "options": [
                            { "label": "A", "description": "" },
                            { "label": "B", "description": "" }
                        ]
                    }
                ]
            })
            .as_object()
            .unwrap()
            .clone(),
            agent: None,
            suggestions: vec![],
            skips: None,
            edited: None,
        }],
    };
    let mut view = apply_chat_events(
        None,
        &[
            available_claude(),
            state(ChatViewStatus::Waiting, Some(1.0), Some("t1")),
            ask,
        ],
    );
    let mut answers = HashMap::new();
    answers.insert("Which one?".to_string(), "A".to_string());
    view.answered = Some(Answered { ask: 3, answers });
    view = apply_chat_events(Some(&view), &[ChatViewEvent::Asks { asks: vec![] }]);
    let answered = view.content.rows.as_ref().unwrap().last().unwrap();
    assert_eq!(answered.id, "asked:3");
    assert_eq!(answered.role, RowRole::Assistant);
    assert_eq!(
        answered.asked.as_ref().unwrap().answers,
        Some(vec!["A".to_string()])
    );
}

#[test]
fn builds_initial_events_of_a_chat_state() {
    let settings = ChatViewSettings {
        model: None,
        effort: None,
        mode: Some("default".into()),
        modes: vec!["default".into(), "acceptEdits".into()],
    };
    let context = Some(ContextFill {
        percent: 10.0,
        tokens: 100.0,
        window: Some(1_000.0),
    });
    let events = events_from_chat_state(&ChatViewState {
        tool: ToolId::Claude,
        status: ChatViewStatus::Busy,
        since: Some(5.0),
        waiting_for: None,
        turn: Some("t".into()),
        compacting: None,
        asks: vec![],
        settings: Some(settings),
        context: Some(context),
    });
    let kinds: Vec<&str> = events
        .iter()
        .map(|event| match event {
            ChatViewEvent::Available { .. } => "available",
            ChatViewEvent::State { .. } => "state",
            ChatViewEvent::Asks { .. } => "asks",
            ChatViewEvent::Settings { .. } => "settings",
            ChatViewEvent::Context { .. } => "context",
            _ => "other",
        })
        .collect();
    assert_eq!(kinds, vec!["available", "state", "asks", "settings", "context"]);
    let events = events_from_chat_state(&ChatViewState {
        tool: ToolId::Claude,
        status: ChatViewStatus::Idle,
        since: None,
        waiting_for: None,
        turn: None,
        compacting: None,
        asks: vec![],
        settings: None,
        context: None,
    });
    assert_eq!(events.len(), 3);
}

#[test]
fn says_whether_earlier_rows_can_be_loaded_and_where_the_plan_draft_is() {
    let base = apply_chat_events(None, &[available_claude()]);
    assert!(!has_earlier(&base));
    let more = MobileChatView {
        rows: 400,
        content: ChatViewContent {
            earlier: true,
            ..base.content.clone()
        },
        ..base.clone()
    };
    assert!(has_earlier(&more));
    let max = MobileChatView {
        rows: 4_000,
        ..more
    };
    assert!(!has_earlier(&max));
    assert_eq!(plan_draft_key("s1"), "s1/plan");
}

// -- session states ---------------------------------------------------------

fn info(changes: impl FnOnce(&mut HostSession)) -> HostSession {
    let mut session = HostSession {
        id: "s1".into(),
        project_root: "/work/project".into(),
        worktree_path: None,
        saved_session_id: None,
        tool_id: ToolId::Claude,
        provider_id: None,
        issue_id: None,
        status: SessionStatus::Running,
        exit: None,
        program: None,
        sent_first_message: None,
        chat_view: None,
    };
    changes(&mut session);
    session
}

fn session(changes: impl FnOnce(&mut SessionView)) -> SessionView {
    let mut view = SessionView {
        info: info(|_| {}),
        custom_name: None,
        created_at: 1.0,
        unread: false,
        has_error: false,
    };
    changes(&mut view);
    view
}

fn view(changes: impl FnOnce(&mut ComputerView)) -> ComputerView {
    let mut view = ComputerView::empty("Mac");
    view.link = LinkState::Connected;
    view.chat_supported = Some(true);
    view.projects = Some(Vec::<RemoteProject>::new());
    view.listed = true;
    view.agents = Some(vec![]);
    changes(&mut view);
    view
}

fn chat_state(status: ChatViewStatus, asks: usize) -> MobileChatView {
    let mut base = apply_chat_events(
        None,
        &[
            available_claude(),
            state(status, Some(1.0), None),
        ],
    );
    base.content.asks = (0..asks)
        .map(|index| ChatViewAsk {
            id: index as i64 + 1,
            tool: "AskUserQuestion".into(),
            input: serde_json::Map::new(),
            agent: None,
            suggestions: vec![],
            skips: None,
            edited: None,
        })
        .collect();
    base
}

#[test]
fn reads_the_state_from_what_the_agent_does() {
    let s = |view: ComputerView, session: SessionView| state_of(&view, &session).as_str();
    assert_eq!(
        s(
            view(|_| {}),
            session(|session| {
                session.info.status = SessionStatus::Exited;
                session.info.exit = Some(SessionExit {
                    code: Some(1),
                    signal: None,
                    abnormal: true
                });
            })
        ),
        "ended-unexpectedly"
    );
    assert_eq!(
        s(
            view(|_| {}),
            session(|session| {
                session.info.status = SessionStatus::Exited;
                session.info.exit = Some(SessionExit {
                    code: Some(0),
                    signal: None,
                    abnormal: false
                });
            })
        ),
        "ended"
    );
    assert_eq!(
        s(
            view(|view| view.link = LinkState::Offline),
            session(|_| {})
        ),
        "offline"
    );
    assert_eq!(
        s(
            view(|view| {
                view.chat_views
                    .insert("s1".into(), chat_state(ChatViewStatus::Waiting, 0));
            }),
            session(|_| {})
        ),
        "waiting"
    );
    assert_eq!(
        s(
            view(|view| {
                view.chat_views
                    .insert("s1".into(), chat_state(ChatViewStatus::Idle, 1));
            }),
            session(|_| {})
        ),
        "waiting"
    );
    assert_eq!(
        s(
            view(|view| {
                view.chat_views
                    .insert("s1".into(), chat_state(ChatViewStatus::Busy, 0));
            }),
            session(|_| {})
        ),
        "working"
    );
    assert_eq!(
        s(
            view(|view| {
                view.chat_views
                    .insert("s1".into(), chat_state(ChatViewStatus::Idle, 0));
            }),
            session(|session| session.has_error = true)
        ),
        "error"
    );
    assert_eq!(
        s(
            view(|view| {
                view.chat_views
                    .insert("s1".into(), chat_state(ChatViewStatus::Idle, 0));
            }),
            session(|session| session.unread = true)
        ),
        "done"
    );
    assert_eq!(
        s(
            view(|view| {
                view.chat_views
                    .insert("s1".into(), chat_state(ChatViewStatus::Idle, 0));
            }),
            session(|_| {})
        ),
        "idle"
    );
}

#[test]
fn falls_back_to_the_process_while_there_is_no_chat_view_yet() {
    assert_eq!(
        state_of(&view(|_| {}), &session(|session| session.has_error = true)),
        SessionState::Error
    );
    assert_eq!(
        state_of(
            &view(|_| {}),
            &session(|session| session.info.sent_first_message = Some(true))
        ),
        SessionState::Starting
    );
    assert_eq!(
        state_of(&view(|_| {}), &session(|_| {})),
        SessionState::Running
    );
}

#[test]
fn never_shows_terminal_sessions() {
    let sessions = vec![
        info(|session| {
            session.id = "a".into();
            session.tool_id = ToolId::Shell;
        }),
        info(|session| session.id = "b".into()),
        info(|session| {
            session.id = "c".into();
            session.tool_id = ToolId::Codex;
        }),
    ];
    let ids: Vec<String> = coding_sessions(sessions)
        .into_iter()
        .map(|session| session.id)
        .collect();
    assert_eq!(ids, vec!["b".to_string(), "c".to_string()]);
}
