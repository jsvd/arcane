use std::collections::HashMap;
use std::fmt::Write;

use anyhow::{bail, Result};

use super::new::TEMPLATE_DIR;

/// Print a guide or one section of it, or list all guides.
pub fn run(page: Option<String>) -> Result<()> {
    print!("{}", match page {
        Some(page) => read(&page)?,
        None => list(),
    });
    Ok(())
}

/// The guides of a new project, by name.
fn guides() -> Vec<(&'static str, String)> {
    let folder = TEMPLATE_DIR.get_dir("docs").expect("the template has guides");
    let mut guides: Vec<_> = folder.files().filter_map(|file| {
        let name = file.path().file_name()?.to_str()?.strip_suffix(".md")?;
        Some((name, file.contents_utf8()?.replace("\r\n", "\n")))
    }).collect();
    guides.sort();
    guides
}

fn list() -> String {
    let mut text = String::from("Guides of this version. `arcane docs <name>` prints one, `arcane docs <name>#<section>` a part of it.\n\n");
    for (name, guide) in guides() {
        let headings = headings(&guide);
        let title = headings.first().map_or(name, |heading| heading.title);
        let sections: Vec<_> = headings.iter().filter(|heading| heading.level == 2).map(|heading| heading.slug.as_str()).collect();
        writeln!(text, "{name} — {title}\n    {}", sections.join(", ")).unwrap();
    }
    text + "\nFunctions and types: `arcane api`\n"
}

/// `page` can be a link as the guides have them, such as `docs/saves.md#test-it`.
fn read(page: &str) -> Result<String> {
    let (name, section) = page.split_once('#').map_or((page, None), |(name, section)| (name, Some(section)));
    let name = name.trim_start_matches("./").trim_start_matches("docs/").trim_end_matches(".md");
    let guides = guides();
    let Some((_, guide)) = guides.iter().find(|(other, _)| *other == name) else {
        return search(name, &guides);
    };
    let Some(section) = section else { return Ok(guide.clone()) };

    let headings = headings(guide);
    let Some(at) = headings.iter().position(|heading| heading.slug == section) else {
        let slugs: Vec<_> = headings.iter().map(|heading| heading.slug.as_str()).collect();
        bail!("The guide {name} has no section #{section}. It has: {}", slugs.join(", "));
    };
    let start = headings[at].line;
    let end = headings[at + 1..].iter().find(|other| other.level <= headings[at].level).map_or(usize::MAX, |other| other.line);
    let lines: Vec<_> = guide.lines().skip(start).take(end - start).collect();
    Ok(lines.join("\n").trim_end().to_string() + "\n")
}

/// The sections that have a word which is not the name of a guide. An error if there are none.
fn search(name: &str, guides: &[(&str, String)]) -> Result<String> {
    let mut message = format!("No guide is called {name:?}.");
    let similar = similar(name, guides.iter().map(|(name, _)| *name));
    if !similar.is_empty() {
        write!(message, " Similar: {}.", similar.join(", ")).unwrap();
    }
    let word = name.to_lowercase();
    let mut places = Vec::new();
    for (guide, text) in guides {
        let headings = headings(text);
        for (line, content) in text.lines().enumerate() {
            if word.is_empty() || !content.to_lowercase().contains(&word) {
                continue;
            }
            let section = headings.iter().rfind(|heading| heading.line <= line);
            let place = section.map_or(guide.to_string(), |heading| format!("{guide}#{}", heading.slug));
            if places.last() != Some(&place) {
                places.push(place);
            }
        }
    }
    if places.is_empty() {
        bail!("{message} No guide has the word either. `arcane docs` lists all");
    }
    const MOST: usize = 12;
    message += " These sections have the word:\n";
    for place in places.iter().take(MOST) {
        writeln!(message, "  arcane docs {place}").unwrap();
    }
    if places.len() > MOST {
        writeln!(message, "  and {} more", places.len() - MOST).unwrap();
    }
    Ok(message)
}

struct Heading<'a> {
    line: usize,
    level: usize,
    title: &'a str,
    /// What a link to it says after the `#`, as on GitHub.
    slug: String,
}

