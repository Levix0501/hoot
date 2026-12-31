//! Builders of the lightweight UI view models, pulled by the native screens.

use std::collections::HashMap;

use serde_json::Value;

use super::chat_events::{has_earlier, plan_draft_key, waiting_messages};
use super::selectors::{
    closed_sessions_in, describe_exit, name_of, needing_you, open_sessions_in,
    place_of, project_places, saved_session_name, sessions_summary, state_of, where_of, Place,
};
use super::view::{ComputerView, LinkState, MobileChatView, SessionState};
use super::engine::EngineCore;
use crate::api::*;
use crate::chat::events::matching_commands;
use crate::chat::markdown::{self, MdBlock as RawBlock, MdInline as RawInline};
use crate::chat::numbered_lines::numbered_lines;
use crate::chat::plain_markdown::on_one_line;
use crate::chat::questions::offered;
use crate::chat::steps::{self, Doing, DoingKind};
use crate::chat::types::Step;
use crate::chat::types::*;
use crate::i18n::catalog;
use crate::i18n::languages::Language;
use crate::i18n::texts;
use crate::pairing::address::{format_address, RemoteAddress};
use crate::protocol::constants::DEFAULT_REMOTE_PORT;

// ---------------------------------------------------------------------------
// Markdown conversion
// ---------------------------------------------------------------------------

fn convert_inline(inline: &RawInline) -> MdInline {
    match inline {
        RawInline::Text { text } => MdInline::Text { text: text.clone() },
        RawInline::Strong { children } => MdInline::Strong {
            children: children.iter().map(convert_inline).collect(),
        },
        RawInline::Emphasis { children } => MdInline::Emphasis {
            children: children.iter().map(convert_inline).collect(),
        },
        RawInline::Strikethrough { children } => MdInline::Strikethrough {
            children: children.iter().map(convert_inline).collect(),
        },
        RawInline::Code { text } => MdInline::Code { text: text.clone() },
        RawInline::Link { href, children } => MdInline::Link {
            href: href.clone(),
            children: children.iter().map(convert_inline).collect(),
        },
        RawInline::Image { alt, href } => MdInline::Image {
            alt: alt.clone(),
            href: href.clone(),
        },
        RawInline::LineBreak => MdInline::LineBreak,
    }
}

fn convert_block(block: &RawBlock) -> MdBlock {
    match block {
        RawBlock::Heading { level, inlines } => MdBlock::Heading {
            level: *level,
            inlines: inlines.iter().map(convert_inline).collect(),
        },
        RawBlock::Paragraph { inlines } => MdBlock::Paragraph {
            inlines: inlines.iter().map(convert_inline).collect(),
        },
        RawBlock::CodeBlock { language, text } => MdBlock::CodeBlock {
            language: language.clone(),
            text: text.clone(),
        },
        RawBlock::Blockquote { blocks } => MdBlock::Blockquote {
            blocks: blocks.iter().map(convert_block).collect(),
        },
        RawBlock::Callout {
            kind,
            label,
            blocks,
        } => MdBlock::Callout {
            kind: match kind {
                markdown::CalloutKind::Note => CalloutKind::Note,
                markdown::CalloutKind::Tip => CalloutKind::Tip,
                markdown::CalloutKind::Important => CalloutKind::Important,
                markdown::CalloutKind::Warning => CalloutKind::Warning,
                markdown::CalloutKind::Caution => CalloutKind::Caution,
            },
            label: label.clone(),
            blocks: blocks.iter().map(convert_block).collect(),
        },
        RawBlock::ListBlock {
            ordered,
            start,
            items,
        } => MdBlock::ListBlock {
            ordered: *ordered,
            start: *start,
            items: items
                .iter()
                .map(|item| MdListItem {
                    task_checked: item.task_checked,
                    blocks: item.blocks.iter().map(convert_block).collect(),
                })
                .collect(),
        },
        RawBlock::Table {
            alignments,
            headers,
            rows,
        } => MdBlock::Table {
            alignments: alignments
                .iter()
                .map(|align| match align {
                    markdown::TableAlign::None => TableAlign::None,
                    markdown::TableAlign::Left => TableAlign::Left,
                    markdown::TableAlign::Center => TableAlign::Center,
                    markdown::TableAlign::Right => TableAlign::Right,
                })
                .collect(),
            headers: headers
                .iter()
                .map(|cell| cell.iter().map(convert_inline).collect())
                .collect(),
            rows: rows
                .iter()
                .map(|row| {
                    row.iter()
                        .map(|cell| cell.iter().map(convert_inline).collect())
                        .collect()
                })
                .collect(),
        },
        RawBlock::ThematicBreak => MdBlock::ThematicBreak,
        RawBlock::Html { text } => MdBlock::Html { text: text.clone() },
    }
}

fn md_blocks(text: &str, writing: bool, language: Language) -> Vec<MdBlock> {
    markdown::parse_markdown(text, writing, language)
        .iter()
        .map(convert_block)
        .collect()
}

// ---------------------------------------------------------------------------
// Tool calls and parts
// ---------------------------------------------------------------------------

fn ui_lines(lines: Option<LineCount>) -> Option<UiLineCount> {
    lines.map(|lines| UiLineCount {
        added: lines.added,
        removed: lines.removed,
    })
}

fn value_text(value: &Value) -> String {
    if let Value::String(text) = value {
        return text.clone();
    }
    let line = serde_json::to_string(value).unwrap_or_default();
    if line.chars().count() <= 80 {
        line
    } else {
        serde_json::to_string_pretty(value).unwrap_or(line)
    }
}

fn file_display(call: &ToolCall, folder: &str) -> Option<String> {
    call.file
        .as_ref()
        .map(|file| steps::path_in(folder, file))
}

fn diff_lines(patch: &str) -> Vec<UiDiffLine> {
    patch
        .split('\n')
        .filter(|text| !text.starts_with("--- ") && !text.starts_with("+++ "))
        .map(|text| UiDiffLine {
            text: text.to_string(),
            kind: if text.starts_with("@@") {
                UiDiffKind::Hunk
            } else if text.starts_with('+') {
                UiDiffKind::Added
            } else if text.starts_with('-') {
                UiDiffKind::Removed
            } else {
                UiDiffKind::Plain
            },
        })
        .collect()
}

