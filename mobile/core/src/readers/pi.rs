//! Pi's conversation as a chat view shows it, port of
//! `hoot/src/shared/pi-conversation.ts`.

use std::sync::OnceLock;

use regex::Regex;
use serde_json::Value;

use crate::chat::pictures::{is_chat_picture, with_pictures};
use crate::chat::types::*;
use crate::readers::parts::*;

/// What Pi tells the model of a picture it made smaller, or into one of another kind.
fn picture_note() -> &'static Regex {
    static NOTE: OnceLock<Regex> = OnceLock::new();
    NOTE.get_or_init(|| Regex::new(r"\n*\[Image(?:: original| converted from) [^\]\n]*\]").unwrap())
}

/// What Pi tells the model after the lines of a file: where that goes on.
fn read_note() -> &'static Regex {
    static NOTE: OnceLock<Regex> = OnceLock::new();
    NOTE.get_or_init(|| {
        Regex::new(r"\n\n\[(?:Showing lines|\d+ more lines in file).* Use offset=\d+ to continue\.\]$")
            .unwrap()
    })
}

/// A file a message came with, as Pi names it there.
fn file_tag() -> &'static Regex {
    static FILE: OnceLock<Regex> = OnceLock::new();
    FILE.get_or_init(|| Regex::new(r#"<file name="([^"\n]+)">([^<\n]*)</file>\n?"#).unwrap())
}

/// A skill a message calls, as Pi writes it out for the model.
fn skill_tag() -> &'static Regex {
    static SKILL: OnceLock<Regex> = OnceLock::new();
    SKILL.get_or_init(|| {
        Regex::new(r#"(?s)<skill name="([^"\n]+)" location="[^"\n]*">\n.*?\n</skill>(\n\n)?"#).unwrap()
    })
}

/// The exit code Pi appends to a command it ran.
fn exit_note() -> &'static Regex {
    static NOTE: OnceLock<Regex> = OnceLock::new();
    NOTE.get_or_init(|| Regex::new(r"\n*Command exited with code (\d+)\s*$").unwrap())
}

/// What a message of the user's says, or several of them, as they wrote it, with the pictures it has.
pub fn pi_message_text(text: &str) -> String {
    let mut pictures: Vec<String> = Vec::new();
    let without_notes = picture_note().replace_all(text, "").into_owned();
    let with_files = file_tag().replace_all(&without_notes, |captures: &regex::Captures| {
        let named = captures.get(0).map(|m| m.as_str()).unwrap_or("");
        let path = captures.get(1).map(|m| m.as_str()).unwrap_or("");
        let rest = captures.get(2).map(|m| m.as_str()).unwrap_or("");
        if !is_chat_picture(path) {
            return named.to_string();
        }
        pictures.push(path.to_string());
        // Why the model did not get it.
        if rest.is_empty() {
            String::new()
        } else {
            format!("{rest}\n")
        }
    });
    let with_skills = skill_tag().replace_all(&with_files, |captures: &regex::Captures| {
        let name = captures.get(1).map(|m| m.as_str()).unwrap_or("");
        let more = captures.get(2).map(|m| m.as_str()).unwrap_or("");
        if more.is_empty() {
            format!("/skill:{name}")
        } else {
            format!("/skill:{name} ")
        }
    });
    with_pictures(with_skills.trim(), &pictures)
}

/// The conversation of `rows`: what the user and Pi wrote, and in between the
/// tool calls Pi made one after the other, each with what came of it.
pub fn pi_items(rows: &[ChatViewRow], busy: bool) -> Vec<ChatViewItem> {
    let reader = PiReader { busy };
    items_of(rows, &reader)
}

struct PiReader {
    busy: bool,
}

impl RowReader for PiReader {
    fn message(&self, id: &str, text: &str) -> Option<ChatViewItem> {
        Some(ChatViewItem::Message {
            id: id.to_string(),
            text: pi_message_text(text),
            at: None,
            rewinds: None,
        })
    }

    fn calls(&self, use_: &ToolUse, result: Option<&ToolResult>) -> Vec<ToolCall> {
        calls_of(use_, result, self.busy)
    }
}

