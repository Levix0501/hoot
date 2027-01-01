//! The seven coding agents' conversation readers, and what the chat view asks
//! them: port of `hoot/src/renderer/lib/chat-readers.ts`.

pub mod antigravity;
pub mod claude;
pub mod codex;
pub mod deepseek;
pub mod grok;
pub mod opencode;
pub mod parts;
pub mod pi;

use crate::chat::types::*;

/// What the chat view knows of a tool's reader.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ReaderMeta {
    pub takes_all_commands: bool,
    pub shows_first: bool,
    pub has_ask_card: bool,
}

pub fn reader_meta(tool: ToolId) -> Option<ReaderMeta> {
    let meta = match tool {
        ToolId::Claude => ReaderMeta {
            takes_all_commands: true,
            shows_first: false,
            has_ask_card: true,
        },
        ToolId::Codex => ReaderMeta {
            takes_all_commands: false,
            shows_first: false,
            has_ask_card: true,
        },
        ToolId::OpenCode => ReaderMeta {
            takes_all_commands: false,
            shows_first: false,
            has_ask_card: true,
        },
        ToolId::Antigravity => ReaderMeta {
            takes_all_commands: true,
            shows_first: true,
            has_ask_card: true,
        },
        ToolId::Pi => ReaderMeta {
            takes_all_commands: false,
            shows_first: false,
            has_ask_card: false,
        },
        ToolId::DeepSeek => ReaderMeta {
            takes_all_commands: true,
            shows_first: true,
            has_ask_card: true,
        },
        ToolId::Grok => ReaderMeta {
            takes_all_commands: true,
            shows_first: true,
            has_ask_card: true,
        },
        ToolId::Shell => return None,
    };
    Some(meta)
}

/// The conversation of `rows` as the tool's reader sees it.
pub fn items_of_tool(tool: ToolId, rows: &[ChatViewRow], busy: bool) -> Vec<ChatViewItem> {
    match tool {
        ToolId::Claude => claude::claude_items(rows, busy),
        ToolId::Codex => codex::codex_items(rows, busy),
        ToolId::OpenCode => opencode::opencode_items(rows, busy),
        ToolId::Antigravity => antigravity::antigravity_items(rows, busy),
        ToolId::Pi => pi::pi_items(rows, busy),
        ToolId::DeepSeek => deepseek::deepseek_items(rows, busy),
        ToolId::Grok => grok::grok_items(rows, busy),
        ToolId::Shell => Vec::new(),
    }
}

/// What the tool's reader makes of an ask; `None` for a tool that asks in its terminal alone.
pub fn ask_card_of(tool: ToolId, ask: &ChatViewAsk) -> Option<AskCard> {
    match tool {
        ToolId::Claude => Some(claude::claude_ask_card(ask)),
        ToolId::Codex => Some(codex::codex_ask_card(ask)),
        ToolId::OpenCode => Some(opencode::opencode_ask_card(ask)),
        ToolId::Antigravity => Some(antigravity::antigravity_ask_card(ask)),
        ToolId::Pi => None,
        ToolId::DeepSeek => Some(deepseek::deepseek_ask_card(ask)),
        ToolId::Grok => Some(grok::grok_ask_card(ask)),
        ToolId::Shell => None,
    }
}

/// Something an agent asks, with what the chat view shows of it.
#[derive(Clone, Debug, PartialEq)]
pub struct Asked {
    pub ask: ChatViewAsk,
    pub card: AskCard,
}

/// What an agent asks first, which is all that is asked at a time; `None` for nothing.
pub fn first_ask(tool: ToolId, asks: &[ChatViewAsk]) -> Option<Asked> {
    let ask = asks.first()?.clone();
    ask_card_of(tool, &ask).map(|card| Asked { ask, card })
}

/// What the ids of rows begin with that have what an agent asked.
pub const ASKED_PREFIX: &str = "asked:";

/// The id of such a row.
pub fn asked_id(ask: &ChatViewAsk) -> String {
    format!("{ASKED_PREFIX}{}", ask.id)
}

/// What questions ask, by which they are told from others.
fn words_of(questions: &[AskedQuestion]) -> String {
    questions
        .iter()
        .map(|question| question.question.as_str())
        .collect::<Vec<_>>()
        .join("\n")
}

/// The id of the last item with these questions that the agent keeps itself; `None` where it does not.
pub fn kept_questions(items: &[ChatViewItem], questions: &[AskedQuestion]) -> Option<String> {
    let words = words_of(questions);
    items
        .iter()
        .rev()
        .find_map(|item| match item {
            ChatViewItem::Questions { id, questions: kept, .. }
                if !id.starts_with(ASKED_PREFIX) && words_of(kept) == words =>
            {
                Some(id.clone())
            }
            _ => None,
        })
}

/// What an agent is thinking, once it tells some of that, as its row will show it.
pub fn thought_items(thought: &Option<ThoughtState>) -> Vec<ChatViewItem> {
    let Some(thought) = thought else {
        return Vec::new();
    };
    if thought.text.trim().is_empty() {
        return Vec::new();
    }
    vec![ChatViewItem::Thought {
        id: thought.id.clone(),
        text: thought.text.clone(),
        status: if thought.ended.is_none() {
            ThoughtStatus::Running
        } else {
            ThoughtStatus::Done
        },
        began: thought.began,
        ended: thought.ended,
    }]
}

/// The calls an agent is writing, as their rows will show them.
pub fn written_items(tool: ToolId, uses: &[ToolUse]) -> Vec<ChatViewItem> {
    if uses.is_empty() {
        return Vec::new();
    }
    let row = ChatViewRow {
        id: String::new(),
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
        uses: Some(uses.to_vec()),
        results: None,
    };
    items_of_tool(tool, &[row], true)
        .into_iter()
        .map(|item| match item {
            ChatViewItem::Calls { id, calls } => ChatViewItem::Calls {
                id,
                calls: calls
                    .into_iter()
                    .map(|mut call| {
                        call.writing = true;
                        call
                    })
                    .collect(),
            },
            ChatViewItem::Plan {
                id,
                text,
                approved,
                mode,
                ..
            } => ChatViewItem::Plan {
                id,
                text,
                approved,
                writing: Some(true),
                mode,
            },
            other => other,
        })
        .collect()
}