fn ui_part(part: &ToolPart, call: &ToolCall, folder: &str, index: usize, language: Language) -> UiPart {
    let text_key = |key: &str| catalog::text(language, key);
    match part {
        ToolPart::Command { text, purpose, .. } => UiPart::Command {
            purpose: purpose.clone().filter(|purpose| !purpose.is_empty()),
            text: text.clone(),
        },
        ToolPart::Code { text, name } => {
            let shown = file_display(call, folder).unwrap_or_else(|| name.clone());
            let tone = match call.name.as_str() {
                "Write" => "emerald",
                "Delete" => "destructive",
                _ => "muted",
            };
            UiPart::Code {
                name: shown,
                tone: tone.to_string(),
                text: text.clone(),
            }
        }
        ToolPart::Edit { name, before, after } => {
            let shown = file_display(call, folder).unwrap_or_else(|| name.clone());
            let split = |text: &str| -> Vec<String> {
                if text.is_empty() {
                    Vec::new()
                } else {
                    text.split('\n').map(str::to_string).collect()
                }
            };
            UiPart::Edit {
                name: shown,
                before: split(before),
                after: split(after),
            }
        }
        ToolPart::Patch { patch } => UiPart::Patch {
            name: file_display(call, folder),
            lines: diff_lines(patch),
        },
        ToolPart::Input { input } => UiPart::Input {
            entries: input
                .iter()
                .map(|(key, value)| UiInputEntry {
                    key: key.clone(),
                    value: value_text(value),
                })
                .collect(),
        },
        ToolPart::Output { text, failed, exit } => {
            let label = if call.name == "Read" && !*failed {
                None
            } else {
                Some(text_key("chatView.card.result"))
            };
            let view = if call.name == "Read" && !*failed {
                match numbered_lines(text) {
                    Some(numbered) => {
                        let lines: Vec<UiNumberedLine> = numbered
                            .text
                            .split('\n')
                            .enumerate()
                            .map(|(index, line)| UiNumberedLine {
                                number: numbered.numbers.get(index).cloned().unwrap_or_default(),
                                text: line.to_string(),
                            })
                            .collect();
                        UiOutputView::Numbered { lines }
                    }
                    None => plain_output(text, *failed, *exit),
                }
            } else if call.name == "WebFetch" && !*failed {
                UiOutputView::Markdown {
                    blocks: md_blocks(text, false, language),
                }
            } else {
                plain_output(text, *failed, *exit)
            };
            UiPart::Output { label, view }
        }
        ToolPart::Prose { text } => {
            let is_agent = steps::is_agent_tool(&call.name);
            let asks = is_agent && index == 0;
            UiPart::Prose {
                label: is_agent.then(|| {
                    text_key(if asks {
                        "chatView.card.task"
                    } else {
                        "chatView.card.answer"
                    })
                }),
                dim: asks,
                blocks: md_blocks(text, false, language),
            }
        }
        ToolPart::Todos { todos } => UiPart::Todos {
            items: todos
                .iter()
                .map(|todo| UiTodoItem {
                    text: todo.text.clone(),
                    status: match todo.status {
                        TodoStatus::Open => "open",
                        TodoStatus::Now => "now",
                        TodoStatus::Done => "done",
                        TodoStatus::Dropped => "dropped",
                    }
                    .to_string(),
                })
                .collect(),
        },
        ToolPart::Pages { pages } => UiPart::Pages {
            pages: pages
                .iter()
                .map(|page| {
                    let shown = steps::page_of(&page.address).unwrap_or_else(|| page.address.clone());
                    let title = if page.title.is_empty() {
                        shown.clone()
                    } else {
                        page.title.clone()
                    };
                    let host = shown.split(['/', '?']).next().unwrap_or("").to_string();
                    let excerpt = if page.excerpt.is_empty() {
                        String::new()
                    } else {
                        on_one_line(&page.excerpt)
                    };
                    UiPage {
                        title,
                        host,
                        excerpt,
                        address: page.address.clone(),
                    }
                })
                .collect(),
        },
    }
}

fn plain_output(text: &str, failed: bool, exit: Option<i64>) -> UiOutputView {
    let plain_text = crate::readers::parts::plain(text);
    UiOutputView::Text {
        empty: plain_text.is_empty(),
        text: plain_text,
        failed,
        exit,
    }
}

fn approval_subject(call: &ToolCall, folder: &str) -> String {
    let command = call.parts.iter().find_map(|part| match part {
        ToolPart::Command { text, .. } => Some(text.clone()),
        _ => None,
    });
    let is_under = command
        .as_deref()
        .is_some_and(|command| crate::readers::parts::first_line(command) == call.subject);
    if is_under {
        String::new()
    } else {
        steps::call_subject(call, folder)
    }
}

fn ui_call(call: &ToolCall, folder: &str, language: Language) -> UiCall {
    let parts: Vec<UiPart> = call
        .parts
        .iter()
        .enumerate()
        .map(|(index, part)| ui_part(part, call, folder, index, language))
        .collect();
    let command = call.parts.iter().find_map(|part| match part {
        ToolPart::Command { text, purpose, .. } => Some((text.clone(), purpose.clone())),
        _ => None,
    });
    let body = if let Some((command_text, purpose)) = command {
        let output_part = call.parts.iter().find_map(|part| match part {
            ToolPart::Output { text, failed, exit } => Some((text, *failed, *exit)),
            _ => None,
        });
        let output = match output_part {
            Some((text, failed, exit)) => {
                let plain_text = crate::readers::parts::plain(text);
                let state = if !plain_text.is_empty() {
                    UiCommandOutputState::Text
                } else if call.status == ToolStatus::Running {
                    UiCommandOutputState::Awaiting
                } else {
                    UiCommandOutputState::Empty
                };
                UiCommandOutput {
                    text: plain_text,
                    failed,
                    exit,
                    state,
                }
            }
            None => UiCommandOutput {
                text: String::new(),
                failed: false,
                exit: None,
                state: if call.status == ToolStatus::Running {
                    UiCommandOutputState::Awaiting
                } else {
                    UiCommandOutputState::Empty
                },
            },
        };
        let others: Vec<UiPart> = call
            .parts
            .iter()
            .enumerate()
            .filter(|(_, part)| !matches!(part, ToolPart::Command { .. } | ToolPart::Output { .. }))
            .map(|(index, part)| ui_part(part, call, folder, index, language))
            .collect();
        UiCallBody::Command {
            purpose: purpose.filter(|purpose| !purpose.is_empty()),
            text: command_text,
            output,
            others,
        }
    } else {
        let files = crate::readers::parts::per_file(call);
        if files.len() > 1 {
            UiCallBody::Files {
                files: files
                    .iter()
                    .map(|each| UiCallFile {
                        id: each.id.clone(),
                        file: file_display(each, folder),
                        lines: ui_lines(each.lines),
                        parts: each
                            .parts
                            .iter()
                            .enumerate()
                            .map(|(index, part)| ui_part(part, each, folder, index, language))
                            .collect(),
                    })
                    .collect(),
                all_parts: parts.clone(),
            }
        } else {
            UiCallBody::Parts {
                parts: parts.clone(),
            }
        }
    };
    UiCall {
        id: call.id.clone(),
        name: call.name.clone(),
        subject: call.subject.clone(),
        file: call.file.clone(),
        lines: ui_lines(call.lines),
        status: match call.status {
            ToolStatus::Running => "running",
            ToolStatus::Done => "done",
            ToolStatus::Failed => "failed",
        }
        .to_string(),
        writing: call.writing,
        pictures: call.pictures,
        began: call.began,
        ended: call.ended,
        parts,
        body,
        approval_subject: approval_subject(call, folder),
    }
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

fn step_has_more(step: &Step) -> bool {
    match step {
        Step::Thought { .. } => true,
        Step::Call { call } => {
            !call.writing
                && (!call.parts.is_empty() || call.changes.is_some() || call.pictures.is_some())
        }
    }
}

fn step_id(step: &Step) -> &str {
    match step {
        Step::Thought { id, .. } => id,
        Step::Call { call } => &call.id,
    }
}

fn step_status(step: &Step) -> &'static str {
    match step {
        Step::Thought { status, .. } => match status {
            ThoughtStatus::Running => "running",
            ThoughtStatus::Done => "done",
        },
        Step::Call { call } => match call.status {
            ToolStatus::Running => "running",
            ToolStatus::Done => "done",
            ToolStatus::Failed => "failed",
        },
    }
}

