//! Pictures named after a user's message, port of
//! `hoot/src/shared/chat-view-pictures.ts`.

use std::sync::OnceLock;

use regex::Regex;

/// Whether a path is whole on some computer.
fn is_absolute_path(path: &str) -> bool {
    static DRIVE: OnceLock<Regex> = OnceLock::new();
    let drive = DRIVE.get_or_init(|| Regex::new(r"^[A-Za-z]:[\\/]").expect("valid regex"));
    if path.starts_with('/') && !path.starts_with("//") {
        return true;
    }
    if drive.is_match(path) {
        return true;
    }
    // A Windows share: `\\host\share`, not `\\?\`.
    if path.starts_with("\\\\") {
        return matches!(path.chars().nth(2), Some(ch) if ch != '\\');
    }
    false
}

/// Whether an agent looks at the file at `path` as a picture where a message names it.
pub fn is_chat_picture(path: &str) -> bool {
    static PICTURE: OnceLock<Regex> = OnceLock::new();
    let picture = PICTURE.get_or_init(|| {
        Regex::new(r"(?i)\.(?:png|jpe?g|gif|webp)$").expect("valid regex")
    });
    picture.is_match(path)
        && !path.contains('"')
        && !path.contains('\n')
        && !path.contains('\0')
        && is_absolute_path(path)
}

/// A message with pictures named after its text: `@/me/shot.png`, quoted where the path has a space.
pub fn with_pictures(text: &str, pictures: &[String]) -> String {
    let names: Vec<String> = pictures
        .iter()
        .map(|path| {
            if path.chars().any(|ch| ch.is_whitespace()) {
                format!("@\"{path}\"")
            } else {
                format!("@{path}")
            }
        })
        .collect();
    let mut parts: Vec<&str> = Vec::new();
    if !text.is_empty() {
        parts.push(text);
    }
    for name in &names {
        parts.push(name);
    }
    parts.join(" ")
}

/// The pictures a message names after its text, and its text without them.
pub fn pictures_of(message: &str) -> (String, Vec<String>) {
    static LAST_NAMED: OnceLock<Regex> = OnceLock::new();
    let named_regex =
        LAST_NAMED.get_or_init(|| Regex::new(r#"(?:^|\s)@(?:"([^"\n]+)"|([^\s"]+))$"#).expect("valid regex"));
    let mut pictures: Vec<String> = Vec::new();
    let mut text = message.to_string();
    loop {
        let captures = {
            let Some(captures) = named_regex.captures(&text) else {
                break;
            };
            captures
        };
        let path = captures
            .get(1)
            .or_else(|| captures.get(2))
            .map(|m| m.as_str().to_string())
            .unwrap_or_default();
        if !is_chat_picture(&path) {
            break;
        }
        pictures.insert(0, path);
        let start = captures.get(0).map(|m| m.start()).unwrap_or(0);
        text = text[..start].to_string();
    }
    (text, pictures)
}
