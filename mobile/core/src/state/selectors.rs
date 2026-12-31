//! What the phone's screens show of a computer, worked out from what it listed.
//! Port of `mobile/src/state/selectors.ts` and the shared session naming.

use std::collections::HashSet;
use std::sync::OnceLock;

use regex::Regex;

use super::view::{ComputerView, LinkState, SessionState, SessionView};
use crate::chat::types::*;
use crate::host::schemas::RemoteProject;
use crate::i18n::catalog;
use crate::i18n::languages::Language;

/// The state of a session's light; offline while its computer is not connected.
pub fn state_of(view: &ComputerView, session: &SessionView) -> SessionState {
    let info = &session.info;
    if info.status == SessionStatus::Exited {
        return match &info.exit {
            Some(exit) if exit.abnormal => SessionState::EndedUnexpectedly,
            _ => SessionState::Ended,
        };
    }
    if view.link != LinkState::Connected {
        return SessionState::Offline;
    }
    if let Some(chat) = view.chat_views.get(&info.id) {
        if chat.tool.is_some() {
            if chat.content.status == ChatViewStatus::Waiting || !chat.content.asks.is_empty() {
                return SessionState::Waiting;
            }
            if chat.content.status == ChatViewStatus::Busy {
                return SessionState::Working;
            }
            if session.has_error {
                return SessionState::Error;
            }
            if session.unread {
                return SessionState::Done;
            }
            return SessionState::Idle;
        }
    }
    if session.has_error {
        return SessionState::Error;
    }
    if info.sent_first_message.unwrap_or(false) {
        SessionState::Starting
    } else {
        SessionState::Running
    }
}

/// The sessions the phone shows: coding agents', never a terminal's.
pub fn coding_sessions(sessions: Vec<HostSession>) -> Vec<HostSession> {
    sessions
        .into_iter()
        .filter(|session| session.tool_id != ToolId::Shell)
        .collect()
}

const CLAUDE_MARKS: [&str; 3] = ["✳", "◐", "◑"];

/// The name of a session that the user has not named.
pub fn default_session_name(
    tool_id: ToolId,
    title: &str,
    program: Option<&str>,
    language: Language,
) -> String {
    let mut text = if tool_id == ToolId::Shell {
        program.unwrap_or("").to_string()
    } else {
        title.to_string()
    };
    if tool_id == ToolId::Claude {
        for mark in CLAUDE_MARKS {
            if let Some(rest) = text.strip_prefix(&format!("{mark} ")) {
                text = rest.to_string();
                break;
            }
        }
    }
    if tool_id == ToolId::Pi {
        static PI_TITLE: OnceLock<Regex> = OnceLock::new();
        let pattern = PI_TITLE.get_or_init(|| Regex::new(r"(?s)^π - (?:(.+) - )?.*$").expect("valid regex"));
        if let Some(captures) = pattern.captures(&text) {
            text = captures.get(1).map(|m| m.as_str().to_string()).unwrap_or_default();
        }
    }
    if text.is_empty() {
        if tool_id == ToolId::Shell {
            catalog::text(language, "sessions.terminal")
        } else {
            tool_id.label().to_string()
        }
    } else {
        text
    }
}

/// The name Hoot shows for a session: the one the user gave it, if any.
pub fn session_name(
    tool_id: ToolId,
    title: &str,
    program: Option<&str>,
    custom_name: Option<&str>,
    language: Language,
) -> String {
    match custom_name {
        Some(name) => name.to_string(),
        None => default_session_name(tool_id, title, program, language),
    }
}

pub fn saved_session_name(saved: &SavedSession, language: Language) -> String {
    session_name(
        saved.tool_id,
        &saved.title,
        None,
        saved.custom_name.as_deref(),
        language,
    )
}

/// The name a session shows: its saved session's, when it has one.
pub fn name_of(view: &ComputerView, session: &SessionView, language: Language) -> String {
    if let Some(saved_id) = &session.info.saved_session_id {
        if let Some(saved) = view.saved_sessions.iter().find(|candidate| &candidate.id == saved_id) {
            return saved_session_name(saved, language);
        }
    }
    session_name(
        session.info.tool_id,
        "",
        None,
        session.custom_name.as_deref(),
        language,
    )
}