fn ui_step_row(step: &Step, folder: &str, works_since: Option<f64>, language: Language) -> UiStepRow {
    let purpose = steps::purpose_of(step);
    let text = if purpose.is_empty() {
        steps::step_text(step, folder, language)
    } else {
        purpose
    };
    let lines = match step {
        Step::Thought { .. } => None,
        Step::Call { call } => call.lines,
    };
    let elapsed = steps::time_of_steps(std::slice::from_ref(step), works_since);
    let failed = step_status(step) == "failed";
    let detail = match step {
        Step::Thought {
            text: thought_text,
            status,
            ..
        } => {
            let writing = *status == ThoughtStatus::Running;
            UiStepDetail::Thought {
                blocks: md_blocks(thought_text, writing, language),
                writing,
            }
        }
        Step::Call { call } => UiStepDetail::Call(ui_call(call, folder, language)),
    };
    UiStepRow {
        id: step_id(step).to_string(),
        is_thought: step.is_thought(),
        status: step_status(step).to_string(),
        icon: steps::step_icon(step).to_string(),
        text,
        lines: ui_lines(lines),
        failed_label: failed.then(|| catalog::text(language, "chatView.failed")),
        time_ms: elapsed.ms,
        time_since: elapsed.since,
        has_more: step_has_more(step),
        detail,
    }
}

