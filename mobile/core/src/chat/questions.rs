//! Questions the agent asks and how the user answers them, port of
//! `hoot/src/renderer/lib/asked-questions.ts` and `pickedIn` / `answerText`
//! in `conversation-parts.ts`.

use std::sync::OnceLock;

use regex::Regex;

use crate::chat::plain_markdown::unmarked;
use crate::readers::parts::{answer_text, PickedAnswer};

/// What stands behind the answer an agent would pick, in Hoot's languages.
fn recommended_regex() -> &'static Regex {
    static RECOMMENDED: OnceLock<Regex> = OnceLock::new();
    RECOMMENDED.get_or_init(|| {
        Regex::new(
            r"(?i)\s*[(\[（【](?:recommended|empfohlen|recomendad[ao]|recommandée?|consigliat[ao]|おすすめ|推奨|추천|권장|рекомендуется|önerilen|推荐|推薦|建议)[)\]）】]\s*$",
        )
        .expect("valid regex")
    })
}

/// An answer that an agent offers, without the Recommended suffix it may carry.
pub fn offered(label: &str) -> (String, bool) {
    let text = recommended_regex().replace(label, "").into_owned();
    let is_recommended = text != label;
    (unmarked(&text), is_recommended)
}

/// How far the user got with the questions an agent asks.
#[derive(Clone, Debug, PartialEq)]
pub struct Progress {
    pub ask: i64,
    pub given: Vec<PickedAnswer>,
    /// The question that is open; past the last of several, where all answers are given.
    pub at: usize,
}

fn nothing() -> PickedAnswer {
    PickedAnswer {
        labels: Vec::new(),
        own: String::new(),
    }
}

/// Where the user starts, with what is picked already.
pub fn begin(ask: i64, questions: &[crate::chat::types::AskedQuestion]) -> Progress {
    let given = questions
        .iter()
        .map(|question| match &question.current {
            Some(current) => PickedAnswer {
                labels: vec![current.clone()],
                own: String::new(),
            },
            None => nothing(),
        })
        .collect();
    Progress { ask, given, at: 0 }
}

/// What the user answered to each question, empty where they did not.
pub fn answers_of(
    questions: &[crate::chat::types::AskedQuestion],
    progress: &Progress,
) -> Vec<String> {
    questions
        .iter()
        .enumerate()
        .map(|(index, question)| {
            let picked = progress.given.get(index).cloned().unwrap_or_else(nothing);
            answer_text(question, &picked)
        })
        .collect()
}

/// What comes after the open question: the next one without an answer, or the review place.
pub fn next_of(questions: &[crate::chat::types::AskedQuestion], progress: &Progress) -> usize {
    let answers = answers_of(questions, progress);
    if let Some(next) = answers
        .iter()
        .enumerate()
        .position(|(index, answer)| index > progress.at && answer.is_empty())
    {
        next
    } else {
        questions.len()
    }
}

/// Where the keys start as a question opens: at the picked answer, or the first, or `None` for own words.
pub fn start_of(
    question: &crate::chat::types::AskedQuestion,
    picked: &PickedAnswer,
) -> Option<usize> {
    let first = question
        .options
        .iter()
        .position(|option| picked.labels.contains(&option.label));
    match first {
        None if !picked.own.trim().is_empty() => None,
        None => Some(0),
        Some(index) => Some(index),
    }
}

fn give(
    progress: &Progress,
    change: impl FnOnce(PickedAnswer) -> PickedAnswer,
) -> Progress {
    let mut next = progress.clone();
    if let Some(current) = next.given.get_mut(progress.at) {
        *current = change(current.clone());
    }
    next
}

/// Picks an answer the open question offers, or unpicks it where several can be.
pub fn picked(
    questions: &[crate::chat::types::AskedQuestion],
    progress: &Progress,
    label: &str,
) -> Progress {
    let several = questions
        .get(progress.at)
        .map(|question| question.several)
        .unwrap_or(false);
    give(progress, |current| PickedAnswer {
        labels: if !several {
            vec![label.to_string()]
        } else if current.labels.iter().any(|each| each == label) {
            current.labels.into_iter().filter(|each| each != label).collect()
        } else {
            let mut labels = current.labels;
            labels.push(label.to_string());
            labels
        },
        own: if several { current.own } else { String::new() },
    })
}

/// Takes in what the user writes as their own answer to the open question.
pub fn written(
    questions: &[crate::chat::types::AskedQuestion],
    progress: &Progress,
    own: &str,
) -> Progress {
    let several = questions
        .get(progress.at)
        .map(|question| question.several)
        .unwrap_or(false);
    give(progress, |current| PickedAnswer {
        labels: if several || own.trim().is_empty() {
            current.labels
        } else {
            Vec::new()
        },
        own: own.to_string(),
    })
}

/// What such an answer was made of.
pub fn picked_in(
    question: &crate::chat::types::AskedQuestion,
    answer: &str,
) -> PickedAnswer {
    let mut labels: Vec<String> = Vec::new();
    let mut own = answer.to_string();
    for option in &question.options {
        let label = &option.label;
        if own == *label {
            labels.push(label.clone());
            own = String::new();
        } else if question.several {
            let prefix = format!("{label}, ");
            if let Some(rest) = own.strip_prefix(&prefix) {
                labels.push(label.clone());
                own = rest.to_string();
            }
        }
    }
    PickedAnswer { labels, own }
}