fn headings(text: &str) -> Vec<Heading<'_>> {
    let mut found = Vec::new();
    let mut seen: HashMap<String, usize> = HashMap::new();
    let mut fence: Option<&str> = None;
    for (line, content) in text.lines().enumerate() {
        let start = content.trim_start();
        let ticks = &start[..start.len() - start.trim_start_matches('`').len()];
        if let Some(open) = fence {
            if ticks.len() >= open.len() && start.trim_end() == ticks {
                fence = None;
            }
            continue;
        }
        if ticks.len() >= 3 {
            fence = Some(ticks);
            continue;
        }
        let level = content.len() - content.trim_start_matches('#').len();
        let Some(title) = content[level..].strip_prefix(' ').filter(|_| (1..=6).contains(&level)) else { continue };
        let slug: String = title.trim().to_lowercase().chars()
            .filter(|c| c.is_alphanumeric() || " -_".contains(*c)).map(|c| if c == ' ' { '-' } else { c }).collect();
        let count = seen.entry(slug.clone()).or_default();
        let slug = if *count == 0 { slug } else { format!("{slug}-{count}") };
        *count += 1;
        found.push(Heading { line, level, title: title.trim(), slug });
    }
    found
}

/// Names that someone may have meant, the closest first.
pub(super) fn similar<'a>(name: &str, known: impl IntoIterator<Item = &'a str>) -> Vec<&'a str> {
    let wanted = name.to_lowercase();
    let mut close: Vec<_> = known.into_iter().filter_map(|other| {
        let lower = other.to_lowercase();
        let score = strsim::jaro_winkler(&wanted, &lower);
        let part = wanted.len() >= 3 && lower.contains(&wanted);
        (part || score > 0.85).then_some((if part { score + 1.0 } else { score }, other))
    }).collect();
    close.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(b.1)));
    close.dedup();
    close.into_iter().map(|(_, name)| name).take(8).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_guide_is_listed_and_printed_as_it_is() {
        let list = list();
        let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../templates/default/docs");
        let mut count = 0;
        for file in std::fs::read_dir(folder).unwrap() {
            let path = file.unwrap().path();
            let name = path.file_stem().unwrap().to_str().unwrap();
            let text = std::fs::read_to_string(&path).unwrap().replace("\r\n", "\n");
            assert_eq!(read(name).unwrap(), text);
            assert!(list.contains(&format!("\n{name} — ")), "{name} is not in the list");
            count += 1;
        }
        assert!(count > 25, "{count}");
    }

    #[test]
    fn a_link_in_a_guide_works_as_an_argument() {
        let mut count = 0;
        for (page, text) in guides() {
            for link in text.split("](").skip(1).filter_map(|rest| rest.split(')').next()) {
                // `../` leads to the pages beside the guides
                if link.contains(':') || link.starts_with("../") || !link.contains(".md") && !link.starts_with('#') {
                    continue;
                }
                let link = if link.starts_with('#') { format!("{page}{link}") } else { link.to_string() };
                read(&link).unwrap_or_else(|error| panic!("{page}: {link}: {error}"));
                count += 1;
            }
        }
        assert!(count > 50, "{count}");
    }

    #[test]
    fn a_section_ends_where_the_next_one_of_its_level_begins() {
        let text = read("docs/taking-over.md#2-keep-a-baseline").unwrap();
        assert!(text.starts_with("## 2. Keep a baseline\n"), "{text}");
        // Comments of a shell example look like headings
        assert!(text.contains("\n# A game that reads keys"), "{text}");
        assert!(!text.contains("## 3."), "{text}");
    }

    #[test]
    fn headings_have_the_names_that_github_gives_them() {
        let text = "# `step` & Co.\n```sh\n# no\n```\n## Say it\n### Deep\n## Say it\n#no\n";
        let found: Vec<_> = headings(text).into_iter().map(|heading| (heading.line, heading.level, heading.slug)).collect();
        let expected = [(0, 1, "step--co"), (4, 2, "say-it"), (5, 3, "deep"), (6, 2, "say-it-1")];
        assert_eq!(found, expected.map(|(line, level, slug)| (line, level, slug.to_string())));
    }

    #[test]
    fn a_wrong_name_leads_to_the_right_page() {
        let error = |page: &str| read(page).unwrap_err().to_string();
        assert!(error("phisics").contains("Similar: physics"), "{}", error("phisics"));
        assert!(read("hitstop").unwrap().contains("\n  arcane docs juice#"), "a word is no mistake");
        assert!(error("saves#nothing").contains("test-it"), "{}", error("saves#nothing"));
        assert!(error("xyzzy").contains("`arcane docs` lists all"), "{}", error("xyzzy"));
    }
}
