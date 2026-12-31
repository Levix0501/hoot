//! Project places, worktree naming and other selectors of the phone's home.

use hoot_mobile_core::chat::types::*;
use hoot_mobile_core::host::schemas::RemoteProject;
use hoot_mobile_core::state::selectors::{
    closed_sessions_in, most_pressing, name_of, needing_you, open_sessions_in, place_of,
    project_places, sessions_summary, where_of, worktree_title,
};
use hoot_mobile_core::state::view::{
    ComputerView, LinkState, SessionState, SessionView,
};
use hoot_mobile_core::i18n::languages::Language;

fn project() -> RemoteProject {
    RemoteProject {
        id: 3.0,
        root: "/work/storefront".into(),
        name: "storefront".into(),
    }
}

fn worktree(folder: &str, name: Option<&str>, created_at: f64) -> Worktree {
    Worktree {
        path: format!("/home/.hoot/worktrees/storefront/{folder}"),
        branch: Some(folder.to_string()),
        display_name: folder.to_string(),
        name: name.map(str::to_string),
        issue_id: None,
        created_at,
        missing: false,
    }
}

fn view() -> ComputerView {
    let mut view = ComputerView::empty("Mac");
    view.link = LinkState::Connected;
    view.projects = Some(vec![project()]);
    let issue = Worktree {
        branch: Some("fix/payment".into()),
        display_name: "fix/payment".into(),
        issue_id: Some(12),
        created_at: 4.0,
        ..worktree("fix-payment", None, 0.0)
    };
    view.worktrees.insert(
        "/work/storefront".into(),
        vec![
            issue,
            worktree("feature-x", Some("Feature X"), 3.0),
            worktree("hotfix", None, 2.0),
        ],
    );
    view
}

fn session(id: &str, path: Option<&str>, created_at: f64) -> SessionView {
    SessionView {
        info: HostSession {
            id: id.into(),
            project_root: "/work/storefront".into(),
            worktree_path: path.map(str::to_string),
            saved_session_id: None,
            tool_id: ToolId::Claude,
            provider_id: None,
            issue_id: None,
            status: SessionStatus::Running,
            exit: None,
            program: None,
            sent_first_message: None,
            chat_view: None,
        },
        custom_name: None,
        created_at,
        unread: false,
        has_error: false,
    }
}

#[test]
fn names_a_worktree_by_its_name_or_else_its_branch() {
    let view = view();
    let places = project_places(&view);
    assert_eq!(places.len(), 1);
    let mapped: Vec<(String, String)> = places[0]
        .places
        .iter()
        .map(|place| (place.name.clone(), place.branch.clone()))
        .collect();
    assert_eq!(
        mapped,
        vec![
            ("storefront".to_string(), String::new()),
            ("fix/payment".to_string(), "fix/payment".to_string()),
            ("Feature X".to_string(), "feature-x".to_string()),
            ("hotfix".to_string(), "hotfix".to_string()),
        ]
    );
    let in_issue = session("s1", Some("/home/.hoot/worktrees/storefront/fix-payment"), 1.0);
    let in_named = session("s2", Some("/home/.hoot/worktrees/storefront/feature-x"), 2.0);
    assert_eq!(where_of(&view, &in_issue), "storefront › fix/payment");
    assert_eq!(where_of(&view, &in_named), "storefront › Feature X");
    let place = place_of(&view, &in_named).unwrap();
    assert_eq!(place.name, "Feature X");
    assert_eq!(place.path.as_deref(), Some("/home/.hoot/worktrees/storefront/feature-x"));
}

#[test]
fn lists_worktrees_newest_first_and_gone_ones_from_sessions() {
    let mut view = view();
    view.sessions.insert(
        "gone".into(),
        session("gone", Some("/home/.hoot/worktrees/storefront/vanished"), 1.0),
    );
    let places = project_places(&view);
    let worktrees: Vec<&str> = places[0].places[1..]
        .iter()
        .map(|place| place.name.as_str())
        .collect();
    assert_eq!(
        worktrees,
        vec!["fix/payment", "Feature X", "hotfix", "vanished"]
    );
    let missing = places[0].places.iter().find(|place| place.name == "vanished").unwrap();
    assert!(missing.missing);
    assert!(worktree_title(&worktree("x", None, 0.0)) == "x");
}

