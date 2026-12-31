//! Which of the 12 languages the phone shows in, matching
//! `languageFor` in `src/shared/i18n/languages.ts`.

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Language {
    En,
    De,
    Es,
    Fr,
    It,
    PtBr,
    Ru,
    Tr,
    ZhCn,
    ZhTw,
    Ja,
    Ko,
}

/// The 12 languages in the desktop's order, with their BCP 47 tags.
pub const LANGUAGES: [(&str, Language); 12] = [
    ("en", Language::En),
    ("de", Language::De),
    ("es", Language::Es),
    ("fr", Language::Fr),
    ("it", Language::It),
    ("pt-BR", Language::PtBr),
    ("ru", Language::Ru),
    ("tr", Language::Tr),
    ("zh-CN", Language::ZhCn),
    ("zh-TW", Language::ZhTw),
    ("ja", Language::Ja),
    ("ko", Language::Ko),
];

impl Language {
    pub fn tag(self) -> &'static str {
        LANGUAGES
            .iter()
            .find(|(_, language)| *language == self)
            .map(|(tag, _)| *tag)
            .unwrap_or("en")
    }

    pub fn parse_choice(text: &str) -> Option<Language> {
        LANGUAGES
            .iter()
            .find(|(tag, _)| *tag == text)
            .map(|(_, language)| *language)
    }
}

fn read_in(tag: &str) -> String {
    let lower = tag.to_lowercase();
    let mut parts = lower.split(['-', '_']);
    let language = parts.next().unwrap_or("");
    if language != "zh" {
        return language.to_string();
    }
    let subtags: Vec<&str> = parts.collect();
    let traditional = subtags.contains(&"hant")
        || (!subtags.contains(&"hans")
            && subtags.iter().any(|part| matches!(*part, "tw" | "hk" | "mo")));
    if traditional {
        "zh-hant".to_string()
    } else {
        "zh-hans".to_string()
    }
}

/// The language the interface shows in: the one picked, or for the system's,
/// the first preferred one Hoot comes in; English otherwise.
pub fn language_for(choice: &str, preferred: &[String]) -> Language {
    if choice != "system" {
        if let Some(language) = Language::parse_choice(choice) {
            return language;
        }
    }
    for wanted in preferred {
        let wanted = read_in(wanted);
        if let Some((_, language)) = LANGUAGES.iter().find(|(tag, _)| read_in(tag) == wanted) {
            return *language;
        }
    }
    Language::En
}
