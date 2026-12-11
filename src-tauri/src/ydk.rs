use std::fmt::Write as _;

pub const CREATED_BY: &str = "#created by Yugi-Draft";
const NEWLINE: &str = "\r\n";

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Deck {
    pub main: Vec<u32>,
    pub extra: Vec<u32>,
    pub side: Vec<u32>,
}

impl Deck {
    pub fn codes(&self) -> impl Iterator<Item = u32> + '_ {
        self.main
            .iter()
            .chain(&self.extra)
            .chain(&self.side)
            .copied()
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.main.len() + self.extra.len() + self.side.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Parsed {
    pub deck: Deck,
    pub invalid_lines: Vec<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Section {
    Main,
    Extra,
    Side,
    Unknown,
}

/// Never fails: invalid lines are reported in `invalid_lines` (1-based), while codes inside
/// unknown sections, such as `MDPro3`'s `#pickup`, are skipped.
#[must_use]
pub fn parse(text: &str) -> Parsed {
    let mut parsed = Parsed::default();
    let mut section = Section::Main;
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);

    for (index, raw) in text.lines().enumerate() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with(['#', '!']) {
            section = match line.to_ascii_lowercase().as_str() {
                "#main" => Section::Main,
                "#extra" => Section::Extra,
                "!side" => Section::Side,
                // A header with spaces is a comment (`#created by …`) and keeps the current section.
                _ if line.contains(char::is_whitespace) => section,
                _ => Section::Unknown,
            };
            continue;
        }
        let target = match section {
            Section::Main => &mut parsed.deck.main,
            Section::Extra => &mut parsed.deck.extra,
            Section::Side => &mut parsed.deck.side,
            Section::Unknown => continue,
        };
        match parse_code(line) {
            Some(code) => target.push(code),
            None => parsed.invalid_lines.push(index + 1),
        }
    }
    parsed
}

fn parse_code(line: &str) -> Option<u32> {
    if !line.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    line.parse().ok().filter(|&code| code > 0)
}

#[must_use]
pub fn write(deck: &Deck) -> String {
    let mut out = String::with_capacity(32 + deck.len() * 11);
    out.push_str(CREATED_BY);
    out.push_str(NEWLINE);
    for (header, codes) in [
        ("#main", &deck.main),
        ("#extra", &deck.extra),
        ("!side", &deck.side),
    ] {
        out.push_str(header);
        out.push_str(NEWLINE);
        for code in codes {
            let _ = write!(out, "{code}{NEWLINE}");
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const YGOPRODECK_DRAFT: &str = "#created by ygoprodeck.com\r\n#main\r\n1784619\r\n77007920\r\n1784619\r\n#extra\r\n66889139\r\n";

    fn deck(main: &[u32], extra: &[u32], side: &[u32]) -> Deck {
        Deck {
            main: main.to_vec(),
            extra: extra.to_vec(),
            side: side.to_vec(),
        }
    }

    #[test]
    fn reads_ygoprodeck_draft() {
        let parsed = parse(YGOPRODECK_DRAFT);
        assert_eq!(
            parsed.deck,
            deck(&[1_784_619, 77_007_920, 1_784_619], &[66_889_139], &[])
        );
        assert_eq!(parsed.invalid_lines, Vec::<usize>::new());
    }

    #[test]
    fn accepts_lf_bom_and_blank_lines() {
        let parsed = parse("\u{feff}#main\n\n89631139\n  46986414  \n!side\n83764718\n");
        assert_eq!(
            parsed.deck,
            deck(&[89_631_139, 46_986_414], &[], &[83_764_718])
        );
    }

    #[test]
    fn skips_mdpro3_extra_sections() {
        let text = "#created by MDPro3\n#main\n89631139\n#extra\n!side\n83764718\n#pickup\n89631139\n#case\n1080001\n";
        assert_eq!(parse(text).deck, deck(&[89_631_139], &[], &[83_764_718]));
    }

    #[test]
    fn reports_invalid_lines() {
        let parsed = parse("#main\n89631139\nDark Magician\n0\n12a4\n99999999999\n46986414\n");
        assert_eq!(parsed.deck.main, [89_631_139, 46_986_414]);
        assert_eq!(parsed.invalid_lines, [3, 4, 5, 6]);
    }

    #[test]
    fn writes_crlf_with_all_sections() {
        let text = write(&deck(&[89_631_139, 89_631_139], &[], &[83_764_718]));
        assert_eq!(
            text,
            "#created by Yugi-Draft\r\n#main\r\n89631139\r\n89631139\r\n#extra\r\n!side\r\n83764718\r\n"
        );
    }

    #[test]
    fn write_then_parse_round_trips() {
        let original = deck(
            &[89_631_139, 46_986_414, 46_986_414],
            &[66_889_139],
            &[83_764_718],
        );
        let parsed = parse(&write(&original));
        assert_eq!(parsed.deck, original);
        assert_eq!(parsed.invalid_lines, Vec::<usize>::new());
        assert_eq!(parsed.deck.codes().count(), original.len());
    }
}