/// Code to see of a call, if any, in the language of the file `name`.
fn code(text: &Value, name: &str) -> Vec<ToolPart> {
    let text = text_of(text);
    if text.is_empty() {
        Vec::new()
    } else {
        vec![ToolPart::Code {
            text,
            name: name.to_string(),
        }]
    }
}

/// What an edit did to the file at `path`, by the patch Pi made of it.
fn change_of(path: &str, result: Option<&ToolResult>) -> Option<FileChange> {
    let result_fields = result
        .and_then(|result| result.result.as_ref())
        .map(fields_of)
        .unwrap_or_default();
    let patch = field_text(&result_fields, "patch");
    let lines: Vec<&str> = patch.split('\n').collect();
    let first = lines.iter().position(|line| line.starts_with("@@"))?;
    let places = &lines[first..];
    let count = |sign: &str| places.iter().filter(|line| line.starts_with(sign)).count() as i64;
    Some(FileChange {
        path: path.to_string(),
        moved_to: String::new(),
        kind: "update".to_string(),
        added: count("+"),
        removed: count("-"),
        diff: places.join("\n"),
    })
}

/// The texts an edit is to put in place of others, for which some models give one of them alone.
fn edit_parts(path: &str, input: &Fields) -> Vec<ToolPart> {
    let edits: Vec<Fields> = match input.get("edits") {
        Some(Value::Array(items)) => items.iter().map(fields_of).collect(),
        other => vec![
            other.map(fields_of).unwrap_or_default(),
            input.clone(),
        ],
    };
    edits
        .into_iter()
        .filter_map(|edit| {
            let before = field_text(&edit, "oldText");
            let after = field_text(&edit, "newText");
            (before != after).then(|| ToolPart::Edit {
                name: path.to_string(),
                before,
                after,
            })
        })
        .collect()
}