#[test]
fn orders_open_and_closed_sessions_of_a_place() {
    let mut view = view();
    let place = project_places(&view)[0].places[0].clone();
    view.sessions.insert("a".into(), session("a", None, 2.0));
    view.sessions.insert("b".into(), session("b", None, 1.0));
    view.sessions.insert(
        "elsewhere".into(),
        session("elsewhere", Some("/work/other"), 0.5),
    );
    let open = open_sessions_in(&view, &place);
    assert_eq!(
        open.iter().map(|s| s.info.id.as_str()).collect::<Vec<_>>(),
        vec!["b", "a"]
    );
    view.saved_sessions.push(SavedSession {
        id: "saved1".into(),
        tool_id: ToolId::Claude,
        folder: "/work/storefront".into(),
        conversation_id: None,
        title: "Old one".into(),
        custom_name: Some("Old one".into()),
        has_messages: true,
        created_at: 1.0,
        last_opened_at: 5.0,
        provider_id: None,
        model: None,
        effort: None,
        agent_id: None,
        project_root: "/work/storefront".into(),
        worktree_path: None,
    });
    let closed = closed_sessions_in(&view, &place);
    assert_eq!(closed.len(), 1);
    assert_eq!(closed[0].id, "saved1");
}

#[test]
fn ranks_states_for_pressing_taps_and_needs_you() {
    let mut view = view();
    view.sessions.insert(
        "waiting".into(),
        {
            let mut view_s = session("waiting", None, 1.0);
            view_s.info.status = SessionStatus::Running;
            view_s.has_error = false;
            view_s
        },
    );
    view.sessions.insert(
        "error".into(),
        {
            let mut s = session("error", None, 5.0);
            s.has_error = true;
            s
        },
    );
    let mut waiting_chat = hoot_mobile_core::state::view::MobileChatView {
        tool: Some(ToolId::Claude),
        ..Default::default()
    };
    waiting_chat.content.status = ChatViewStatus::Waiting;
    view.chat_views.insert("waiting".into(), waiting_chat);
    let sessions: Vec<SessionView> = view.sessions.values().cloned().collect();
    assert_eq!(
        most_pressing(&view, &sessions).unwrap().info.id,
        "waiting"
    );
    let needing = needing_you(&view);
    assert_eq!(
        needing.iter().map(|s| s.info.id.as_str()).collect::<Vec<_>>(),
        vec!["waiting", "error"]
    );
    let summary = sessions_summary(
        &[SessionState::Done, SessionState::Waiting, SessionState::Waiting],
        Language::En,
    )
    .unwrap();
    assert_eq!(summary.0, SessionState::Waiting);
    assert!(summary.1.starts_with("2 sessions waiting for you"));
    assert_eq!(name_of(&view, &session("x", None, 1.0), Language::En), "Claude Code");
}

#[test]
fn names_sessions_by_their_tools_title_rules() {
    use hoot_mobile_core::state::selectors::{default_session_name, session_name};
    assert_eq!(
        default_session_name(ToolId::Claude, "✳ Fix the build", None, Language::En),
        "Fix the build"
    );
    assert_eq!(
        default_session_name(ToolId::Pi, "π - My task - hoot", None, Language::En),
        "My task"
    );
    assert_eq!(
        default_session_name(ToolId::Pi, "π - hoot", None, Language::En),
        "Pi"
    );
    assert_eq!(
        session_name(ToolId::Codex, "title", None, Some("Custom"), Language::En),
        "Custom"
    );
    assert_eq!(
        default_session_name(ToolId::Codex, "Fix things", None, Language::En),
        "Fix things"
    );
    assert_eq!(
        hoot_mobile_core::state::selectors::describe_exit(
            &SessionExit {
                code: Some(0),
                signal: None,
                abnormal: false
            },
            Language::En
        ),
        "Process exited with code 0."
    );
}
