//! All six coding-agent readers, steps, deeds, doing and Markdown, through
//! the core's public functions.

use hoot_mobile_core::chat::markdown::{parse_markdown, CalloutKind, MdBlock};
use hoot_mobile_core::chat::numbered_lines::numbered_lines;
use hoot_mobile_core::chat::pictures::pictures_of;
use hoot_mobile_core::chat::questions::{begin, next_of, offered, picked, written};
use hoot_mobile_core::chat::steps::{
    call_words, deeds_of, doing_of, thought_title, with_steps, Doing, DoingKind,
};
use hoot_mobile_core::chat::types::*;
use hoot_mobile_core::i18n::languages::Language;
use hoot_mobile_core::readers::{
    ask_card_of, first_ask, items_of_tool, kept_questions, reader_meta, thought_items,
    written_items,
};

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

fn rows_with_bash() -> Vec<ChatViewRow> {
    let use_ = ToolUse {
        id: "call1".into(),
        name: "Bash".into(),
        input: serde_json::json!({ "command": "ls -la", "description": "List files" }),
        began: Some(1.0),
        ended: None,
    };
    let result = ToolResult {
        id: "call1".into(),
        text: "a.txt\nb.txt".into(),
        is_error: false,
        result: None,
        pictures: None,
        began: Some(1.0),
        ended: Some(20.0),
        mode: None,
    };
    let mut tool_row = row("a1", RowRole::Assistant, "");
    tool_row.uses = Some(vec![use_]);
    let mut result_row = row("a2", RowRole::User, "");
    result_row.results = Some(vec![result]);
    vec![
        row("u1", RowRole::User, "List the files"),
        tool_row,
        result_row,
        row("t1", RowRole::Thought, "I should list them."),
        row("a3", RowRole::Assistant, "Done."),
    ]
}

#[test]
fn every_reader_shows_the_common_conversation() {
    for tool in [
        ToolId::Claude,
        ToolId::Codex,
        ToolId::OpenCode,
        ToolId::Antigravity,
        ToolId::Pi,
        ToolId::DeepSeek,
        ToolId::Grok,
    ] {
        let items = items_of_tool(tool, &rows_with_bash(), false);
        assert!(
            items.iter().any(|item| matches!(item, ChatViewItem::Message { text, .. } if text == "List the files")),
            "{tool:?} should read the user's message"
        );
        if tool == ToolId::Claude {
            assert!(
                items.iter().any(|item| matches!(item, ChatViewItem::Calls { .. })),
                "Claude should read the bash call"
            );
        }
        assert!(
            items.iter().any(|item| matches!(item, ChatViewItem::Prose { text, .. } if text == "Done.")),
            "{tool:?} should read the final prose"
        );
        let meta = reader_meta(tool).unwrap();
        assert!(meta.has_ask_card == (tool != ToolId::Pi));
    }
    assert!(reader_meta(ToolId::Shell).is_none());
}

#[test]
fn steps_combine_calls_thoughts_and_deeds() {
    let items = items_of_tool(ToolId::Claude, &rows_with_bash(), false);
    let shown = with_steps(&[], &items);
    assert!(shown.iter().any(|item| matches!(item, ShownItem::Steps(_))));
    let steps = shown
        .iter()
        .find_map(|item| match item {
            ShownItem::Steps(steps) => Some(steps.steps.clone()),
            _ => None,
        })
        .unwrap();
    let deeds = deeds_of(&steps, "/work", Language::En);
    assert!(
        deeds.iter().any(|deed| deed.text.contains("command")),
        "deeds: {deeds:?}"
    );
    let call = steps
        .iter()
        .find_map(|step| match step {
            Step::Call { call } => Some(call),
            _ => None,
        })
        .unwrap();
    let words = call_words(call, "/work");
    assert_eq!(words.verb, Some(hoot_mobile_core::chat::steps::Verb::Run));
    assert_eq!(words.what, "ls -la");
    assert_eq!(thought_title("**Plan** first line"), "Plan");
}

#[test]
fn doing_reports_what_the_agent_is_at() {
    let mut content = ChatViewContent {
        status: ChatViewStatus::Busy,
        turn: Some("t".into()),
        ..Default::default()
    };
    let mut running = ToolCall {
        id: "c".into(),
        name: "Read".into(),
        subject: "a.ts".into(),
        file: Some("/work/a.ts".into()),
        lines: None,
        status: ToolStatus::Running,
        writing: false,
        parts: vec![ToolPart::Input {
            input: serde_json::Map::new(),
        }],
        changes: None,
        pictures: None,
        began: Some(1.0),
        ended: None,
    };
    let shown = ShownItem::Steps(StepsItem {
        id: "c".into(),
        steps: vec![Step::Call {
            call: running.clone(),
        }],
    });
    let doing = doing_of(&content, Some(&shown), "/work", &|_| false).unwrap();
    assert_eq!(
        doing,
        Doing::Counted {
            is: DoingKind::Reading,
            count: 1
        }
    );
    running.name = "Unknown".into();
    let shown = ShownItem::Steps(StepsItem {
        id: "c".into(),
        steps: vec![Step::Call { call: running }],
    });
    assert_eq!(
        doing_of(&content, Some(&shown), "/work", &|_| false).unwrap(),
        Doing::Calling
    );
    content.status = ChatViewStatus::Waiting;
    assert_eq!(
        doing_of(&content, None, "/work", &|_| false).unwrap(),
        Doing::AwaitsAnswer
    );
    content.waiting_for = Some("permission prompt".into());
    assert_eq!(
        doing_of(&content, None, "/work", &|_| false).unwrap(),
        Doing::AwaitsApproval
    );
}

