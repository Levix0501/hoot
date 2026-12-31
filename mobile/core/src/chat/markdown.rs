//! Markdown parsed once into a typed AST for the native UIs: GFM tables,
//! strikethrough and task lists, GitHub callouts, and unclosed code fences
//! while an agent is still writing.

use std::ops::Range;
use std::sync::OnceLock;

use pulldown_cmark::{CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use regex::Regex;

use crate::i18n::catalog;
use crate::i18n::languages::Language;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CalloutKind {
    Note,
    Tip,
    Important,
    Warning,
    Caution,
}

impl CalloutKind {
    fn key(self) -> &'static str {
        match self {
            CalloutKind::Note => "chatView.callouts.note",
            CalloutKind::Tip => "chatView.callouts.tip",
            CalloutKind::Important => "chatView.callouts.important",
            CalloutKind::Warning => "chatView.callouts.warning",
            CalloutKind::Caution => "chatView.callouts.caution",
        }
    }

    fn label(self, language: Language) -> String {
        catalog::text(language, self.key())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TableAlign {
    None,
    Left,
    Center,
    Right,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MdListItem {
    pub task_checked: Option<bool>,
    pub blocks: Vec<MdBlock>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum MdInline {
    Text { text: String },
    Strong { children: Vec<MdInline> },
    Emphasis { children: Vec<MdInline> },
    Strikethrough { children: Vec<MdInline> },
    Code { text: String },
    Link { href: String, children: Vec<MdInline> },
    Image { alt: String, href: String },
    LineBreak,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum MdBlock {
    Heading { level: u8, inlines: Vec<MdInline> },
    Paragraph { inlines: Vec<MdInline> },
    CodeBlock { language: String, text: String },
    Blockquote { blocks: Vec<MdBlock> },
    Callout { kind: CalloutKind, label: String, blocks: Vec<MdBlock> },
    ListBlock { ordered: bool, start: u64, items: Vec<MdListItem> },
    Table {
        alignments: Vec<TableAlign>,
        headers: Vec<Vec<MdInline>>,
        rows: Vec<Vec<Vec<MdInline>>>,
    },
    ThematicBreak,
    Html { text: String },
}

fn fence_regex() -> &'static Regex {
    static FENCES: OnceLock<Regex> = OnceLock::new();
    FENCES.get_or_init(|| Regex::new(r"(?m)^[ \t]*```").expect("valid regex"))
}

/// Balances an unclosed code fence while the agent is still writing it.
fn close_fence(text: &str) -> String {
    let fences = fence_regex().find_iter(text).count();
    if fences % 2 == 1 {
        format!("{text}\n```")
    } else {
        text.to_string()
    }
}

fn callout_regex() -> &'static Regex {
    static CALLOUT: OnceLock<Regex> = OnceLock::new();
    CALLOUT.get_or_init(|| {
        Regex::new(r"(?i)^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][^\n]*(?:\n|$)")
            .expect("valid regex")
    })
}

fn callout_kind(name: &str) -> Option<CalloutKind> {
    match name.to_ascii_lowercase().as_str() {
        "note" => Some(CalloutKind::Note),
        "tip" => Some(CalloutKind::Tip),
        "important" => Some(CalloutKind::Important),
        "warning" => Some(CalloutKind::Warning),
        "caution" => Some(CalloutKind::Caution),
        _ => None,
    }
}

fn heading_level(level: HeadingLevel) -> u8 {
    match level {
        HeadingLevel::H1 => 1,
        HeadingLevel::H2 => 2,
        HeadingLevel::H3 => 3,
        HeadingLevel::H4 => 4,
        HeadingLevel::H5 => 5,
        HeadingLevel::H6 => 6,
    }
}

fn alignment_of(align: pulldown_cmark::Alignment) -> TableAlign {
    match align {
        pulldown_cmark::Alignment::None => TableAlign::None,
        pulldown_cmark::Alignment::Left => TableAlign::Left,
        pulldown_cmark::Alignment::Center => TableAlign::Center,
        pulldown_cmark::Alignment::Right => TableAlign::Right,
    }
}

/// Only http and https URLs that parse are opened; anything else is dropped.
fn safe_url(href: &str) -> Option<String> {
    let parsed = url::Url::parse(href).ok()?;
    match parsed.scheme() {
        "http" | "https" => Some(href.to_string()),
        _ => None,
    }
}

fn push_text(out: &mut Vec<MdInline>, text: &str) {
    if text.is_empty() {
        return;
    }
    if let Some(MdInline::Text { text: last }) = out.last_mut() {
        last.push_str(text);
    } else {
        out.push(MdInline::Text {
            text: text.to_string(),
        });
    }
}

fn push_inline(out: &mut Vec<MdInline>, inline: MdInline) {
    match inline {
        MdInline::Text { text } => push_text(out, &text),
        other => out.push(other),
    }
}

/// The plain text of inline content, as an image's alternative text is.
fn plain_text(inlines: &[MdInline]) -> String {
    let mut out = String::new();
    for inline in inlines {
        match inline {
            MdInline::Text { text } | MdInline::Code { text } => out.push_str(text),
            MdInline::Strong { children }
            | MdInline::Emphasis { children }
            | MdInline::Strikethrough { children }
            | MdInline::Link { children, .. } => out.push_str(&plain_text(children)),
            MdInline::Image { alt, .. } => out.push_str(alt),
            MdInline::LineBreak => out.push('\n'),
        }
    }
    out
}

/// Strips up to `levels` blockquote markers from the start of one line.
fn strip_markers(line: &str, levels: usize) -> String {
    let mut current: &str = line;
    for _ in 0..levels {
        let trimmed = current.trim_start_matches([' ', '\t']);
        let Some(after) = trimmed.strip_prefix('>') else {
            break;
        };
        current = after.strip_prefix(' ').unwrap_or(after);
    }
    current.to_string()
}

fn is_inline_event(event: &Event) -> bool {
    matches!(
        event,
        Event::Text(_)
            | Event::Code(_)
            | Event::SoftBreak
            | Event::HardBreak
            | Event::InlineHtml(_)
            | Event::Start(
                Tag::Emphasis | Tag::Strong | Tag::Strikethrough | Tag::Link { .. } | Tag::Image { .. }
            )
    )
}

struct Walker<'a> {
    events: Vec<(Event<'a>, Range<usize>)>,
    source: &'a str,
    language: Language,
}

impl<'a> Walker<'a> {
    /// The blockquote's content as the desktop's Markdown lexer sees it:
    /// each line with its own `>` markers removed.
    fn quote_text(&self, range: &Range<usize>, depth: usize) -> String {
        let source = self.source;
        let start = range.start.min(source.len());
        let end = range.end.min(source.len());
        if start >= end {
            return String::new();
        }
        let first_end = source[start..end]
            .find('\n')
            .map(|offset| start + offset + 1)
            .unwrap_or(end);
        let mut out = strip_markers(&source[start..first_end], 1);
        if first_end < end {
            for line in source[first_end..end].split_inclusive('\n') {
                out.push_str(&strip_markers(line, depth + 1));
            }
        }
        out
    }

    /// The index of the `End(BlockQuote)` matching the `Start(BlockQuote)` at `start`.
    fn matching_quote_end(&self, start: usize) -> usize {
        let mut depth = 0usize;
        for (index, (event, _)) in self.events.iter().enumerate().skip(start) {
            match event {
                Event::Start(Tag::BlockQuote(_)) => depth += 1,
                Event::End(TagEnd::BlockQuote(_)) => {
                    depth = depth.saturating_sub(1);
                    if depth == 0 {
                        return index;
                    }
                }
                _ => {}
            }
        }
        self.events.len().saturating_sub(1)
    }

    fn blocks(&self, index: &mut usize, depth: usize) -> Vec<MdBlock> {
        let mut out: Vec<MdBlock> = Vec::new();
        while *index < self.events.len() {
            let (event, range) = self.events[*index].clone();
            match event {
                Event::End(_) => break,
                Event::Start(Tag::Paragraph) => {
                    *index += 1;
                    let inlines = self.inlines(index);
                    self.skip_end(index, |tag| matches!(tag, TagEnd::Paragraph));
                    out.push(MdBlock::Paragraph { inlines });
                }
                Event::Start(Tag::Heading { level, .. }) => {
                    *index += 1;
                    let inlines = self.inlines(index);
                    self.skip_end(index, |tag| matches!(tag, TagEnd::Heading(_)));
                    out.push(MdBlock::Heading {
                        level: heading_level(level),
                        inlines,
                    });
                }
                Event::Start(Tag::CodeBlock(kind)) => {
                    let language = match kind {
                        CodeBlockKind::Fenced(info) => info
                            .split_whitespace()
                            .next()
                            .unwrap_or("")
                            .to_string(),
                        CodeBlockKind::Indented => String::new(),
                    };
                    *index += 1;
                    let mut text = String::new();
                    while *index < self.events.len() {
                        match &self.events[*index].0 {
                            Event::Text(chunk) => {
                                text.push_str(chunk);
                                *index += 1;
                            }
                            Event::End(TagEnd::CodeBlock) => {
                                *index += 1;
                                break;
                            }
                            _ => *index += 1,
                        }
                    }
                    out.push(MdBlock::CodeBlock { language, text });
                }
                Event::Start(Tag::HtmlBlock) => {
                    *index += 1;
                    let mut text = String::new();
                    while *index < self.events.len() {
                        match &self.events[*index].0 {
                            Event::Html(chunk) => {
                                text.push_str(chunk);
                                *index += 1;
                            }
                            Event::End(TagEnd::HtmlBlock) => {
                                *index += 1;
                                break;
                            }
                            _ => *index += 1,
                        }
                    }
                    out.push(MdBlock::Html { text });
                }
                Event::Html(text) => {
                    *index += 1;
                    out.push(MdBlock::Html {
                        text: text.to_string(),
                    });
                }
                Event::Rule => {
                    *index += 1;
                    out.push(MdBlock::ThematicBreak);
                }
                Event::Start(Tag::BlockQuote(_)) => {
                    let quote_text = self.quote_text(&range, depth);
                    let callout = callout_regex()
                        .captures(&quote_text)
                        .and_then(|captures| {
                            let kind = callout_kind(captures.get(1)?.as_str())?;
                            let rest_start = captures.get(0)?.end();
                            Some((kind, rest_start))
                        });
                    match callout {
                        Some((kind, rest_start)) => {
                            let rest = &quote_text[rest_start..];
                            let end = self.matching_quote_end(*index);
                            *index = end + 1;
                            let blocks = if rest.trim().is_empty() {
                                Vec::new()
                            } else {
                                parse_to_blocks(rest, self.language)
                            };
                            out.push(MdBlock::Callout {
                                kind,
                                label: kind.label(self.language),
                                blocks,
                            });
                        }
                        None => {
                            *index += 1;
                            let blocks = self.blocks(index, depth + 1);
                            self.skip_end(index, |tag| matches!(tag, TagEnd::BlockQuote(_)));
                            out.push(MdBlock::Blockquote { blocks });
                        }
                    }
                }
                Event::Start(Tag::List(start)) => {
                    let ordered = start.is_some();
                    let start_number = start.unwrap_or(1);
                    *index += 1;
                    let mut items: Vec<MdListItem> = Vec::new();
                    while *index < self.events.len() {
                        match self.events[*index].0.clone() {
                            Event::Start(Tag::Item) => {
                                *index += 1;
                                let mut task_checked = None;
                                if let Some((Event::TaskListMarker(checked), _)) =
                                    self.events.get(*index)
                                {
                                    task_checked = Some(*checked);
                                    *index += 1;
                                }
                                let blocks = self.blocks(index, depth);
                                self.skip_end(index, |tag| matches!(tag, TagEnd::Item));
                                items.push(MdListItem {
                                    task_checked,
                                    blocks,
                                });
                            }
                            Event::End(TagEnd::List(_)) => {
                                *index += 1;
                                break;
                            }
                            _ => *index += 1,
                        }
                    }
                    out.push(MdBlock::ListBlock {
                        ordered,
                        start: start_number,
                        items,
                    });
                }
                Event::Start(Tag::Table(alignments)) => {
                    let alignments: Vec<TableAlign> =
                        alignments.iter().map(|align| alignment_of(*align)).collect();
                    *index += 1;
                    let mut headers: Vec<Vec<MdInline>> = Vec::new();
                    let mut rows: Vec<Vec<Vec<MdInline>>> = Vec::new();
                    while *index < self.events.len() {
                        match self.events[*index].0.clone() {
                            Event::End(TagEnd::Table) => {
                                *index += 1;
                                break;
                            }
                            Event::Start(Tag::TableHead) => {
                                *index += 1;
                                headers = self.table_cells(index);
                                self.skip_end(index, |tag| matches!(tag, TagEnd::TableHead));
                            }
                            Event::Start(Tag::TableRow) => {
                                *index += 1;
                                let row = self.table_cells(index);
                                self.skip_end(index, |tag| matches!(tag, TagEnd::TableRow));
                                rows.push(row);
                            }
                            _ => *index += 1,
                        }
                    }
                    out.push(MdBlock::Table {
                        alignments,
                        headers,
                        rows,
                    });
                }
                other if is_inline_event(&other) => {
                    let inlines = self.inlines(index);
                    if !inlines.is_empty() {
                        out.push(MdBlock::Paragraph { inlines });
                    }
                }
                _ => *index += 1,
            }
        }
        out
    }

    /// The cells of a table head or row, each parsed as inline content.
    fn table_cells(&self, index: &mut usize) -> Vec<Vec<MdInline>> {
        let mut cells: Vec<Vec<MdInline>> = Vec::new();
        while *index < self.events.len() {
            match self.events[*index].0.clone() {
                Event::Start(Tag::TableCell) => {
                    *index += 1;
                    let inlines = self.inlines(index);
                    self.skip_end(index, |tag| matches!(tag, TagEnd::TableCell));
                    cells.push(inlines);
                }
                _ => break,
            }
        }
        cells
    }

    fn skip_end(&self, index: &mut usize, matches_end: impl Fn(&TagEnd) -> bool) {
        if let Some((Event::End(tag), _)) = self.events.get(*index) {
            if matches_end(tag) {
                *index += 1;
            }
        }
    }

    fn inlines(&self, index: &mut usize) -> Vec<MdInline> {
        let mut out: Vec<MdInline> = Vec::new();
        while *index < self.events.len() {
            let (event, _) = self.events[*index].clone();
            match event {
                Event::Text(text) => {
                    push_text(&mut out, &text);
                    *index += 1;
                }
                Event::Code(text) => {
                    out.push(MdInline::Code {
                        text: text.to_string(),
                    });
                    *index += 1;
                }
                // A line break inside a paragraph shows as a newline, as on the desktop.
                Event::SoftBreak => {
                    push_text(&mut out, "\n");
                    *index += 1;
                }
                Event::HardBreak => {
                    out.push(MdInline::LineBreak);
                    *index += 1;
                }
                Event::InlineHtml(text) => {
                    push_text(&mut out, &text);
                    *index += 1;
                }
                Event::Start(Tag::Strong) => {
                    *index += 1;
                    let children = self.inlines(index);
                    self.skip_end(index, |tag| matches!(tag, TagEnd::Strong));
                    out.push(MdInline::Strong { children });
                }
                Event::Start(Tag::Emphasis) => {
                    *index += 1;
                    let children = self.inlines(index);
                    self.skip_end(index, |tag| matches!(tag, TagEnd::Emphasis));
                    out.push(MdInline::Emphasis { children });
                }
                Event::Start(Tag::Strikethrough) => {
                    *index += 1;
                    let children = self.inlines(index);
                    self.skip_end(index, |tag| matches!(tag, TagEnd::Strikethrough));
                    out.push(MdInline::Strikethrough { children });
                }
                Event::Start(Tag::Link { dest_url, .. }) => {
                    *index += 1;
                    let children = self.inlines(index);
                    self.skip_end(index, |tag| matches!(tag, TagEnd::Link));
                    match safe_url(&dest_url) {
                        Some(href) => out.push(MdInline::Link { href, children }),
                        // An unsafe link keeps only its text.
                        None => {
                            for child in children {
                                push_inline(&mut out, child);
                            }
                        }
                    }
                }
                Event::Start(Tag::Image { dest_url, .. }) => {
                    *index += 1;
                    let children = self.inlines(index);
                    self.skip_end(index, |tag| matches!(tag, TagEnd::Image));
                    let href = dest_url.to_string();
                    let alt = plain_text(&children);
                    match safe_url(&href) {
                        Some(href) => out.push(MdInline::Image { alt, href }),
                        // An unsafe image shows its alternative text, or else its address.
                        None => {
                            let fallback = if alt.is_empty() { href } else { alt };
                            push_text(&mut out, &fallback);
                        }
                    }
                }
                _ => break,
            }
        }
        out
    }
}

fn parse_to_blocks(text: &str, language: Language) -> Vec<MdBlock> {
    let mut options = Options::empty();
    options.insert(Options::ENABLE_TABLES);
    options.insert(Options::ENABLE_STRIKETHROUGH);
    options.insert(Options::ENABLE_TASKLISTS);
    let events: Vec<(Event, Range<usize>)> = Parser::new_ext(text, options)
        .into_offset_iter()
        .collect();
    let walker = Walker {
        events,
        source: text,
        language,
    };
    let mut index = 0;
    walker.blocks(&mut index, 0)
}

/// Parses Markdown into blocks; while `writing`, an unclosed code fence is closed.
pub fn parse_markdown(text: &str, writing: bool, language: Language) -> Vec<MdBlock> {
    if writing {
        let closed = close_fence(text);
        parse_to_blocks(&closed, language)
    } else {
        parse_to_blocks(text, language)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn en() -> Language {
        Language::En
    }

    fn text(value: &str) -> MdInline {
        MdInline::Text {
            text: value.to_string(),
        }
    }

    fn paragraph(inlines: Vec<MdInline>) -> MdBlock {
        MdBlock::Paragraph { inlines }
    }

    #[test]
    fn heading_and_paragraph() {
        let blocks = parse_markdown("# Title\n\nBody", false, en());
        assert_eq!(
            blocks,
            vec![
                MdBlock::Heading {
                    level: 1,
                    inlines: vec![text("Title")]
                },
                paragraph(vec![text("Body")]),
            ]
        );
        let blocks = parse_markdown("### Deep", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::Heading {
                level: 3,
                inlines: vec![text("Deep")]
            }]
        );
    }

    #[test]
    fn inline_styles() {
        let blocks = parse_markdown("**bold** *em* ~~del~~ `code` end", false, en());
        assert_eq!(
            blocks,
            vec![paragraph(vec![
                MdInline::Strong {
                    children: vec![text("bold")]
                },
                text(" "),
                MdInline::Emphasis {
                    children: vec![text("em")]
                },
                text(" "),
                MdInline::Strikethrough {
                    children: vec![text("del")]
                },
                text(" "),
                MdInline::Code {
                    text: "code".into()
                },
                text(" end"),
            ])]
        );
    }

    #[test]
    fn soft_and_hard_breaks() {
        let blocks = parse_markdown("line one\nline two  \nline three", false, en());
        assert_eq!(
            blocks,
            vec![paragraph(vec![
                text("line one\nline two"),
                MdInline::LineBreak,
                text("line three"),
            ])]
        );
    }

    #[test]
    fn links_keep_only_safe_urls() {
        let blocks = parse_markdown(
            "[ok](https://example.com/a) [plain](http://example.com) [bad](javascript:alert(1)) [rel](/path)",
            false,
            en(),
        );
        assert_eq!(
            blocks,
            vec![paragraph(vec![
                MdInline::Link {
                    href: "https://example.com/a".into(),
                    children: vec![text("ok")]
                },
                text(" "),
                MdInline::Link {
                    href: "http://example.com".into(),
                    children: vec![text("plain")]
                },
                text(" bad rel"),
            ])]
        );
    }

    #[test]
    fn images_keep_only_safe_urls() {
        let blocks = parse_markdown(
            "![alt](https://example.com/p.png) ![x](data:image/png;base64,aa) ![](ftp://h/a.png)",
            false,
            en(),
        );
        assert_eq!(
            blocks,
            vec![paragraph(vec![
                MdInline::Image {
                    alt: "alt".into(),
                    href: "https://example.com/p.png".into()
                },
                text(" x ftp://h/a.png"),
            ])]
        );
    }

    #[test]
    fn code_blocks_with_and_without_language() {
        let blocks = parse_markdown(
            "```rust,no_run\nfn main() {}\n```\n\n```\nplain\n```\n\n    indented\n",
            false,
            en(),
        );
        assert_eq!(
            blocks,
            vec![
                MdBlock::CodeBlock {
                    language: "rust,no_run".into(),
                    text: "fn main() {}\n".into()
                },
                MdBlock::CodeBlock {
                    language: String::new(),
                    text: "plain\n".into()
                },
                MdBlock::CodeBlock {
                    language: String::new(),
                    text: "indented\n".into()
                },
            ]
        );
    }

    #[test]
    fn streaming_closes_unclosed_fence() {
        let open = "Look:\n\n```ts\nconst x = 1";
        let blocks = parse_markdown(open, true, en());
        assert_eq!(
            blocks,
            vec![
                paragraph(vec![text("Look:")]),
                MdBlock::CodeBlock {
                    language: "ts".into(),
                    text: "const x = 1\n".into()
                },
            ]
        );
        // An open fence runs to the end of the document even when not closed by `writing`.
        let blocks = parse_markdown(open, false, en());
        assert_eq!(
            blocks,
            vec![
                paragraph(vec![text("Look:")]),
                MdBlock::CodeBlock {
                    language: "ts".into(),
                    text: "const x = 1".into()
                },
            ]
        );
    }

    #[test]
    fn streaming_leaves_balanced_fence_alone() {
        let balanced = "```js\nx\n```\n\nafter";
        let blocks = parse_markdown(balanced, true, en());
        assert_eq!(
            blocks,
            vec![
                MdBlock::CodeBlock {
                    language: "js".into(),
                    text: "x\n".into()
                },
                paragraph(vec![text("after")]),
            ]
        );
    }

    #[test]
    fn blockquote_without_callout() {
        let blocks = parse_markdown("> first\n> second\n", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::Blockquote {
                blocks: vec![paragraph(vec![text("first\nsecond")])]
            }]
        );
    }

    #[test]
    fn callouts_of_all_kinds() {
        let cases = [
            ("NOTE", CalloutKind::Note),
            ("TIP", CalloutKind::Tip),
            ("IMPORTANT", CalloutKind::Important),
            ("WARNING", CalloutKind::Warning),
            ("CAUTION", CalloutKind::Caution),
        ];
        for (name, kind) in cases {
            let source = format!("> [!{name}]\n> body\n");
            let blocks = parse_markdown(&source, false, en());
            assert_eq!(
                blocks,
                vec![MdBlock::Callout {
                    kind,
                    label: kind.label(en()),
                    blocks: vec![paragraph(vec![text("body")])]
                }],
                "callout {name}"
            );
        }
    }

    #[test]
    fn callout_is_case_insensitive_and_drops_title() {
        let blocks = parse_markdown("> [!note] The title\n> body", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::Callout {
                kind: CalloutKind::Note,
                label: "Note".into(),
                blocks: vec![paragraph(vec![text("body")])]
            }]
        );
    }

    #[test]
    fn callout_uses_localized_label() {
        let blocks = parse_markdown("> [!TIP]\n> body", false, Language::De);
        match &blocks[0] {
            MdBlock::Callout { kind, label, .. } => {
                assert_eq!(*kind, CalloutKind::Tip);
                assert_eq!(label, &catalog::text(Language::De, "chatView.callouts.tip"));
            }
            other => panic!("expected callout, got {other:?}"),
        }
    }

    #[test]
    fn empty_callout_has_no_blocks() {
        let blocks = parse_markdown("> [!NOTE]", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::Callout {
                kind: CalloutKind::Note,
                label: "Note".into(),
                blocks: vec![]
            }]
        );
    }

    #[test]
    fn callout_with_markdown_body_and_nested_quote() {
        let blocks = parse_markdown("> [!TIP]\n> **bold** text\n> > inner quote", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::Callout {
                kind: CalloutKind::Tip,
                label: "Tip".into(),
                blocks: vec![
                    paragraph(vec![
                        MdInline::Strong {
                            children: vec![text("bold")]
                        },
                        text(" text"),
                    ]),
                    MdBlock::Blockquote {
                        blocks: vec![paragraph(vec![text("inner quote")])]
                    },
                ]
            }]
        );
    }

    #[test]
    fn nested_callout_inside_plain_quote() {
        let blocks = parse_markdown("> outer\n> > [!NOTE]\n> > inner body\n", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::Blockquote {
                blocks: vec![
                    paragraph(vec![text("outer")]),
                    MdBlock::Callout {
                        kind: CalloutKind::Note,
                        label: "Note".into(),
                        blocks: vec![paragraph(vec![text("inner body")])]
                    },
                ]
            }]
        );
    }

    #[test]
    fn doubly_nested_callout() {
        let blocks = parse_markdown("> > [!NOTE]\n> > nested\n", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::Blockquote {
                blocks: vec![MdBlock::Callout {
                    kind: CalloutKind::Note,
                    label: "Note".into(),
                    blocks: vec![paragraph(vec![text("nested")])]
                }]
            }]
        );
    }

    #[test]
    fn unordered_and_ordered_lists() {
        let blocks = parse_markdown("- one\n- two\n", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::ListBlock {
                ordered: false,
                start: 1,
                items: vec![
                    MdListItem {
                        task_checked: None,
                        blocks: vec![paragraph(vec![text("one")])]
                    },
                    MdListItem {
                        task_checked: None,
                        blocks: vec![paragraph(vec![text("two")])]
                    },
                ]
            }]
        );
        let blocks = parse_markdown("3. three\n4. four\n", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::ListBlock {
                ordered: true,
                start: 3,
                items: vec![
                    MdListItem {
                        task_checked: None,
                        blocks: vec![paragraph(vec![text("three")])]
                    },
                    MdListItem {
                        task_checked: None,
                        blocks: vec![paragraph(vec![text("four")])]
                    },
                ]
            }]
        );
    }

    #[test]
    fn task_lists_mark_checked_items() {
        let blocks = parse_markdown("- [x] done\n- [ ] todo\n", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::ListBlock {
                ordered: false,
                start: 1,
                items: vec![
                    MdListItem {
                        task_checked: Some(true),
                        blocks: vec![paragraph(vec![text("done")])]
                    },
                    MdListItem {
                        task_checked: Some(false),
                        blocks: vec![paragraph(vec![text("todo")])]
                    },
                ]
            }]
        );
    }

    #[test]
    fn nested_list_and_multi_block_item() {
        let blocks = parse_markdown("- parent\n  - child\n- next\n", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::ListBlock {
                ordered: false,
                start: 1,
                items: vec![
                    MdListItem {
                        task_checked: None,
                        blocks: vec![
                            paragraph(vec![text("parent")]),
                            MdBlock::ListBlock {
                                ordered: false,
                                start: 1,
                                items: vec![MdListItem {
                                    task_checked: None,
                                    blocks: vec![paragraph(vec![text("child")])]
                                }]
                            },
                        ]
                    },
                    MdListItem {
                        task_checked: None,
                        blocks: vec![paragraph(vec![text("next")])]
                    },
                ]
            }]
        );

        let blocks = parse_markdown("1. one\n\n   second paragraph\n", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::ListBlock {
                ordered: true,
                start: 1,
                items: vec![MdListItem {
                    task_checked: None,
                    blocks: vec![
                        paragraph(vec![text("one")]),
                        paragraph(vec![text("second paragraph")]),
                    ]
                }]
            }]
        );
    }

    #[test]
    fn table_with_alignments() {
        let blocks = parse_markdown(
            "| Name | Age | Note |\n|:----|:---:|-----:|\n| a | 1 | x |\n| b | 2 | y |\n",
            false,
            en(),
        );
        assert_eq!(
            blocks,
            vec![MdBlock::Table {
                alignments: vec![TableAlign::Left, TableAlign::Center, TableAlign::Right],
                headers: vec![
                    vec![text("Name")],
                    vec![text("Age")],
                    vec![text("Note")],
                ],
                rows: vec![
                    vec![vec![text("a")], vec![text("1")], vec![text("x")]],
                    vec![vec![text("b")], vec![text("2")], vec![text("y")]],
                ]
            }]
        );
    }

    #[test]
    fn table_without_alignment_and_inline_cells() {
        let blocks = parse_markdown("| a | b |\n|---|---|\n| **x** | `y` |\n", false, en());
        assert_eq!(
            blocks,
            vec![MdBlock::Table {
                alignments: vec![TableAlign::None, TableAlign::None],
                headers: vec![vec![text("a")], vec![text("b")]],
                rows: vec![vec![
                    vec![MdInline::Strong {
                        children: vec![text("x")]
                    }],
                    vec![MdInline::Code { text: "y".into() }],
                ]]
            }]
        );
    }

    #[test]
    fn thematic_break_and_html() {
        let blocks = parse_markdown("a\n\n---\n\n<div>\nhi\n</div>\n\nb <i>c</i>", false, en());
        assert_eq!(
            blocks,
            vec![
                paragraph(vec![text("a")]),
                MdBlock::ThematicBreak,
                MdBlock::Html {
                    text: "<div>\nhi\n</div>\n".into()
                },
                paragraph(vec![text("b <i>c</i>")]),
            ]
        );
    }

    #[test]
    fn adjacent_text_events_merge() {
        // `[!` splits text events; they must merge into one.
        let blocks = parse_markdown("a]b [c] d", false, en());
        assert_eq!(blocks, vec![paragraph(vec![text("a]b [c] d")])]);
    }
}
