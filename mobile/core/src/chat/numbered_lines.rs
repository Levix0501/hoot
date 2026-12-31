//! The lines of a file that has their numbers in it, as an agent gets a file
//! to read; port of `hoot/src/renderer/lib/numbered-lines.ts`.

use std::sync::OnceLock;

use regex::Regex;

use crate::readers::parts::CUT;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NumberedLines {
    pub numbers: Vec<String>,
    pub text: String,
}

/// A text without what is left of the two lines in which it was cut.
fn without_half_lines(text: &str) -> String {
    let Some(at) = text.find(CUT) else {
        return text.to_string();
    };
    let start = text[..at].rfind('\n').map(|index| &text[..index]).unwrap_or("");
    let after = text[at + CUT.len()..]
        .find('\n')
        .map(|index| &text[at + CUT.len() + index + 1..])
        .unwrap_or("");
    format!("{start}{CUT}{after}")
}

fn line_regex() -> &'static Regex {
    static LINE: OnceLock<Regex> = OnceLock::new();
    LINE.get_or_init(|| Regex::new(r"^\s*(\d+)(?:(?:\t|: )(.*)|:)?$").expect("valid regex"))
}

/// The lines of a numbered text, without the number past the end; `None` for any other text.
pub fn numbered_lines(text: &str) -> Option<NumberedLines> {
    let cut = CUT.trim();
    let mut numbers: Vec<String> = Vec::new();
    let mut lines: Vec<String> = Vec::new();
    let prepared = without_half_lines(text);
    for line in prepared.split('\n') {
        if let Some(captures) = line_regex().captures(line) {
            let number = captures.get(1).map(|m| m.as_str().to_string()).unwrap_or_default();
            let rest = captures
                .get(2)
                .map(|m| m.as_str().to_string())
                .unwrap_or_default();
            numbers.push(number);
            lines.push(rest);
        } else if line == cut {
            numbers.push(String::new());
            lines.push(line.to_string());
        } else {
            return None;
        }
    }
    if lines.len() > 1 && lines.last().is_some_and(|line| line.is_empty()) {
        lines.pop();
        numbers.pop();
    }
    Some(NumberedLines {
        numbers,
        text: lines.join("\n"),
    })
}