#[test]
fn markdown_handles_tables_callouts_and_streaming_fences() {
    let blocks = parse_markdown(
        "# Title\n\n> [!WARNING] Look\n> careful\n\n| a | b |\n|---|---|\n| 1 | 2 |\n",
        false,
        Language::En,
    );
    assert!(matches!(blocks[0], MdBlock::Heading { level: 1, .. }));
    match &blocks[1] {
        MdBlock::Callout { kind, label, blocks } => {
            assert!(matches!(kind, CalloutKind::Warning));
            assert_eq!(label, "Warning");
            assert!(!blocks.is_empty());
        }
        other => panic!("expected callout, got {other:?}"),
    }
    assert!(matches!(blocks[2], MdBlock::Table { .. }));

    let streaming = parse_markdown("Here:\n```rust\nlet x = 1;", true, Language::En);
    match streaming.last().unwrap() {
        MdBlock::CodeBlock { language, text } => {
            assert_eq!(language, "rust");
            assert!(text.contains("let x = 1;"));
        }
        other => panic!("expected balanced code block, got {other:?}"),
    }
}

#[test]
fn pictures_questions_and_numbered_lines() {
    let (text, pictures) = pictures_of("Look at this @/me/shot.png and @\"/me/my shot.jpg\"");
    assert_eq!(text, "Look at this @/me/shot.png and");
    assert_eq!(pictures, vec!["/me/my shot.jpg".to_string()]);
    let (_, none) = pictures_of("no pictures @relative.png");
    assert!(none.is_empty());

    let (label, recommended) = offered("Option A (Recommended)");
    assert_eq!(label, "Option A");
    assert!(recommended);

    let questions = vec![AskedQuestion {
        question: "Which?".into(),
        header: "Pick".into(),
        options: vec![
            QuestionOption {
                label: "A".into(),
                description: String::new(),
                preview: None,
            },
            QuestionOption {
                label: "B".into(),
                description: String::new(),
                preview: None,
            },
        ],
        several: false,
        current: None,
    }];
    let progress = begin(1, &questions);
    let picked_progress = picked(&questions, &progress, "B");
    assert_eq!(next_of(&questions, &picked_progress), 1);
    let written_progress = written(&questions, &progress, "my own");
    assert_eq!(
        hoot_mobile_core::chat::questions::answers_of(&questions, &written_progress),
        vec!["my own".to_string()]
    );

    let lines = numbered_lines("1\tfirst\n2\tsecond\n3\t").unwrap();
    assert_eq!(lines.numbers, vec!["1", "2"]);
    assert_eq!(lines.text, "first\nsecond");
    assert!(numbered_lines("plain text").is_none());
}

#[test]
fn reader_extras_for_chat_events() {
    let ask = ChatViewAsk {
        id: 9,
        tool: "ExitPlanMode".into(),
        input: serde_json::json!({ "plan": "Do it" }).as_object().unwrap().clone(),
        agent: None,
        suggestions: vec![],
        skips: None,
        edited: None,
    };
    let asked = first_ask(ToolId::Claude, std::slice::from_ref(&ask)).unwrap();
    assert!(matches!(asked.card, AskCard::Plan { .. }));
    assert!(ask_card_of(ToolId::Pi, &ask).is_none());
    let kept = vec![ChatViewItem::Questions {
        id: "kept".into(),
        questions: vec![AskedQuestion {
            question: "Which?".into(),
            header: String::new(),
            options: vec![],
            several: false,
            current: None,
        }],
        answers: None,
    }];
    assert_eq!(
        kept_questions(
            &kept,
            &[AskedQuestion {
                question: "Which?".into(),
                header: String::new(),
                options: vec![],
                several: false,
                current: None,
            }]
        ),
        Some("kept".to_string())
    );
    let thoughts = thought_items(&Some(ThoughtState {
        id: "th".into(),
        text: "thinking".into(),
        began: Some(1.0),
        ended: None,
    }));
    assert!(matches!(
        thoughts.as_slice(),
        [ChatViewItem::Thought {
            status: ThoughtStatus::Running,
            ..
        }]
    ));
    let written = written_items(
        ToolId::Claude,
        &[ToolUse {
            id: "u".into(),
            name: "Bash".into(),
            input: serde_json::json!({ "command": "pwd" }),
            began: None,
            ended: None,
        }],
    );
    assert!(matches!(
        written.as_slice(),
        [ChatViewItem::Calls { calls, .. }] if calls[0].writing
    ));
}
