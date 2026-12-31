//! Typed wrappers for the host functions the phone calls, matching the JSON
//! argument shapes of `mobile/src/remote/host.ts`.

use serde_json::{json, Value};

use crate::chat::types::ChatViewAnswer;
use crate::link::computer_link::HostRpc;
use crate::protocol::birpc::RpcError;
use crate::protocol::constants::{DEFAULT_SESSION_COLS, DEFAULT_SESSION_ROWS};

/// A session to start on the computer.
#[derive(Clone, Debug, PartialEq)]
pub struct StartSessionRequest {
    pub id: String,
    pub project_root: String,
    pub worktree_path: Option<String>,
    pub saved_session_id: Option<String>,
    pub tool_id: String,
    pub agent_id: Option<String>,
    pub cols: u32,
    pub rows: u32,
}

impl StartSessionRequest {
    pub fn new(
        id: String,
        project_root: String,
        worktree_path: Option<String>,
        saved_session_id: Option<String>,
        tool_id: String,
    ) -> Self {
        Self {
            id,
            project_root,
            worktree_path,
            saved_session_id,
            tool_id,
            agent_id: None,
            cols: DEFAULT_SESSION_COLS,
            rows: DEFAULT_SESSION_ROWS,
        }
    }

    pub fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "projectRoot": self.project_root,
            "worktreePath": self.worktree_path,
            "savedSessionId": self.saved_session_id,
            "toolId": self.tool_id,
            "agentId": self.agent_id,
            "issueId": Value::Null,
            "cols": self.cols,
            "rows": self.rows,
        })
    }
}

pub async fn ping(rpc: &HostRpc) -> Result<Value, RpcError> {
    rpc.call("ping", Vec::new()).await
}

pub async fn start_session(rpc: &HostRpc, request: &StartSessionRequest) -> Result<Value, RpcError> {
    rpc.call("startSession", vec![request.to_json()]).await
}

pub async fn close_session(rpc: &HostRpc, id: &str) -> Result<Value, RpcError> {
    rpc.call("closeSession", vec![json!(id)]).await
}

pub fn rename_session(rpc: &HostRpc, id: &str, name: Option<&str>) {
    rpc.event("renameSession", vec![json!(id), json!(name)]);
}

pub async fn create_saved_session(
    rpc: &HostRpc,
    root: &str,
    worktree_path: Option<&str>,
    agent_id: &str,
    options: Option<Value>,
) -> Result<Value, RpcError> {
    let mut args = vec![json!(root), json!(worktree_path), json!(agent_id)];
    if let Some(options) = options {
        args.push(options);
    }
    rpc.call("createSavedSession", args).await
}

pub fn window_focused(rpc: &HostRpc) {
    rpc.event("windowFocused", Vec::new());
}

pub async fn list_chat_views(rpc: &HostRpc) -> Result<Value, RpcError> {
    rpc.call("listChatViews", Vec::new()).await
}

pub fn open_chat_view(rpc: &HostRpc, session_id: &str, rows: usize) {
    rpc.event("openChatView", vec![json!(session_id), json!(rows)]);
}

pub fn close_chat_view(rpc: &HostRpc, session_id: &str) {
    rpc.event("closeChatView", vec![json!(session_id)]);
}

pub async fn send_chat_view_message(
    rpc: &HostRpc,
    session_id: &str,
    text: &str,
) -> Result<Value, RpcError> {
    rpc.call("sendChatViewMessage", vec![json!(session_id), json!(text)])
        .await
}

pub async fn retract_chat_view_message(
    rpc: &HostRpc,
    session_id: &str,
    text: &str,
) -> Result<Value, RpcError> {
    rpc.call("retractChatViewMessage", vec![json!(session_id), json!(text)])
        .await
}

pub async fn stop_chat_view(rpc: &HostRpc, session_id: &str) -> Result<Value, RpcError> {
    rpc.call("stopChatView", vec![json!(session_id)]).await
}

pub fn answer_chat_view(rpc: &HostRpc, session_id: &str, ask_id: i64, answer: &ChatViewAnswer) {
    rpc.event(
        "answerChatView",
        vec![json!(session_id), json!(ask_id), answer.to_json()],
    );
}

pub async fn list_chat_view_commands(
    rpc: &HostRpc,
    session_id: &str,
) -> Result<Value, RpcError> {
    rpc.call("listChatViewCommands", vec![json!(session_id)])
        .await
}

pub async fn change_chat_view_settings(
    rpc: &HostRpc,
    session_id: &str,
    mode: &str,
) -> Result<Value, RpcError> {
    rpc.call(
        "changeChatViewSettings",
        vec![json!(session_id), json!({ "mode": mode })],
    )
    .await
}

pub async fn compact_chat_view(rpc: &HostRpc, session_id: &str) -> Result<Value, RpcError> {
    rpc.call("compactChatView", vec![json!(session_id)]).await
}
