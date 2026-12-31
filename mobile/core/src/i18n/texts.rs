//! How failures and states read, port of `mobile/src/ui/texts.ts` and the
//! mode names in the desktop's chat view.

use super::catalog;
use super::languages::Language;
use crate::state::view::LinkState;

/// Why pairing failed, as the desktop's Add Computer dialog says it.
pub fn pair_error_text(language: Language, error: &str, address: &str) -> String {
    match error {
        "invalid-address" => catalog::text(language, "computers.problems.invalidAddress"),
        "invalid-link" => catalog::text(language, "computers.problems.invalidLink"),
        "unreachable" => catalog::format(language, "computers.problems.unreachable", &[address]),
        "local-network" => catalog::text(language, "computers.problems.needsLocalNetwork"),
        "not-sharing" => catalog::format(language, "computers.problems.notSharing", &[address]),
        "not-hoot" | "wrong-computer" => {
            catalog::format(language, "computers.problems.notHoot", &[address])
        }
        "update-here" => catalog::text(language, "phone.updateHere"),
        "update-there" => catalog::text(language, "phone.updateThere"),
        "wrong-code" => catalog::text(language, "computers.problems.wrongCode"),
        "expired" => catalog::text(language, "computers.problems.expired"),
        "locked" => catalog::text(language, "computers.problems.locked"),
        _ => catalog::text(language, "computers.problems.unreachable"),
    }
}

/// How a computer's connection is going, unless it is connected.
pub fn link_text(language: Language, link: LinkState) -> String {
    if link == LinkState::LocalNetwork {
        return catalog::text(language, "phone.needsLocalNetwork");
    }
    catalog::text(language, &format!("computers.states.{}", link.as_str()))
}

/// What an agent may do without asking, by its tool's name for that mode.
pub fn mode_name(language: Language, mode: &str) -> String {
    match mode {
        "bypassPermissions" => catalog::text(language, "settings.agents.yolo"),
        "plan" | "default" | "acceptEdits" | "auto" => {
            catalog::text(language, &format!("chatView.modes.{mode}"))
        }
        other => capitalize_first(other),
    }
}

fn capitalize_first(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        None => String::new(),
        Some(first) => first.to_uppercase().chain(chars).collect(),
    }
}

/// The icon of a mode, by its name.
pub fn mode_icon(mode: &str) -> &'static str {
    match mode {
        "plan" => "check-list",
        "build" => "pencil",
        "default" => "shield",
        "acceptEdits" => "pencil",
        "auto" => "wand",
        "bypassPermissions" => "zap",
        _ => "wand",
    }
}
