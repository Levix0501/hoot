//! A text without the marks Markdown has within a line; port of
//! `hoot/src/renderer/lib/plain-markdown.ts`.

use std::sync::OnceLock;

use regex::Regex;

fn is_space(ch: char) -> bool {
    ch.is_whitespace() || ch == '\u{feff}'
}

fn is_word(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_'
}

fn is_line_terminator(ch: char) -> bool {
    matches!(ch, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

const CODE_OPEN: char = '\u{e000}';
const CODE_CLOSE: char = '\u{e001}';

/// Whether an emphasis delimiter opens at `chars[start]`; returns its length.
fn delimiter_at(chars: &[char], start: usize) -> Option<usize> {
    match chars.get(start)? {
        '*' => Some(1),
        '_' => {
            if chars.get(start + 1) == Some(&'_') {
                Some(2)
            } else {
                Some(1)
            }
        }
        _ => None,
    }
}

/// Tries to match emphasis `(^|\s)(\*|__?)(\S|\S.*?\S)\2(?=[\s,:;!?]|\.(?!\w)|$)` at
/// the delimiter starting at `start`; returns `(middle_start, middle_end, close_end)`.
fn match_emphasis(chars: &[char], start: usize) -> Option<(usize, usize, usize)> {
    let len = delimiter_at(chars, start)?;
    let delimiter = &chars[start..start + len];
    let middle_start = start + len;
    let first = *chars.get(middle_start)?;
    if is_space(first) || is_line_terminator(first) {
        return None;
    }
    let mut q = middle_start + 1;
    while q + len <= chars.len() {
        if chars[q..q + len] == *delimiter {
            let before = chars[q - 1];
            if !is_space(before) && !is_line_terminator(before) {
                let middle = &chars[middle_start..q];
                let clean = middle.iter().all(|ch| !is_line_terminator(*ch));
                if clean && lookahead_ok(chars, q + len) {
                    return Some((middle_start, q, q + len));
                }
            }
        }
        q += 1;
    }
    None
}

/// Whether what follows a closing delimiter matches `[\s,:;!?]|\.(?!\w)|$`.
fn lookahead_ok(chars: &[char], after: usize) -> bool {
    let Some(&next) = chars.get(after) else {
        return true;
    };
    if is_space(next) || matches!(next, ',' | ':' | ';' | '!' | '?') {
        return true;
    }
    if next == '.' {
        return !chars.get(after + 1).is_some_and(|ch| is_word(*ch));
    }
    false
}

/// Replaces emphasis with its content, scanning left to right.
fn strip_emphasis(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut index = 0;
    while index < chars.len() {
        let ch = chars[index];
        let begins = index == 0 || is_space(chars[index - 1]);
        if begins && delimiter_at(&chars, index).is_some() {
            if let Some((middle_start, middle_end, close_end)) = match_emphasis(&chars, index) {
                for ch in &chars[middle_start..middle_end] {
                    out.push(*ch);
                }
                index = close_end;
                continue;
            }
        }
        out.push(ch);
        index += 1;
    }
    out
}

fn inline_code_regex() -> &'static Regex {
    static CODE: OnceLock<Regex> = OnceLock::new();
    CODE.get_or_init(|| Regex::new(r"`([^`]+)`").expect("valid regex"))
}

fn link_regex() -> &'static Regex {
    static LINK: OnceLock<Regex> = OnceLock::new();
    LINK.get_or_init(|| Regex::new(r"!?\[([^\]]*)\]\([^)]*\)").expect("valid regex"))
}

/// A text without the marks Markdown has within a line; code keeps its own.
pub fn unmarked(text: &str) -> String {
    let mut codes: Vec<String> = Vec::new();
    let with_placeholders = inline_code_regex()
        .replace_all(text, |captures: &regex::Captures| {
            let code = captures[1].to_string();
            let index = codes.len();
            codes.push(code);
            format!("{CODE_OPEN}{index}{CODE_CLOSE}")
        })
        .into_owned();
    let without_links = link_regex()
        .replace_all(&with_placeholders, "$1")
        .into_owned();
    let without_bold = without_links.replace("**", "");
    let without_emphasis = strip_emphasis(&without_bold);
    let restored = restore_codes(&without_emphasis, &codes);
    restored.trim().to_string()
}

fn restore_codes(text: &str, codes: &[String]) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == CODE_OPEN {
            let mut digits = String::new();
            while let Some(next) = chars.peek() {
                if next.is_ascii_digit() {
                    digits.push(*next);
                    chars.next();
                } else {
                    break;
                }
            }
            if chars.peek() == Some(&CODE_CLOSE) {
                chars.next();
                if let Ok(index) = digits.parse::<usize>() {
                    if let Some(code) = codes.get(index) {
                        out.push_str(code);
                        continue;
                    }
                }
            }
            out.push(ch);
            out.push_str(&digits);
        } else {
            out.push(ch);
        }
    }
    out
}

fn marker_regex() -> &'static Regex {
    static MARKER: OnceLock<Regex> = OnceLock::new();
    MARKER.get_or_init(|| {
        Regex::new(r"^(?:\s*(?:#{1,6}|[>*+-]|\d+\.)\s+)+").expect("valid regex")
    })
}

fn whitespace_regex() -> &'static Regex {
    static SPACE: OnceLock<Regex> = OnceLock::new();
    SPACE.get_or_init(|| Regex::new(r"\s+").expect("valid regex"))
}

/// A text of Markdown on one line, without its marks, for where only the start shows.
pub fn on_one_line(text: &str) -> String {
    let mut out: Vec<String> = Vec::new();
    for line in text.split('\n') {
        let stripped = marker_regex().replace(line, "");
        if !stripped.is_empty() || !line.is_empty() {
            out.push(stripped.into_owned());
        }
    }
    let joined = out.join("\n");
    let spaced = whitespace_regex().replace_all(&joined, " ").into_owned();
    unmarked(&spaced)
}