fn ui_steps(
    id: &str,
    steps_list: &[Step],
    status: &str,
    since: Option<f64>,
    folder: &str,
    language: Language,
) -> UiSteps {
    let goes_on = status != "idle";
    let works_since = if status == "busy" {
        Some(since.unwrap_or(0.0))
    } else {
        None
    };
    let only = if steps_list.len() == 1 {
        steps_list.first()
    } else {
        None
    };
    let calls = steps::calls_in(steps_list);
    let done = calls.iter().filter(|call| call.status == ToolStatus::Done).count();
    let failed = calls
        .iter()
        .filter(|call| call.status == ToolStatus::Failed)
        .count();
    let lines = only.and_then(|step| match step {
        Step::Thought { .. } => None,
        Step::Call { call } => call.lines,
    });
    let current = if goes_on {
        steps::current_call(steps_list)
    } else {
        None
    };
    let purpose = if goes_on {
        let relevant: Vec<Step> = match &current {
            Some(call) => vec![Step::Call { call: call.clone() }],
            None => steps_list.to_vec(),
        };
        steps::purposes_of(&relevant).join(&catalog::text(language, "chatView.betweenNames"))
    } else {
        String::new()
    };
    let deeds = if !goes_on && only.is_none() {
        steps::deeds_of(steps_list, folder, language)
    } else {
        Vec::new()
    };
    let elapsed = steps::time_of_steps(steps_list, works_since);
    let summary_text = if goes_on {
        Some(steps::now_text(steps_list, folder, language))
    } else if let Some(only) = only {
        Some(steps::step_text(only, folder, language))
    } else if deeds.is_empty() {
        let time = steps::time_of_steps(steps_list, None).ms;
        Some(if time < 1_000.0 {
            catalog::text(language, "chatView.thought")
        } else {
            catalog::format(
                language,
                "chatView.thoughtFor",
                &[&steps::duration_text(time)],
            )
        })
    } else {
        None
    };
    let label_done = if goes_on && done > 0 && only.is_none() {
        Some(catalog::count(language, "chatView.done", done as f64))
    } else {
        None
    };
    let label_failures = if failed > 0 {
        Some(if only.is_none() {
            catalog::count(language, "chatView.failures", failed as f64)
        } else {
            catalog::text(language, "chatView.failed")
        })
    } else {
        None
    };
    let (only_row, rows) = match only {
        Some(step) => (
            Some(ui_step_row(step, folder, works_since, language)),
            Vec::new(),
        ),
        None => (
            None,
            steps_list
                .iter()
                .map(|step| ui_step_row(step, folder, works_since, language))
                .collect(),
        ),
    };
    UiSteps {
        id: id.to_string(),
        summary: UiStepsSummary {
            summary: summary_text,
            purpose_prefix: (!purpose.is_empty()).then_some(purpose),
            deeds: deeds
                .into_iter()
                .map(|deed| UiDeed {
                    text: deed.text,
                    added: deed.added,
                    removed: deed.removed,
                })
                .collect(),
            icons: steps::step_icons(steps_list)
                .into_iter()
                .map(str::to_string)
                .collect(),
            done_count: done as i64,
            failed_count: failed as i64,
            only_lines: ui_lines(lines),
            goes_on,
            time_ms: elapsed.ms,
            time_since: elapsed.since,
            only: only.is_some(),
            label_done,
            label_failures,
            label_failed: (failed > 0 && only.is_some())
                .then(|| catalog::text(language, "chatView.failed")),
        },
        only: only_row,
        rows,
        show_collapse: only.is_none() && steps_list.len() >= 4,
    }
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

fn ui_mode(mode: &str, language: Language) -> UiMode {
    UiMode {
        id: mode.to_string(),
        name: texts::mode_name(language, mode),
        icon: texts::mode_icon(mode).to_string(),
    }
}

fn ui_asked_question(question: &AskedQuestion, language: Language) -> UiAskedQuestion {
    let first = crate::readers::parts::first_line(&question.question);
    let title = if question.header.is_empty() {
        first.clone()
    } else {
        question.header.clone()
    };
    let show_header = !question.header.is_empty() || first != question.question.trim();
    UiAskedQuestion {
        question: question.question.clone(),
        header: question.header.clone(),
        title,
        blocks: md_blocks(&question.question, false, language),
        show_header,
        options: question
            .options
            .iter()
            .map(|option| {
                let (shown, recommended) = offered(&option.label);
                UiQuestionOption {
                    label: option.label.clone(),
                    shown_label: shown,
                    is_recommended: recommended,
                    description: option.description.clone(),
                    preview: option.preview.as_ref().map(|preview| preview_of(preview)),
                }
            })
            .collect(),
        several: question.several,
        current: question.current.clone(),
    }
}

fn preview_of(preview: &str) -> UiPreview {
    let trimmed = preview.trim();
    if let Some(rest) = trimmed.strip_prefix("```") {
        if let Some(end) = rest.rfind("```") {
            let inner = &rest[..end];
            let (head, body) = match inner.split_once('\n') {
                Some((head, body)) => (head, body),
                None => ("", inner),
            };
            let lang: String = head.chars().take_while(|ch| ch.is_alphanumeric() || *ch == '_').collect();
            let code = body.strip_suffix('\n').unwrap_or(body);
            return UiPreview {
                lang,
                code: code.to_string(),
            };
        }
    }
    UiPreview {
        lang: String::new(),
        code: preview.to_string(),
    }
}

#[allow(clippy::too_many_arguments)]
fn ui_questions_card(
    id: &str,
    questions: &[AskedQuestion],
    answers: Option<&[String]>,
    over: bool,
    passes: bool,
    asking: bool,
    item_id: &str,
    ask_id: Option<i64>,
    answered: bool,
    language: Language,
) -> UiQuestionsCard {
    UiQuestionsCard {
        id: id.to_string(),
        questions: questions
            .iter()
            .map(|question| ui_asked_question(question, language))
            .collect(),
        answers: answers.map(|answers| answers.to_vec()),
        over,
        passes,
        asking,
        item_id: item_id.to_string(),
        ask_id,
        answered,
    }
}

#[allow(clippy::too_many_arguments)]
fn ui_plan_card(
    id: &str,
    text: &str,
    approved: bool,
    mode: Option<&str>,
    version: Option<u32>,
    writing: bool,
    over: bool,
    ask: Option<&UiPlanAsk>,
    language: Language,
) -> UiPlanCard {
    UiPlanCard {
        id: id.to_string(),
        blocks: md_blocks(text, writing, language),
        approved,
        mode_label: mode.map(|mode| texts::mode_name(language, mode)),
        mode_icon: mode.map(|mode| texts::mode_icon(mode).to_string()),
        version,
        writing,
        over,
        ask: ask.cloned(),
    }
}

fn always_label(always: &AlwaysAllowed, folder: &str, language: Language) -> String {
    match always {
        AlwaysAllowed::Edits => catalog::text(language, "chatView.allowEdits"),
        AlwaysAllowed::Files { files } => {
            let these = files
                .iter()
                .map(|file| steps::path_in(folder, file))
                .collect::<Vec<_>>()
                .join(", ");
            catalog::format(language, "chatView.allowInSession", &[&these])
        }
        AlwaysAllowed::These { these, session } => {
            let joined = these.join(", ");
            if *session {
                catalog::format(language, "chatView.allowInSession", &[&joined])
            } else {
                catalog::format(language, "chatView.allowAlways", &[&joined])
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn ui_approval_card(
    ask: &ChatViewAsk,
    calls: &[ToolCall],
    always: Option<&AlwaysAllowed>,
    folder: &str,
    language: Language,
) -> UiApprovalCard {
    UiApprovalCard {
        ask_id: ask.id,
        calls: calls
            .iter()
            .enumerate()
            .map(|(index, call)| UiApprovalCall {
                subject: approval_subject(call, folder),
                agent: if index == 0 {
                    ask.agent.clone()
                } else {
                    None
                },
                call: ui_call(call, folder, language),
            })
            .collect(),
        always_label: always.map(|always| always_label(always, folder, language)),
    }
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

fn ended_text(end: &ChatViewItem, language: Language) -> Option<String> {
    match end {
        ChatViewItem::Ended { took, .. } => Some(catalog::format(
            language,
            "chatView.took",
            &[&steps::duration_text(*took)],
        )),
        ChatViewItem::Stopped { took, .. } => match took {
            None => Some(catalog::text(language, "chatView.stopped")),
            Some(took) => Some(format!(
                "{} · {}",
                catalog::text(language, "chatView.stopped"),
                steps::duration_text(*took)
            )),
        },
        _ => None,
    }
}

fn is_turn_end(item: Option<&ShownItem>) -> Option<&ChatViewItem> {
    match item {
        Some(ShownItem::Item(item @ ChatViewItem::Ended { .. }))
        | Some(ShownItem::Item(item @ ChatViewItem::Stopped { .. })) => Some(item),
        _ => None,
    }
}

fn ui_activity(
    content: &ChatViewContent,
    latest: Option<&ShownItem>,
    ending: Option<&ChatViewItem>,
    folder: &str,
    tool: ToolId,
    language: Language,
) -> UiActivity {
    let is_question = |ask: &ChatViewAsk| {
        matches!(
            crate::readers::ask_card_of(tool, ask),
            Some(AskCard::Questions { .. })
        )
    };
    let doing = steps::doing_of(content, latest, folder, &is_question);
    let wrote = steps::ends_in_words(content, latest);
    let goes_on = content.status == ChatViewStatus::Busy;
    let known = content.worked.is_some() && (!goes_on || content.since.is_some());
    let Some(doing) = doing else {
        return match ending.and_then(|end| ended_text(end, language)) {
            Some(text) => UiActivity::Ended { text },
            None => UiActivity::None,
        };
    };
    let (is, count): (&str, usize) = match doing {
        Doing::Working => ("working", 0),
        Doing::Calling => ("calling", 0),
        Doing::Thinking => ("thinking", 0),
        Doing::Writing => ("writing", 0),
        Doing::Searching => ("searching", 0),
        Doing::Compacting => ("compacting", 0),
        Doing::AwaitsApproval => ("awaitsApproval", 0),
        Doing::AwaitsAnswer => ("awaitsAnswer", 0),
        Doing::AwaitsTasks => ("awaitsTasks", 0),
        Doing::Counted { is, count } => match is {
            DoingKind::Running => ("running", count),
            DoingKind::Reading => ("reading", count),
            DoingKind::Editing => ("editing", count),
            DoingKind::Fetching => ("fetching", count),
        },
    };
    let says = if is == "calling" { "working" } else { is };
    let status_text = match is {
        "running" | "reading" | "editing" | "fetching" => {
            catalog::count(language, &format!("chatView.now.{is}"), count as f64)
        }
        _ => catalog::text(language, &format!("chatView.now.{says}")),
    };
    let is_theirs = is == "awaitsAnswer" || is == "awaitsApproval";
    let quiet = wrote && says == "working";
    let text = if quiet {
        catalog::text(language, "chatView.now.working")
    } else {
        status_text
    };
    let (time_ms, time_since) = if known {
        (
            content.worked.unwrap_or(0.0),
            if goes_on { content.since } else { None },
        )
    } else {
        (0.0, None)
    };
    UiActivity::Doing {
        spinner: !is_theirs,
        waiting: is_theirs,
        text,
        known,
        time_ms,
        time_since,
    }
}

// ---------------------------------------------------------------------------
// Conversation entries
// ---------------------------------------------------------------------------

struct PlanInfo {
    ask: ChatViewAsk,
    modes: Vec<String>,
    stops: bool,
    takes_words: bool,
}

fn plans_and_questions(
    content: &ChatViewContent,
    tool: ToolId,
) -> (Option<PlanInfo>, Option<(ChatViewAsk, Vec<AskedQuestion>)>) {
    let Some(asked) = crate::readers::first_ask(tool, &content.asks) else {
        return (None, None);
    };
    match asked.card {
        AskCard::Plan {
            modes,
            stops,
            takes_words,
            ..
        } => (
            Some(PlanInfo {
                ask: asked.ask,
                modes,
                stops,
                takes_words,
            }),
            None,
        ),
        AskCard::Questions { questions, passes } => {
            if passes {
                (None, None)
            } else {
                (None, Some((asked.ask, questions)))
            }
        }
        AskCard::Approval { .. } => (None, None),
    }
}

fn versions_of(items: &[ChatViewItem]) -> HashMap<String, u32> {
    let mut versions = HashMap::new();
    let mut count = 0u32;
    for item in items {
        if let ChatViewItem::Plan {
            id,
            text,
            approved,
            ..
        } = item
        {
            if text.is_empty() {
                continue;
            }
            count += 1;
            if count > 1 {
                versions.insert(id.clone(), count);
            }
            if *approved {
                count = 0;
            }
        }
    }
    versions
}

struct ConversationContext<'a> {
    session_id: &'a str,
    chat: &'a MobileChatView,
    content: &'a ChatViewContent,
    tool: ToolId,
    folder: &'a str,
    language: Language,
    drafts: &'a HashMap<String, String>,
}

struct QuestionState {
    item: String,
    ask_id: i64,
    answered: bool,
}

struct ItemOptions<'a> {
    is_over: bool,
    status: &'a str,
    goes_on: bool,
    versions: &'a HashMap<String, u32>,
    plan_id: Option<&'a str>,
    plan_ask: Option<&'a UiPlanAsk>,
    plan_answered: bool,
    questions: Option<&'a QuestionState>,
}

fn question_card_entry(
    id: &str,
    questions: &[AskedQuestion],
    answers: Option<&[String]>,
    over: bool,
    passes: bool,
    state: Option<&QuestionState>,
    language: Language,
) -> UiEntry {
    let asking = state.is_some_and(|state| state.item == id && !state.answered);
    let ask_id = state.map(|state| state.ask_id);
    let answered = state.is_some_and(|state| state.answered);
    UiEntry::Questions(ui_questions_card(
        id,
        questions,
        answers,
        over,
        passes,
        asking,
        id,
        ask_id,
        answered,
        language,
    ))
}

fn render_shown_item(item: &ShownItem, options: &ItemOptions<'_>, context: &ConversationContext<'_>) -> UiEntry {
    let language = context.language;
    match item {
        ShownItem::Steps(steps_item) => {
            let status = if options.status == "idle" {
                "idle"
            } else {
                options.status
            };
            let ui = ui_steps(
                &steps_item.id,
                &steps_item.steps,
                status,
                context.content.since,
                context.folder,
                language,
            );
            UiEntry::Steps {
                steps: ui,
                status: status.to_string(),
            }
        }
        ShownItem::Item(item) => render_item(item, options, context),
    }
}

fn render_item(item: &ChatViewItem, options: &ItemOptions<'_>, context: &ConversationContext<'_>) -> UiEntry {
    let language = context.language;
    match item {
        ChatViewItem::Message {
            id, text, ..
        } => {
            let (_, pictures) = crate::chat::pictures::pictures_of(text);
            UiEntry::Message {
                id: id.clone(),
                text: text.clone(),
                pictures,
                sending: false,
            }
        }
        ChatViewItem::Prose { id, text } => UiEntry::Prose {
            id: id.clone(),
            blocks: md_blocks(text, false, language),
        },
        ChatViewItem::Plan {
            id,
            text,
            approved,
            writing,
            mode,
        } => {
            let ask = match (options.plan_ask, options.plan_id) {
                (Some(ask), Some(plan_id)) if !options.plan_answered && plan_id == id => Some(ask),
                _ => None,
            };
            UiEntry::Plan(ui_plan_card(
                id,
                text,
                *approved,
                mode.as_deref(),
                options.versions.get(id).copied(),
                writing.unwrap_or(false),
                options.is_over,
                ask,
                language,
            ))
        }
        ChatViewItem::Questions {
            id,
            questions,
            answers,
        } => question_card_entry(
            id,
            questions,
            answers.as_deref(),
            options.is_over || !options.goes_on,
            false,
            options.questions,
            language,
        ),
        ChatViewItem::Output { id, text } => UiEntry::Output {
            id: id.clone(),
            text: text.clone(),
        },
        ChatViewItem::Note { id, text } => UiEntry::Note {
            id: id.clone(),
            text: text.clone(),
        },
        ChatViewItem::Background {
            id,
            state,
            call,
            text,
        } => {
            let state_str = match state {
                BackgroundState::Done => "done",
                BackgroundState::Failed => "failed",
                BackgroundState::Stopped => "stopped",
                BackgroundState::Running => "running",
            };
            let state_label = catalog::text(language, &format!("chatView.background.{state_str}"));
            let (shown, is_agent) = match call {
                None => (text.split_whitespace().collect::<Vec<_>>().join(" "), false),
                Some(call) => {
                    let words = steps::call_words(call, context.folder);
                    (words.what, words.verb == Some(steps::Verb::Agent))
                }
            };
            UiEntry::Background {
                id: id.clone(),
                state: state_str.to_string(),
                state_label,
                text: shown,
                is_agent,
                mono: call.is_none(),
                failed: *state == BackgroundState::Failed,
            }
        }
        ChatViewItem::Notice {
            id,
            level,
            text,
            detail,
        } => UiEntry::Notice {
            id: id.clone(),
            level: match level {
                NoticeLevel::Warning => "warning",
                NoticeLevel::Error => "error",
            }
            .to_string(),
            text: text.clone(),
            detail: detail.clone(),
        },
        ChatViewItem::Ended { id, .. } => UiEntry::Ended {
            id: id.clone(),
            text: ended_text(item, language).unwrap_or_default(),
        },
        ChatViewItem::Stopped { id, .. } => UiEntry::Stopped {
            id: id.clone(),
            text: ended_text(item, language).unwrap_or_default(),
        },
        ChatViewItem::Compacted { id, summary } => UiEntry::Compacted {
            id: id.clone(),
            blocks: (!summary.is_empty()).then(|| md_blocks(summary, false, language)),
        },
        ChatViewItem::Thought { .. } | ChatViewItem::Calls { .. } => UiEntry::Note {
            id: item.id().to_string(),
            text: String::new(),
        },
    }
}

fn item_kind_is_message(item: &ShownItem) -> bool {
    matches!(item, ShownItem::Item(ChatViewItem::Message { .. }))
}

fn last_message_index(items: &[ShownItem]) -> isize {
    items
        .iter()
        .rposition(item_kind_is_message)
        .map(|index| index as isize)
        .unwrap_or(-1)
}

fn render_listed(
    listed: &[ShownItem],
    options: &ItemOptions<'_>,
    context: &ConversationContext<'_>,
    entries: &mut Vec<UiEntry>,
) {
    let sends = !context.chat.sending.is_empty();
    let last_message = last_message_index(listed);
    for (index, item) in listed.iter().enumerate() {
        let is_over = (index as isize)
            < (if sends {
                listed.len() as isize
            } else {
                last_message
            });
        let status = if index + 1 == listed.len() {
            options.status
        } else {
            "idle"
        };
        let entry_options = ItemOptions {
            is_over,
            status,
            goes_on: options.goes_on,
            versions: options.versions,
            plan_id: options.plan_id,
            plan_ask: options.plan_ask,
            plan_answered: options.plan_answered,
            questions: options.questions,
        };
        let entry = render_shown_item(item, &entry_options, context);
        // A background row with nothing to say shows nothing, as on the desktop.
        if matches!(&entry, UiEntry::Background { text, .. } if text.is_empty()) {
            continue;
        }
        entries.push(entry);
    }
}

fn chat_entries(
    context: &ConversationContext<'_>,
    entries: &mut Vec<UiEntry>,
) -> (Option<ShownItem>, Option<ChatViewItem>) {
    let content = context.content;
    let tool = context.tool;
    let language = context.language;
    let is_busy = content.status != ChatViewStatus::Idle;
    let rows = content.rows.clone().unwrap_or_default();
    let items = crate::readers::items_of_tool(tool, &rows, is_busy);
    let shown = steps::with_steps(&[], &items);
    let versions = versions_of(&items);
    let ending_owned = if !is_busy && context.chat.sending.is_empty() {
        is_turn_end(shown.last()).cloned()
    } else {
        None
    };
    let is_answering = content.answer.is_some();
    let written = crate::readers::written_items(tool, &content.calls);
    let thinks_base: Vec<ShownItem> = if ending_owned.is_some() {
        shown[..shown.len().saturating_sub(1)].to_vec()
    } else {
        shown.clone()
    };
    let thought_items = crate::readers::thought_items(&content.thought);
    let thinks = steps::with_steps(&thinks_base, &thought_items);
    let (before, after) = if is_answering {
        (thinks.clone(), steps::with_steps(&[], &written))
    } else {
        (steps::with_steps(&thinks, &written), Vec::new())
    };
    let at_steps = if content.turn.is_none() || content.compacting {
        "idle"
    } else {
        match content.status {
            ChatViewStatus::Idle => "idle",
            ChatViewStatus::Busy => "busy",
            ChatViewStatus::Waiting => "waiting",
        }
    };
    let (plan, questions) = plans_and_questions(content, tool);
    let plan_id: Option<String> = plan.as_ref().map(|plan| {
        let latest_plan = before.iter().chain(after.iter()).rev().find(|item| {
            matches!(
                item,
                ShownItem::Item(ChatViewItem::Plan { .. })
                    | ShownItem::Item(ChatViewItem::Message { .. })
            )
        });
        let is_in_it = plan.ask.agent.is_none()
            && matches!(
                latest_plan,
                Some(ShownItem::Item(ChatViewItem::Plan { approved: false, .. }))
            );
        if is_in_it {
            latest_plan
                .map(|item| match item {
                    ShownItem::Item(item) => item.id().to_string(),
                    ShownItem::Steps(steps) => steps.id.clone(),
                })
                .unwrap_or_default()
        } else {
            format!("plan:{}", plan.ask.id)
        }
    });
    let plan_answered = plan
        .as_ref()
        .is_some_and(|plan| context.chat.answered.as_ref().is_some_and(|answered| answered.ask == plan.ask.id));
    let plan_modes: Vec<String> = match (&plan, &content.offered) {
        (_, offered) if !offered.is_empty() => offered.clone(),
        (Some(plan), _) => plan.modes.clone(),
        (None, _) => Vec::new(),
    };
    let plan_draft_key = plan_draft_key(context.session_id);
    let plan_ask: Option<UiPlanAsk> = plan.as_ref().map(|plan| UiPlanAsk {
        ask_id: plan.ask.id,
        modes: plan_modes
            .iter()
            .map(|mode| ui_mode(mode, language))
            .collect(),
        stops: plan.stops,
        takes_words: plan.takes_words,
        draft: context
            .drafts
            .get(&plan_draft_key)
            .cloned()
            .unwrap_or_default(),
        draft_key: plan_draft_key.clone(),
    });
    let kept_as: Option<String> = questions.as_ref().and_then(|(_, questions_list)| {
        let open: Vec<ChatViewItem> = before
            .iter()
            .chain(after.iter())
            .filter_map(|item| match item {
                ShownItem::Item(item @ ChatViewItem::Questions { answers: None, .. }) => {
                    Some(item.clone())
                }
                _ => None,
            })
            .collect();
        crate::readers::kept_questions(&open, questions_list)
    });
    let question_state: Option<QuestionState> = questions.as_ref().map(|(ask, _)| QuestionState {
        item: kept_as
            .clone()
            .unwrap_or_else(|| crate::readers::asked_id(ask)),
        ask_id: ask.id,
        answered: context
            .chat
            .answered
            .as_ref()
            .is_some_and(|answered| answered.ask == ask.id),
    });
    let asks_answered = plan_answered
        || question_state
            .as_ref()
            .is_some_and(|state| state.answered)
        || context
            .chat
            .answered
            .as_ref()
            .is_some_and(|answered| content.asks.iter().any(|ask| ask.id == answered.ask));
    let mut listed: Vec<ShownItem> = before.clone();
    let mut listed_after: Vec<ShownItem> = after.clone();
    if let Some((ask, questions_list)) = &questions {
        if kept_as.is_none() {
            let item = ChatViewItem::Questions {
                id: crate::readers::asked_id(ask),
                questions: questions_list.clone(),
                answers: None,
            };
            if is_answering {
                listed_after.push(ShownItem::Item(item));
            } else {
                listed.push(ShownItem::Item(item));
            }
        }
    }
    let render_status = if is_answering { "idle" } else { at_steps };
    let listed_options = ItemOptions {
        is_over: false,
        status: render_status,
        goes_on: is_busy,
        versions: &versions,
        plan_id: plan_id.as_deref(),
        plan_ask: plan_ask.as_ref(),
        plan_answered,
        questions: question_state.as_ref(),
    };
    render_listed(&listed, &listed_options, context, entries);
    if let Some(answer) = &content.answer {
        entries.push(UiEntry::Markdown {
            id: answer.id.to_string(),
            blocks: md_blocks(&answer.text, true, language),
        });
    }
    render_listed(&listed_after, &listed_options, context, entries);
    let sends = !context.chat.sending.is_empty();
    // A plan not in the conversation (a subagent's) comes at its end.
    let latest_is_unapproved_plan = matches!(
        before
            .iter()
            .chain(after.iter())
            .rev()
            .find(|item| matches!(
                item,
                ShownItem::Item(ChatViewItem::Plan { .. })
                    | ShownItem::Item(ChatViewItem::Message { .. })
            )),
        Some(ShownItem::Item(ChatViewItem::Plan { approved: false, .. }))
    );
    let is_in_it = plan.as_ref().is_some_and(|plan| plan.ask.agent.is_none()) && latest_is_unapproved_plan;
    if let Some(plan) = &plan {
        let plan_text = match &crate::readers::ask_card_of(tool, &plan.ask) {
            Some(AskCard::Plan { plan: Some(text), .. }) => text.clone(),
            _ => String::new(),
        };
        if plan_ask.is_some()
            && !plan_answered
            && !is_in_it
            && !plan_text.is_empty()
        {
            entries.push(UiEntry::Plan(ui_plan_card(
                plan_id.as_deref().unwrap_or("plan"),
                &plan_text,
                false,
                None,
                None,
                false,
                sends,
                plan_ask.as_ref(),
                language,
            )));
        }
    }
    // A plain approval or questions ask that is not shown as a card above.
    let asked = crate::readers::first_ask(tool, &content.asks);
    let aside = if plan.is_none() && questions.is_none() {
        asked.filter(|asked| {
            context
                .chat
                .answered
                .as_ref()
                .is_none_or(|answered| answered.ask != asked.ask.id)
        })
    } else {
        None
    };
    if let Some(asked) = &aside {
        match &asked.card {
            AskCard::Approval { calls, always } => {
                entries.push(UiEntry::Approval(ui_approval_card(
                    &asked.ask,
                    calls,
                    always.as_ref(),
                    context.folder,
                    language,
                )));
            }
            AskCard::Questions {
                questions: questions_list,
                ..
            } => {
                let item_id = crate::readers::asked_id(&asked.ask);
                entries.push(UiEntry::Questions(ui_questions_card(
                    &item_id,
                    questions_list,
                    None,
                    false,
                    true,
                    true,
                    &item_id,
                    Some(asked.ask.id),
                    false,
                    language,
                )));
            }
            AskCard::Plan { .. } => {}
        }
    }
    let _ = asks_answered;
    // Messages still being sent, not waiting for the agent to finish something.
    for sending in context.chat.sending.iter().filter(|message| !message.waits) {
        let (_, pictures) = crate::chat::pictures::pictures_of(&sending.text);
        entries.push(UiEntry::Message {
            id: format!("sending:{}", sending.id),
            text: sending.text.clone(),
            pictures,
            sending: true,
        });
    }
    (shown.last().cloned(), ending_owned)
}

// ---------------------------------------------------------------------------
// Chat snapshot
// ---------------------------------------------------------------------------

fn composer_of(
    view: &ComputerView,
    session_id: &str,
    tool: ToolId,
    chat: &MobileChatView,
    content: &ChatViewContent,
    language: Language,
    known_commands: &[ChatViewCommand],
) -> UiComposer {
    let rows: Vec<ChatViewRow> = content
        .rows
        .iter()
        .flatten()
        .filter(|row| row.role == RowRole::Notice)
        .cloned()
        .collect();
    let notices = crate::chat::events::unsaid_notices(&content.now, &rows)
        .into_iter()
        .map(|notice| UiNotice {
            level: match notice.level {
                NoticeLevel::Warning => "warning",
                NoticeLevel::Error => "error",
            }
            .to_string(),
            text: notice.text,
            detail: notice.detail,
        })
        .collect();
    let waiting = waiting_messages(chat)
        .into_iter()
        .map(|message| {
            let (shown, _) = crate::chat::pictures::pictures_of(&message.text);
            UiWaitingMessage {
                text: message.text,
                shown_text: shown,
                can_go: message.can_go,
            }
        })
        .collect();
    let draft = view.drafts.get(session_id).cloned().unwrap_or_default();
    let (mode, modes) = match &content.settings {
        None => (None, Vec::new()),
        Some(settings) => {
            let active = settings
                .mode
                .clone()
                .or_else(|| settings.modes.first().cloned());
            (
                active.map(|mode| ui_mode(&mode, language)),
                settings
                    .modes
                    .iter()
                    .map(|mode| ui_mode(mode, language))
                    .collect(),
            )
        }
    };
    let command_prefix = draft.strip_prefix('/').and_then(|rest| {
        if rest.chars().any(char::is_whitespace) {
            None
        } else {
            Some(rest.to_string())
        }
    });
    let takes_all_commands = crate::readers::reader_meta(tool)
        .map(|meta| meta.takes_all_commands)
        .unwrap_or(false);
    let commands = match &command_prefix {
        Some(prefix) => {
            matching_commands(known_commands, prefix, takes_all_commands)
                .into_iter()
                .map(|command| UiCommand {
                    name: command.name,
                    description: command.description,
                })
                .collect()
        }
        None => Vec::new(),
    };
    UiComposer {
        notices,
        waiting,
        draft,
        mode,
        modes,
        can_stop: content.turn.is_some(),
        connected: view.link == LinkState::Connected,
        commands,
        takes_all_commands,
        command_prefix,
    }
}

pub fn chat_snapshot(
    core: &EngineCore,
    computer_id: &str,
    session_id: &str,
) -> Option<ChatSnapshot> {
    let view = core.view_clone(computer_id)?;
    let session = view.sessions.get(session_id)?.clone();
    let language = core.language();
    let chat = view.chat_views.get(session_id).cloned().unwrap_or_default();
    let content = chat.content.clone();
    let tool = chat.tool;
    let supported = session.info.tool_id == ToolId::Claude
        || (session.info.tool_id != ToolId::Shell && session.info.chat_view == Some(true));
    let folder = session
        .info
        .worktree_path
        .clone()
        .unwrap_or_else(|| session.info.project_root.clone());
    let ended = session.info.status == SessionStatus::Exited && session.info.exit.is_some();
    let began: Vec<UiNotice> = if content.rows.is_some() && !content.earlier {
        content
            .began
            .iter()
            .map(|notice| UiNotice {
                level: match notice.level {
                    NoticeLevel::Warning => "warning",
                    NoticeLevel::Error => "error",
                }
                .to_string(),
                text: notice.text.clone(),
                detail: notice.detail.clone(),
            })
            .collect()
    } else {
        Vec::new()
    };
    let commands = core
        .commands_cache(computer_id, session_id)
        .unwrap_or_default();
    let mut entries: Vec<UiEntry> = Vec::new();
    let (activity, asks_kind) = match tool {
        Some(tool) => {
            let context = ConversationContext {
                session_id,
                chat: &chat,
                content: &content,
                tool,
                folder: &folder,
                language,
                drafts: &view.drafts,
            };
            let (latest, ending) = chat_entries(&context, &mut entries);
            let activity = ui_activity(
                &content,
                latest.as_ref(),
                ending.as_ref(),
                &folder,
                tool,
                language,
            );
            let awaits_text = if content.status == ChatViewStatus::Waiting
                || !content.asks.is_empty()
            {
                let pending = crate::readers::first_ask(tool, &content.asks);
                Some(match pending.map(|asked| asked.card) {
                    Some(AskCard::Questions { .. }) => {
                        catalog::text(language, "chatView.now.awaitsAnswer")
                    }
                    _ => catalog::text(language, "chatView.now.awaitsApproval"),
                })
            } else {
                None
            };
            (activity, awaits_text)
        }
        None => (UiActivity::None, None),
    };
    let waits_elsewhere = tool.is_some()
        && content.status == ChatViewStatus::Waiting
        && content.asks.is_empty();
    let waits_text = if waits_elsewhere {
        tool.map(|tool| {
            catalog::format(
                language,
                "phone.waitsOnComputer",
                &[tool.label(), &view.name],
            )
        })
    } else {
        None
    };
    let composer = match tool {
        Some(tool) if !ended => Some(composer_of(
            &view, session_id, tool, &chat, &content, language, &commands,
        )),
        _ => None,
    };
    Some(ChatSnapshot {
        computer_id: computer_id.to_string(),
        session_id: session_id.to_string(),
        computer_name: view.name.clone(),
        tool_id: session.info.tool_id.as_str().to_string(),
        tool: tool.map(|tool| tool.as_str().to_string()),
        chat_supported: view.chat_supported,
        supported,
        session_exited: session.info.status == SessionStatus::Exited,
        folder,
        has_rows: content.rows.is_some(),
        earlier: content.earlier,
        has_earlier: has_earlier(&chat),
        status: match content.status {
            ChatViewStatus::Busy => "busy",
            ChatViewStatus::Waiting => "waiting",
            ChatViewStatus::Idle => "idle",
        }
        .to_string(),
        began,
        entries,
        activity,
        awaits_text: asks_kind,
        waits_elsewhere,
        waits_text,
        composer,
    })
}

// ---------------------------------------------------------------------------
// Other snapshots
// ---------------------------------------------------------------------------

fn paired_computer_view(core: &EngineCore, computer: &super::paired::PairedComputer) -> UiPairedComputer {
    let name = core
        .view_clone(&computer.id)
        .map(|view| view.name)
        .unwrap_or_else(|| computer.name.clone());
    let address = match computer.hosts.first() {
        Some(host) => format_address(
            &RemoteAddress {
                host: host.clone(),
                port: computer.port,
            },
            DEFAULT_REMOTE_PORT,
        ),
        None => String::new(),
    };
    UiPairedComputer {
        id: computer.id.clone(),
        name,
        hosts: computer.hosts.clone(),
        port: computer.port,
        relay: computer.relay.as_ref().map(|relay| UiRelay {
            host: relay.host.clone(),
            port: relay.port,
        }),
        address,
    }
}

pub fn app_snapshot(core: &EngineCore) -> AppSnapshot {
    let paired = core.paired_clone();
    let computers: Vec<UiPairedComputer> = paired
        .iter()
        .map(|computer| paired_computer_view(core, computer))
        .collect();
    AppSnapshot {
        active_computer: computers.first().cloned(),
        computers,
        language: core.language().tag().to_string(),
    }
}

pub fn home_snapshot(core: &EngineCore, computer_id: &str) -> Option<HomeSnapshot> {
    let view = core.view_clone(computer_id)?;
    let language = core.language();
    let paired = core.computer(computer_id);
    let repair_address = paired
        .as_ref()
        .map(|computer| {
            computer
                .hosts
                .first()
                .map(|host| {
                    format_address(
                        &RemoteAddress {
                            host: host.clone(),
                            port: computer.port,
                        },
                        DEFAULT_REMOTE_PORT,
                    )
                })
                .unwrap_or_default()
        })
        .unwrap_or_default();
    let needs_you: Vec<UiNeedsYouRow> = needing_you(&view)
        .into_iter()
        .map(|session| UiNeedsYouRow {
            session_id: session.info.id.clone(),
            name: name_of(&view, &session, language),
            where_text: where_of(&view, &session),
            tool_id: session.info.tool_id.as_str().to_string(),
            state: state_of(&view, &session).as_str().to_string(),
        })
        .collect();
    let mut places: Vec<UiPlaceRow> = Vec::new();
    for entry in project_places(&view) {
        for place in entry.places {
            let open = open_sessions_in(&view, &place);
            let closed = closed_sessions_in(&view, &place);
            let has_sessions = !open.is_empty() || !closed.is_empty();
            let states: Vec<SessionState> = open
                .iter()
                .map(|session| state_of(&view, session))
                .collect();
            let summary_state = sessions_summary(&states, language).map(|(state, _)| state.as_str().to_string());
            let (chips, more_chips, lead) = if open.len() > 1 {
                let chips: Vec<UiSessionChip> = open
                    .iter()
                    .take(6)
                    .map(|session| UiSessionChip {
                        tool_id: session.info.tool_id.as_str().to_string(),
                        state: state_of(&view, session).as_str().to_string(),
                    })
                    .collect();
                let more = (open.len() as i64 - 6).max(0);
                (chips, more, None)
            } else {
                let lead = if let Some(only) = open.first() {
                    Some(UiSessionLead {
                        tool_id: only.info.tool_id.as_str().to_string(),
                        name: name_of(&view, only, language),
                    })
                } else {
                    closed.first().map(|saved| UiSessionLead {
                        tool_id: saved.tool_id.as_str().to_string(),
                        name: saved_session_name(saved, language),
                    })
                };
                (Vec::new(), 0, lead)
            };
            places.push(UiPlaceRow {
                key: place.key.clone(),
                root: place.root.clone(),
                path: place.path.clone(),
                name: place.name.clone(),
                branch: place.branch.clone(),
                missing: place.missing,
                own: place.path.is_none(),
                has_sessions,
                summary_state,
                chips,
                more_chips,
                lead,
            });
        }
    }
    let connected = view.link == LinkState::Connected;
    let old_hoot = connected && view.chat_supported == Some(false);
    let show_projects_label = !needs_you.is_empty();
    Some(HomeSnapshot {
        computer_id: computer_id.to_string(),
        link: view.link.as_str().to_string(),
        link_text: if connected {
            None
        } else {
            Some(texts::link_text(language, view.link))
        },
        needs_pair: view.link == LinkState::Unpaired,
        repair_address,
        old_hoot,
        old_hoot_text: old_hoot.then(|| {
            catalog::format(language, "phone.updateHootOn", &[&view.name])
        }),
        needs_you,
        name: view.name.clone(),
        places,
        show_projects_label,
    })
}

pub fn new_session_snapshot(core: &EngineCore, computer_id: &str) -> Option<NewSessionSnapshot> {
    let view = core.view_clone(computer_id)?;
    let language = core.language();
    let loading = view.agents.is_none();
    let mut agents: Vec<UiAgent> = view
        .agents
        .clone()
        .unwrap_or_default()
        .into_iter()
        .map(|agent| UiAgent {
            id: agent.id.clone(),
            title: agent.title(),
            harness: agent.harness.as_str().to_string(),
            is_default: agent.is_default,
        })
        .collect();
    agents.sort_by_key(|agent| !agent.is_default);
    Some(NewSessionSnapshot {
        loading,
        agents,
        computer_name: view.name.clone(),
        empty_text: catalog::format(language, "phone.setUpAgentOn", &[&view.name]),
    })
}

pub fn session_header_snapshot(
    core: &EngineCore,
    computer_id: &str,
    session_id: &str,
) -> Option<SessionHeaderSnapshot> {
    let view = core.view_clone(computer_id)?;
    let session = view.sessions.get(session_id)?.clone();
    let language = core.language();
    let place: Option<Place> = place_of(&view, &session);
    let session_title = name_of(&view, &session, language);
    let connected = view.link == LinkState::Connected;
    let open_sessions: Vec<super::view::SessionView> = match &place {
        Some(place) => open_sessions_in(&view, place),
        None => vec![session.clone()],
    };
    let open_tabs: Vec<UiSessionTab> = open_sessions
        .iter()
        .map(|sibling| UiSessionTab {
            id: sibling.info.id.clone(),
            tool_id: sibling.info.tool_id.as_str().to_string(),
            name: name_of(&view, sibling, language),
            state: Some(state_of(&view, sibling).as_str().to_string()),
            active: sibling.info.id == session.info.id,
        })
        .collect();
    let closed_tabs: Vec<UiSessionTab> = match &place {
        Some(place) => closed_sessions_in(&view, place)
            .into_iter()
            .map(|saved| UiSessionTab {
                id: saved.id.clone(),
                tool_id: saved.tool_id.as_str().to_string(),
                name: saved_session_name(&saved, language),
                state: None,
                active: false,
            })
            .collect(),
        None => Vec::new(),
    };
    let saved = session
        .info
        .saved_session_id
        .as_ref()
        .and_then(|saved_id| {
            view.saved_sessions
                .iter()
                .find(|candidate| &candidate.id == saved_id)
        });
    let ended = match (&session.info.exit, session.info.status) {
        (Some(exit), SessionStatus::Exited) => Some(UiEndedBar {
            text: describe_exit(exit, language),
            abnormal: exit.abnormal,
            resumable: saved.is_some() && !exit.is_normal(),
            connected,
            saved_session_id: session.info.saved_session_id.clone(),
        }),
        _ => None,
    };
    let (title_name, branch, has_place) = match &place {
        Some(place) => (place.name.clone(), place.branch.clone(), true),
        None => (session_title.clone(), String::new(), false),
    };
    Some(SessionHeaderSnapshot {
        computer_id: computer_id.to_string(),
        session_id: session_id.to_string(),
        session_name: session_title,
        title_name,
        branch,
        has_place,
        open_tabs,
        closed_tabs,
        can_add_tab: connected && place.as_ref().is_some_and(|place| !place.missing),
        ended,
        siblings: match place {
            Some(_) => open_sessions
                .iter()
                .map(|sibling| sibling.info.id.clone())
                .collect(),
            None => Vec::new(),
        },
        connected,
        missing: place.as_ref().is_some_and(|place| place.missing),
        place_root: place.as_ref().map(|place| place.root.clone()),
        worktree_path: place.as_ref().and_then(|place| place.path.clone()),
    })
}