/// Where sessions run in a project: its own folder, or one of its worktrees.
#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    pub key: String,
    pub root: String,
    /// The worktree's path; `None` for the project's own folder.
    pub path: Option<String>,
    pub name: String,
    pub branch: String,
    pub missing: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ProjectPlaces {
    pub project: RemoteProject,
    /// Its own folder, then its worktrees.
    pub places: Vec<Place>,
}

fn folder_name(path: &str) -> String {
    path.split(['\\', '/'])
        .rfind(|part| !part.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| path.to_string())
}

/// The name a worktree of a project goes by; the phone shows no issues.
pub fn worktree_title(worktree: &Worktree) -> String {
    match &worktree.name {
        Some(name) => name.clone(),
        None => worktree.display_name.clone(),
    }
}

/// A computer's projects, each with its own folder and then its worktrees.
pub fn project_places(view: &ComputerView) -> Vec<ProjectPlaces> {
    let sessions: Vec<&SessionView> = view.sessions.values().collect();
    let Some(projects) = &view.projects else {
        return Vec::new();
    };
    projects
        .iter()
        .map(|project| {
            let listed: &[Worktree] = view
                .worktrees
                .get(&project.root)
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            let paths: HashSet<&str> = listed.iter().map(|worktree| worktree.path.as_str()).collect();
            let mut gone: Vec<String> = Vec::new();
            for session in &sessions {
                let info = &session.info;
                if info.project_root == project.root {
                    if let Some(path) = &info.worktree_path {
                        if !paths.contains(path.as_str()) && !gone.contains(path) {
                            gone.push(path.clone());
                        }
                    }
                }
            }
            let mut worktrees: Vec<Worktree> = listed.to_vec();
            worktrees.extend(gone.into_iter().map(|path| Worktree {
                display_name: folder_name(&path),
                path,
                branch: None,
                name: None,
                issue_id: None,
                created_at: 0.0,
                missing: true,
            }));
            worktrees.sort_by(|a, b| {
                b.created_at
                    .partial_cmp(&a.created_at)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| a.path.cmp(&b.path))
            });
            let folder = view.project_folders.get(&project.root);
            let mut places = vec![Place {
                key: format!("{}:", project.root),
                root: project.root.clone(),
                path: None,
                name: project.name.clone(),
                branch: folder.map(|folder| folder.display_name.clone()).unwrap_or_default(),
                missing: folder.map(|folder| folder.missing).unwrap_or(false),
            }];
            for worktree in worktrees {
                places.push(Place {
                    key: format!("{}:{}", project.root, worktree.path),
                    root: project.root.clone(),
                    path: Some(worktree.path.clone()),
                    name: worktree_title(&worktree),
                    branch: worktree.display_name.clone(),
                    missing: worktree.missing,
                });
            }
            ProjectPlaces {
                project: project.clone(),
                places,
            }
        })
        .collect()
}

/// The place a session runs in, while the computer lists its project.
pub fn place_of(view: &ComputerView, session: &SessionView) -> Option<Place> {
    let info = &session.info;
    project_places(view)
        .into_iter()
        .find(|entry| entry.project.root == info.project_root)
        .and_then(|entry| {
            entry
                .places
                .into_iter()
                .find(|place| place.path == info.worktree_path)
        })
}

/// The sessions open in a place, in the order they started.
pub fn open_sessions_in(view: &ComputerView, place: &Place) -> Vec<SessionView> {
    let mut sessions: Vec<SessionView> = view
        .sessions
        .values()
        .filter(|session| {
            session.info.project_root == place.root && session.info.worktree_path == place.path
        })
        .cloned()
        .collect();
    sessions.sort_by(|a, b| {
        a.created_at
            .partial_cmp(&b.created_at)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.info.id.cmp(&b.info.id))
    });
    sessions
}

