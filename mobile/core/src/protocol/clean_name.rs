//! Names as the phone shows and sends them, matching the desktop's `cleanName`.

use super::constants::MAX_NAME_LENGTH;

fn is_stripped(ch: char) -> bool {
    let code = ch as u32;
    matches!(
        code,
        0x0000..=0x001f
            | 0x007f..=0x009f
            | 0x061c
            | 0x200e
            | 0x200f
            | 0x2028..=0x202e
            | 0x2066..=0x2069
    )
}

/// JavaScript's `String.prototype.trim` whitespace.
fn is_trimmed(ch: char) -> bool {
    ch.is_whitespace() || ch == '\u{feff}'
}

pub fn js_trim(text: &str) -> &str {
    text.trim_matches(is_trimmed)
}

/// Without control or text-direction characters, cut to 100 code points, or `Computer`.
pub fn clean_name(name: &str) -> String {
    let clean: String = name.chars().filter(|ch| !is_stripped(*ch)).collect();
    let trimmed = js_trim(&clean);
    let cut: String = trimmed.chars().take(MAX_NAME_LENGTH).collect();
    let out = js_trim(&cut);
    if out.is_empty() {
        "Computer".to_string()
    } else {
        out.to_string()
    }
}