/// What a call shows as: itself, and after a script the calls that one made.
fn calls_of(use_: &ToolUse, result: Option<&ToolResult>, busy: bool) -> Vec<ToolCall> {
    let given = fields_of(&use_.input);
    let failed = result.map(|result| result.is_error).unwrap_or(false);
    let printed: &str = match result {
        None => "",
        Some(result) if result.text == "(no output)" => "",
        Some(result) => result.text.as_str(),
    };
    let output = output_parts(&Value::String(printed.to_string()), failed);
    let command = |language: ShellLanguage| -> Vec<ToolPart> {
        let (text, exit) = exit_in(printed, exit_note());
        command_parts(
            &given,
            language,
            &Value::String(text),
            failed,
            exit,
        )
    };
    let status = if failed {
        ToolStatus::Failed
    } else if result.is_none() && busy {
        ToolStatus::Running
    } else {
        ToolStatus::Done
    };
    let pictures = result
        .and_then(|result| result.pictures)
        .and_then(|count| pictured(&Value::from(count)));
    let make = |name: &str, subject: String, parts: Vec<ToolPart>| ToolCall {
        id: use_.id.clone(),
        name: name.to_string(),
        subject: first_line(&subject),
        file: None,
        lines: None,
        status,
        writing: false,
        parts,
        changes: None,
        pictures,
        began: None,
        ended: None,
    };
    let path = {
        let by_path = field_text(&given, "path");
        if !by_path.is_empty() {
            by_path
        } else {
            field_text(&given, "file_path")
        }
    };
    let file = (!path.is_empty()).then(|| path.clone());
    let tool = use_.name.as_str();
    match tool {
        "bash" => {
            let subject = field_text(&given, "command");
            vec![make("Bash", subject, command(ShellLanguage::Sh))]
        }
        "powershell" => {
            let subject = field_text(&given, "command");
            vec![make("PowerShell", subject, command(ShellLanguage::Ps1))]
        }
        "read" => {
            // Of a picture it says no more than that it is one.
            let has_pictures = result
                .and_then(|result| result.pictures)
                .map(|count| count != 0)
                .unwrap_or(false);
            let parts = if has_pictures {
                Vec::new()
            } else {
                let text = read_note().replace(printed, "");
                output_parts(&Value::String(text.into_owned()), failed)
            };
            let mut call = make("Read", path, parts);
            call.file = file;
            vec![call]
        }
        "ls" => {
            let subject = if path.is_empty() { ".".to_string() } else { path };
            let mut call = make("List", subject, output);
            call.file = file;
            vec![call]
        }
        "find" => {
            let subject = field_text(&given, "pattern");
            vec![make("Find", subject, output)]
        }
        "grep" => {
            let subject = field_text(&given, "pattern");
            vec![make("Grep", subject, output)]
        }
        "edit" => {
            if let Some(change) = change_of(&path, result) {
                return vec![change_call(&use_.id, &change, ToolStatus::Done)];
            }
            let mut parts = edit_parts(&path, &given);
            if failed {
                parts.extend(output);
            }
            let mut call = make("Edit", path, parts);
            call.file = file;
            vec![call]
        }
        "write" => {
            let mut parts = code(given.get("content").unwrap_or(&Value::Null), &path);
            if failed {
                parts.extend(output);
            }
            if result.is_none() || failed {
                let mut call = make("Write", path, parts);
                call.file = file;
                return vec![call];
            }
            let result_fields = result
                .and_then(|result| result.result.as_ref())
                .map(fields_of)
                .unwrap_or_default();
            let is_new = matches!(
                result_fields.get("newFiles"),
                Some(Value::Array(items)) if items.iter().any(|item| item.as_str() == Some(use_.id.as_str()))
            );
            if is_new {
                let content = field_text(&given, "content");
                let mut call = make("Write", path, parts);
                call.file = file;
                call.lines = new_lines(&content);
                vec![call]
            } else {
                let mut call = make("Edit", path, parts);
                call.file = file;
                vec![call]
            }
        }
        "codemode" => {
            let code_given = field_text(&given, "code");
            let mut script_parts = code(given.get("code").unwrap_or(&Value::Null), "script.js");
            script_parts.extend(output.iter().cloned());
            let script = make("Script", code_given, script_parts);
            let result_fields = result
                .and_then(|result| result.result.as_ref())
                .map(fields_of)
                .unwrap_or_default();
            let new_files = result_fields
                .get("newFiles")
                .cloned()
                .unwrap_or(Value::Null);
            let mut made: Vec<ToolCall> = Vec::new();
            for call in list_of(result_fields.get("calls").unwrap_or(&Value::Null)) {
                let nested_use = ToolUse {
                    id: field_text(&call, "id"),
                    name: field_text(&call, "name"),
                    input: call.get("arguments").cloned().unwrap_or(Value::Null),
                    began: None,
                    ended: None,
                };
                let is_error = call.get("status").and_then(Value::as_str) == Some("error");
                let came = ToolResult {
                    id: nested_use.id.clone(),
                    text: field_text(&call, "error"),
                    is_error,
                    result: Some(serde_json::json!({ "newFiles": new_files })),
                    pictures: None,
                    began: None,
                    ended: None,
                    mode: None,
                };
                let unfinished =
                    call.get("status").and_then(Value::as_str) == Some("unfinished");
                let nested = calls_of(&nested_use, if unfinished { None } else { Some(&came) }, false);
                made.extend(nested);
            }
            let mut all = vec![script];
            all.extend(made);
            all
        }
        _ => {
            let mut parts: Vec<ToolPart> = Vec::new();
            if !given.is_empty() {
                parts.push(input_part(&given));
            }
            parts.extend(output);
            vec![make(&tool_name(&use_.name), subject_of(&given), parts)]
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn skill(name: &str, after: &str) -> String {
        [
            format!(r#"<skill name="{name}" location="/me/skills/{name}/SKILL.md">"#),
            format!("References are relative to /me/skills/{name}."),
            String::new(),
            "# How to".to_string(),
            "</skill>".to_string(),
        ]
        .join("\n")
            + after
    }

    #[test]
    fn a_message_names_pictures_after_its_text() {
        assert_eq!(
            pi_message_text("<file name=\"/me/a shot.png\"></file>\nLook at this"),
            "Look at this @\"/me/a shot.png\""
        );
        let original = "[Image: original 4000x3000, displayed at 2000x1500. Multiply coordinates by 2.00 to map to original image.]";
        assert_eq!(
            pi_message_text(&format!(
                "<file name=\"/me/a.png\">{original}</file>\n<file name=\"/me/b.webp\"></file>\nBoth, please"
            )),
            "Both, please @/me/a.png @/me/b.webp"
        );
        assert_eq!(
            pi_message_text(&format!(
                "<file name=\"/me/a.gif\"></file>\nThis\n\n[Image converted from image/gif to image/png.]\n{original}"
            )),
            "This @/me/a.gif"
        );
        assert_eq!(pi_message_text("<file name=\"/me/a.png\"></file>\n"), "@/me/a.png");
    }

    #[test]
    fn a_message_tells_of_a_picture_the_model_did_not_get() {
        let omitted = "[Image omitted: could not be resized below the inline image size limit.]";
        assert_eq!(
            pi_message_text(&format!("<file name=\"/me/a.png\">{omitted}</file>\nThis")),
            format!("{omitted}\nThis @/me/a.png")
        );
        let file = "<file name=\"/me/notes.txt\">\nsome notes\n</file>\nSum them up";
        assert_eq!(pi_message_text(file), file);
    }

    #[test]
    fn a_message_names_a_skill_it_calls() {
        assert_eq!(
            pi_message_text(&skill("review", "\n\nonly the tests")),
            "/skill:review only the tests"
        );
        assert_eq!(pi_message_text(&skill("review", "")), "/skill:review");
        assert_eq!(
            pi_message_text(&format!("First\n\n{}\n\nLast", skill("review", "\n\nthis"))),
            "First\n\n/skill:review this\n\nLast"
        );
    }

    fn calls_of_tool(
        name: &str,
        input: Value,
        result: Option<Value>,
        busy: bool,
    ) -> Vec<ToolCall> {
        let mut rows = vec![ChatViewRow {
            id: "1".into(),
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
            uses: Some(vec![ToolUse {
                id: "c1".into(),
                name: name.into(),
                input,
                began: None,
                ended: None,
            }]),
            results: None,
        }];
        if let Some(result) = result {
            let mut object = serde_json::Map::new();
            object.insert("id".into(), json!("c1"));
            object.insert("text".into(), json!(""));
            object.insert("isError".into(), json!(false));
            if let Value::Object(more) = result {
                for (key, value) in more {
                    object.insert(key, value);
                }
            }
            rows.push(ChatViewRow {
                id: "2".into(),
                role: RowRole::User,
                text: String::new(),
                at: None,
                rewinds: None,
                began: None,
                ended: None,
                level: None,
                detail: None,
                took: None,
                asked: None,
                uses: None,
                results: Some(vec![serde_json::from_value(Value::Object(object)).unwrap()]),
            });
        }
        let items = pi_items(&rows, busy);
        match items.into_iter().next() {
            Some(ChatViewItem::Calls { calls, .. }) => calls,
            _ => Vec::new(),
        }
    }

    #[test]
    fn a_call_runs_until_something_came_of_it() {
        let input = json!({ "command": "pnpm test" });
        assert_eq!(calls_of_tool("bash", input.clone(), None, true)[0].status, ToolStatus::Running);
        assert_eq!(calls_of_tool("bash", input.clone(), None, false)[0].status, ToolStatus::Done);
        assert_eq!(
            calls_of_tool("bash", input.clone(), Some(json!({"text":"ok"})), true)[0].status,
            ToolStatus::Done
        );
        assert_eq!(
            calls_of_tool(
                "bash",
                input,
                Some(json!({"text":"Command aborted","isError":true})),
                true
            )[0]
                .status,
            ToolStatus::Failed
        );
    }

    #[test]
    fn a_call_has_the_command_and_what_it_printed() {
        let call = &calls_of_tool(
            "bash",
            json!({"command":"pnpm test\necho done"}),
            Some(json!({"text":"ok\n"})),
            true,
        )[0];
        assert_eq!(call.id, "c1");
        assert_eq!(call.name, "Bash");
        assert_eq!(call.subject, "pnpm test");
        assert_eq!(call.file, None);
        assert_eq!(call.lines, None);
        assert_eq!(call.status, ToolStatus::Done);
        assert_eq!(
            call.parts,
            vec![
                ToolPart::Command {
                    text: "pnpm test\necho done".into(),
                    language: ShellLanguage::Sh,
                    purpose: None,
                },
                ToolPart::Output {
                    text: "ok".into(),
                    failed: false,
                    exit: None,
                },
            ]
        );
        let silent = calls_of_tool("bash", json!({"command":"true"}), Some(json!({"text":"(no output)"})), true);
        assert_eq!(silent[0].parts.len(), 1);
        let failed = calls_of_tool(
            "bash",
            json!({"command":"false"}),
            Some(json!({"text":"It broke\n\nCommand exited with code 2","isError":true})),
            true,
        );
        assert_eq!(failed[0].status, ToolStatus::Failed);
        assert_eq!(
            failed[0].parts[1],
            ToolPart::Output {
                text: "It broke".into(),
                failed: true,
                exit: Some(2),
            }
        );
        let powershell = calls_of_tool("powershell", json!({"command":"dir"}), None, true);
        assert_eq!(powershell[0].name, "PowerShell");
        assert_eq!(
            powershell[0].parts,
            vec![ToolPart::Command {
                text: "dir".into(),
                language: ShellLanguage::Ps1,
                purpose: None,
            }]
        );
    }

    #[test]
    fn a_call_has_the_file_it_is_about() {
        let read = &calls_of_tool("read", json!({"path":"src/app.ts"}), Some(json!({"text":"let a"})), true)[0];
        assert_eq!(read.name, "Read");
        assert_eq!(read.subject, "src/app.ts");
        assert_eq!(read.file.as_deref(), Some("src/app.ts"));
        assert_eq!(
            read.parts,
            vec![ToolPart::Output {
                text: "let a".into(),
                failed: false,
                exit: None,
            }]
        );
        assert_eq!(
            calls_of_tool("read", json!({"file_path":"/w/app.ts"}), None, true)[0].file.as_deref(),
            Some("/w/app.ts")
        );
        let ls = &calls_of_tool("ls", json!({}), None, true)[0];
        assert_eq!(ls.name, "List");
        assert_eq!(ls.subject, ".");
        assert_eq!(ls.file, None);
        let ls_src = &calls_of_tool("ls", json!({"path":"src"}), None, true)[0];
        assert_eq!(ls_src.subject, "src");
        assert_eq!(ls_src.file.as_deref(), Some("src"));
        let find = &calls_of_tool("find", json!({"pattern":"*.ts","path":"src"}), None, true)[0];
        assert_eq!(find.name, "Find");
        assert_eq!(find.subject, "*.ts");
        let grep = &calls_of_tool("grep", json!({"pattern":"TODO"}), None, true)[0];
        assert_eq!(grep.name, "Grep");
        assert_eq!(grep.subject, "TODO");
    }

    #[test]
    fn a_read_leaves_out_where_pi_says_it_goes_on() {
        for note in [
            "[Showing lines 1-1 of 9. Use offset=2 to continue.]",
            "[Showing lines 1-1 of 9 (50.0KB limit). Use offset=2 to continue.]",
            "[8 more lines in file. Use offset=2 to continue.]",
        ] {
            let read = calls_of_tool(
                "read",
                json!({"path":"a.ts"}),
                Some(json!({"text": format!("let a\n\n{note}")})),
                true,
            );
            assert_eq!(
                read[0].parts,
                vec![ToolPart::Output {
                    text: "let a".into(),
                    failed: false,
                    exit: None,
                }]
            );
        }
    }

    #[test]
    fn a_read_has_the_pictures_that_came_of_it() {
        let read = calls_of_tool(
            "read",
            json!({"path":"a.png"}),
            Some(json!({"text":"Read image file [image/png]","pictures":1})),
            true,
        );
        assert_eq!(read[0].name, "Read");
        assert_eq!(read[0].file.as_deref(), Some("a.png"));
        assert_eq!(read[0].pictures, Some(1));
        assert!(read[0].parts.is_empty());
        let mcp = calls_of_tool(
            "mcp__shots__both",
            json!({}),
            Some(json!({"text":"Here.","pictures":2})),
            true,
        );
        assert_eq!(mcp[0].pictures, Some(2));
        assert_eq!(
            mcp[0].parts,
            vec![ToolPart::Output {
                text: "Here.".into(),
                failed: false,
                exit: None,
            }]
        );
    }

    #[test]
    fn an_edit_has_what_it_did_by_the_patch_pi_made() {
        let patch = "--- a.ts\n+++ a.ts\n@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n+and a half\n three\n";
        let input = json!({"path":"a.ts","edits":[{"oldText":"two","newText":"TWO\nand a half"}]});
        let calls = calls_of_tool(
            "edit",
            input,
            Some(json!({"text":"Successfully replaced 1 block","result":{"patch":patch}})),
            true,
        );
        assert_eq!(calls.len(), 1);
        let call = &calls[0];
        assert_eq!(call.name, "Edit");
        assert_eq!(call.subject, "a.ts");
        assert_eq!(call.file.as_deref(), Some("a.ts"));
        assert_eq!(call.lines, Some(LineCount { added: 2, removed: 1 }));
        assert_eq!(call.status, ToolStatus::Done);
        assert_eq!(
            call.parts,
            vec![ToolPart::Patch {
                patch: "--- a/a.ts\n+++ b/a.ts\n@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n+and a half\n three\n".into(),
            }]
        );
    }

    #[test]
    fn an_edit_shows_what_it_is_to_do_and_where_it_failed() {
        let edits = json!([{"oldText":"one","newText":"1"},{"oldText":"two","newText":"2"}]);
        let parts = vec![
            ToolPart::Edit {
                name: "a.ts".into(),
                before: "one".into(),
                after: "1".into(),
            },
            ToolPart::Edit {
                name: "a.ts".into(),
                before: "two".into(),
                after: "2".into(),
            },
        ];
        let running = calls_of_tool("edit", json!({"path":"a.ts","edits":edits}), None, true);
        assert_eq!(running[0].lines, None);
        assert_eq!(running[0].parts, parts);
        let failed = calls_of_tool(
            "edit",
            json!({"path":"a.ts","edits":edits}),
            Some(json!({"text":"Not found.","isError":true})),
            true,
        );
        assert_eq!(failed[0].status, ToolStatus::Failed);
        let mut expected = parts.clone();
        expected.push(ToolPart::Output {
            text: "Not found.".into(),
            failed: true,
            exit: None,
        });
        assert_eq!(failed[0].parts, expected);
        for one in [json!({"edits":{"oldText":"one","newText":"1"}}), json!({"oldText":"one","newText":"1"})] {
            let mut input = json!({"path":"a.ts"});
            if let Value::Object(map) = one {
                for (key, value) in map {
                    input.as_object_mut().unwrap().insert(key, value);
                }
            }
            let call = calls_of_tool("edit", input, None, true);
            assert_eq!(call[0].parts, vec![parts[0].clone()]);
        }
    }

    #[test]
    fn a_write_is_new_where_the_extension_saw_that_it_is() {
        let input = json!({"path":"new.ts","content":"let a\n"});
        let parts = vec![ToolPart::Code {
            text: "let a\n".into(),
            name: "new.ts".into(),
        }];
        let text = "Successfully wrote to new.ts";
        let new = calls_of_tool(
            "write",
            input.clone(),
            Some(json!({"text":text,"result":{"newFiles":["c1"]}})),
            true,
        );
        assert_eq!(new[0].name, "Write");
        assert_eq!(new[0].subject, "new.ts");
        assert_eq!(new[0].file.as_deref(), Some("new.ts"));
        assert_eq!(new[0].lines, Some(LineCount { added: 1, removed: 0 }));
        assert_eq!(new[0].parts, parts);
        let old = calls_of_tool("write", input.clone(), Some(json!({"text":text})), true);
        assert_eq!(old[0].name, "Edit");
        assert_eq!(old[0].lines, None);
        assert_eq!(old[0].parts, parts);
        let running = calls_of_tool("write", input.clone(), None, true);
        assert_eq!(running[0].name, "Write");
        assert_eq!(running[0].lines, None);
        assert_eq!(running[0].parts, parts);
        let failed = calls_of_tool(
            "write",
            input,
            Some(json!({"text":"EACCES","isError":true})),
            true,
        );
        assert_eq!(failed[0].parts.len(), 2);
    }

    #[test]
    fn a_script_has_the_calls_it_made_after_it() {
        let calls = json!([
            {"id":"c1/1","name":"read","arguments":{"path":"a.ts"},"status":"ok"},
            {"id":"c1/2","name":"bash","arguments":{"command":"false"},"status":"error","error":"exit 1"},
            {"id":"c1/3","name":"write","argumentsBytes":90000,"status":"unfinished"},
            {"id":"c1/4","name":"write","arguments":{"path":"b.ts","content":"let b"},"status":"ok"}
        ]);
        let result = json!({"calls":calls,"newFiles":["c1/4"]});
        let code = "await tools.read({ path: \"a.ts\" })";
        let all = calls_of_tool(
            "codemode",
            json!({"code":code}),
            Some(json!({"text":"done","result":result})),
            true,
        );
        assert_eq!(all.len(), 5);
        assert_eq!(all[0].name, "Script");
        assert_eq!(all[0].subject, code);
        assert_eq!(
            all[0].parts,
            vec![
                ToolPart::Code {
                    text: code.into(),
                    name: "script.js".into(),
                },
                ToolPart::Output {
                    text: "done".into(),
                    failed: false,
                    exit: None,
                },
            ]
        );
        assert_eq!(all[1].id, "c1/1");
        assert_eq!(all[1].name, "Read");
        assert_eq!(all[1].subject, "a.ts");
        assert_eq!(all[1].status, ToolStatus::Done);
        assert_eq!(all[1].parts, vec![]);
        assert_eq!(all[2].id, "c1/2");
        assert_eq!(all[2].name, "Bash");
        assert_eq!(all[2].status, ToolStatus::Failed);
        assert_eq!(
            all[2].parts,
            vec![
                ToolPart::Command {
                    text: "false".into(),
                    language: ShellLanguage::Sh,
                    purpose: None,
                },
                ToolPart::Output {
                    text: "exit 1".into(),
                    failed: true,
                    exit: None,
                },
            ]
        );
        assert_eq!(all[3].id, "c1/3");
        assert_eq!(all[3].name, "Write");
        assert_eq!(all[3].subject, "");
        assert_eq!(all[3].status, ToolStatus::Done);
        assert_eq!(all[3].lines, None);
        assert_eq!(all[3].parts, vec![]);
        assert_eq!(all[4].id, "c1/4");
        assert_eq!(all[4].name, "Write");
        assert_eq!(all[4].subject, "b.ts");
        assert_eq!(all[4].lines, Some(LineCount { added: 1, removed: 0 }));
    }

    #[test]
    fn any_other_tool_has_what_it_was_given() {
        let mcp = calls_of_tool(
            "mcp__github__get_issue",
            json!({"title":"Bug"}),
            Some(json!({"text":"open"})),
            true,
        );
        assert_eq!(mcp[0].name, "github: get_issue");
        assert_eq!(mcp[0].subject, "Bug");
        let mut map = serde_json::Map::new();
        map.insert("title".into(), json!("Bug"));
        assert_eq!(
            mcp[0].parts,
            vec![
                ToolPart::Input { input: map },
                ToolPart::Output {
                    text: "open".into(),
                    failed: false,
                    exit: None,
                },
            ]
        );
        assert_eq!(
            calls_of_tool("todo", json!({}), Some(json!({"text":"empty"})), true)[0]
                .parts
                .len(),
            1
        );
    }

    #[test]
    fn a_call_has_when_it_began_and_was_done() {
        let cases: [(Option<f64>, Option<f64>); 3] = [
            (Some(10.0), Some(90.0)),
            (None, None),
            (None, Some(90.0)),
        ];
        let mut rows: Vec<ChatViewRow> = Vec::new();
        for (at, (began, ended)) in cases.iter().enumerate() {
            let id = format!("c{at}");
            rows.push(ChatViewRow {
                id: format!("{id}/1"),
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
                uses: Some(vec![ToolUse {
                    id: id.clone(),
                    name: "ls".into(),
                    input: json!({}),
                    began: *began,
                    ended: None,
                }]),
                results: None,
            });
            rows.push(ChatViewRow {
                id: format!("{id}/2"),
                role: RowRole::User,
                text: String::new(),
                at: None,
                rewinds: None,
                began: None,
                ended: None,
                level: None,
                detail: None,
                took: None,
                asked: None,
                uses: None,
                results: Some(vec![ToolResult {
                    id,
                    text: String::new(),
                    is_error: false,
                    result: None,
                    pictures: None,
                    began: None,
                    ended: *ended,
                    mode: None,
                }]),
            });
        }
        let calls: Vec<ToolCall> = pi_items(&rows, false)
            .into_iter()
            .filter_map(|item| match item {
                ChatViewItem::Calls { calls, .. } => Some(calls),
                _ => None,
            })
            .flatten()
            .collect();
        let got: Vec<(Option<f64>, Option<f64>)> =
            calls.iter().map(|call| (call.began, call.ended)).collect();
        assert_eq!(
            got,
            vec![(Some(10.0), Some(90.0)), (None, None), (None, None)]
        );
    }

    #[test]
    fn has_what_the_user_and_pi_wrote_around_the_calls() {
        let items = pi_items(
            &[
                ChatViewRow {
                    id: "1".into(),
                    role: RowRole::User,
                    text: "<file name=\"/me/a.png\"></file>\nLook".into(),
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
                },
                ChatViewRow {
                    id: "2".into(),
                    role: RowRole::Assistant,
                    text: "I look.".into(),
                    at: None,
                    rewinds: None,
                    began: None,
                    ended: None,
                    level: None,
                    detail: None,
                    took: None,
                    asked: None,
                    uses: Some(vec![ToolUse {
                        id: "c1".into(),
                        name: "ls".into(),
                        input: json!({}),
                        began: None,
                        ended: None,
                    }]),
                    results: None,
                },
                ChatViewRow {
                    id: "3".into(),
                    role: RowRole::User,
                    text: String::new(),
                    at: None,
                    rewinds: None,
                    began: None,
                    ended: None,
                    level: None,
                    detail: None,
                    took: None,
                    asked: None,
                    uses: None,
                    results: Some(vec![ToolResult {
                        id: "c1".into(),
                        text: "a.ts".into(),
                        is_error: false,
                        result: None,
                        pictures: None,
                        began: None,
                        ended: None,
                        mode: None,
                    }]),
                },
                ChatViewRow {
                    id: "4".into(),
                    role: RowRole::Compacted,
                    text: "What came before.".into(),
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
                },
                ChatViewRow {
                    id: "5".into(),
                    role: RowRole::Stopped,
                    text: String::new(),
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
                },
            ],
            false,
        );
        assert_eq!(items.len(), 5);
        assert_eq!(
            items[0],
            ChatViewItem::Message {
                id: "1".into(),
                text: "Look @/me/a.png".into(),
                at: None,
                rewinds: None
            }
        );
        assert_eq!(
            items[1],
            ChatViewItem::Prose {
                id: "2".into(),
                text: "I look.".into()
            }
        );
        match &items[2] {
            ChatViewItem::Calls { calls, .. } => {
                assert_eq!(calls[0].name, "List");
                assert_eq!(calls[0].status, ToolStatus::Done);
            }
            other => panic!("unexpected item: {other:?}"),
        }
        assert_eq!(
            items[3],
            ChatViewItem::Compacted {
                id: "4".into(),
                summary: "What came before.".into()
            }
        );
        assert!(matches!(items[4], ChatViewItem::Stopped { .. }));
    }
}