/// The saved sessions of a place that are not open, the one opened last first.
pub fn closed_sessions_in(view: &ComputerView, place: &Place) -> Vec<SavedSession> {
    let mut sessions: Vec<SavedSession> = view
        .saved_sessions
        .iter()
        .filter(|saved| {
            saved.project_root == place.root
                && saved.worktree_path == place.path
                && !view
                    .sessions
                    .values()
                    .any(|session| session.info.saved_session_id.as_deref() == Some(saved.id.as_str()))
        })
        .cloned()
        .collect();
    sessions.sort_by(|a, b| {
        b.last_opened_at
            .partial_cmp(&a.last_opened_at)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    sessions
}

fn pressing_rank(state: SessionState) -> u8 {
    match state {
        SessionState::Waiting => 0,
        SessionState::Error | SessionState::EndedUnexpectedly => 1,
        SessionState::Done => 2,
        SessionState::Working | SessionState::Starting => 3,
        _ => 4,
    }
}

/// The open session a tap on a place opens: the most pressing, latest started first.
pub fn most_pressing(view: &ComputerView, sessions: &[SessionView]) -> Option<SessionView> {
    sessions
        .iter()
        .min_by(|a, b| {
            pressing_rank(state_of(view, a))
                .cmp(&pressing_rank(state_of(view, b)))
                .then_with(|| {
                    b.created_at
                        .partial_cmp(&a.created_at)
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
        })
        .cloned()
}

fn needing_rank(state: SessionState) -> Option<u8> {
    match state {
        SessionState::Waiting => Some(0),
        SessionState::Error | SessionState::EndedUnexpectedly => Some(1),
        SessionState::Done => Some(2),
        _ => None,
    }
}

/// The sessions that wait on the user, of any project, newest first among each state.
pub fn needing_you(view: &ComputerView) -> Vec<SessionView> {
    let mut entries: Vec<(u8, &SessionView)> = view
        .sessions
        .values()
        .filter_map(|session| needing_rank(state_of(view, session)).map(|rank| (rank, session)))
        .collect();
    entries.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| {
                b.1.created_at
                    .partial_cmp(&a.1.created_at)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    });
    entries.into_iter().map(|(_, session)| session.clone()).collect()
}

/// Where a session runs, as Needs you says it: its project, and after it its worktree.
pub fn where_of(view: &ComputerView, session: &SessionView) -> String {
    let info = &session.info;
    let project = view
        .projects
        .as_ref()
        .and_then(|projects| projects.iter().find(|project| project.root == info.project_root));
    let project_name = project
        .map(|project| project.name.clone())
        .unwrap_or_else(|| folder_name(&info.project_root));
    let Some(worktree_path) = &info.worktree_path else {
        return project_name;
    };
    let worktree = view
        .worktrees
        .get(&info.project_root)
        .and_then(|list| list.iter().find(|candidate| &candidate.path == worktree_path));
    let name = match worktree {
        Some(worktree) => worktree_title(worktree),
        None => folder_name(worktree_path),
    };
    format!("{project_name} › {name}")
}

/// The states a row that stands for several sessions picks its light from, most pressing first.
pub const SUMMED_UP: [SessionState; 10] = [
    SessionState::Waiting,
    SessionState::EndedUnexpectedly,
    SessionState::Error,
    SessionState::Ended,
    SessionState::Done,
    SessionState::Working,
    SessionState::Starting,
    SessionState::Offline,
    SessionState::Idle,
    SessionState::Running,
];

/// What a row that stands for several sessions shows of them.
pub fn sessions_summary(states: &[SessionState], language: Language) -> Option<(SessionState, String)> {
    let mut counted: Vec<(SessionState, String)> = Vec::new();
    for state in SUMMED_UP {
        let count = states.iter().filter(|candidate| **candidate == state).count();
        if count == 0 {
            continue;
        }
        let key = format!("sessions.summed.{}", state.as_str());
        counted.push((state, catalog::count(language, &key, count as f64)));
    }
    let first = counted.first()?.0;
    let comma = catalog::text(language, "common.comma");
    let description = counted
        .into_iter()
        .map(|(_, text)| text)
        .collect::<Vec<_>>()
        .join(&comma);
    Some((first, description))
}

/// A sentence that says how the session ended.
pub fn describe_exit(exit: &SessionExit, language: Language) -> String {
    if exit.abnormal {
        return catalog::text(language, "sessions.exits.hostStopped");
    }
    if let Some(signal) = &exit.signal {
        return catalog::format(language, "sessions.exits.signal", &[signal]);
    }
    let code = exit
        .code
        .map(|code| code.to_string())
        .unwrap_or_else(|| "unknown".to_string());
    catalog::format(language, "sessions.exits.code", &[&code])
}
