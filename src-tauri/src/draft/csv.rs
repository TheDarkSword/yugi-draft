use std::fmt::Write as _;

/// A card line of a cube list as `YGOPRODeck` exports it: `code,"name",type,quantity`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CsvCard {
    pub code: Option<u32>,
    pub name: String,
}

/// Splits one line into fields; quoted fields may hold commas and `""` for a quote.
fn fields(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut field = String::new();
    let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match (c, quoted) {
            ('"', true) if chars.peek() == Some(&'"') => {
                field.push('"');
                chars.next();
            }
            ('"', _) => quoted = !quoted,
            (',', false) => out.push(std::mem::take(&mut field)),
            _ => field.push(c),
        }
    }
    out.push(field);
    out
}

/// Every card line of the file. It may start with a byte order mark, end lines with CR (as
/// `YGOPRODeck` does), LF or CRLF, and have a header; the quantity does not matter.
#[must_use]
pub fn parse(text: &str) -> Vec<CsvCard> {
    text.trim_start_matches('\u{feff}')
        .split(['\r', '\n'])
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .filter_map(|line| {
            let fields = fields(line);
            let code = fields.first()?.trim();
            let name = fields.get(1).map_or("", |n| n.trim()).to_owned();
            let code = code.parse().ok();
            (code.is_some() || !name.is_empty())
                .then_some(CsvCard { code, name })
                .filter(|card| card.code.is_some() || !looks_like_header(&card.name))
        })
        .collect()
}

fn looks_like_header(name: &str) -> bool {
    name.eq_ignore_ascii_case("name") || name.eq_ignore_ascii_case("card name")
}

/// The list in `YGOPRODeck`'s own format, so it imports there too: a byte order mark, then
/// `code,"name",type,1` per card, each line ended by CR.
#[must_use]
pub fn write<'a>(cards: impl IntoIterator<Item = (u32, &'a str, &'a str)>) -> String {
    let mut out = String::from('\u{feff}');
    for (code, name, kind) in cards {
        let _ = write!(out, "{code},\"{}\",{kind},1\r", name.replace('"', "\"\""));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_ygoprodeck_export_and_its_variants() {
        let text = "\u{feff}70832512,\"Absolute Crusader\",Effect Monster,1\r17573739,\"Alector, Sovereign of Birds\",Effect Monster,1\r";
        assert_eq!(
            parse(text),
            [
                CsvCard {
                    code: Some(70_832_512),
                    name: "Absolute Crusader".into()
                },
                CsvCard {
                    code: Some(17_573_739),
                    name: "Alector, Sovereign of Birds".into()
                },
            ]
        );
        let other = "id,name,type,quantity\r\n1,\"Say \"\"Hi\"\"\",Normal Spell,3\n\nx,\"Unknown Card\",Trap,1\n";
        assert_eq!(
            parse(other),
            [
                CsvCard {
                    code: Some(1),
                    name: "Say \"Hi\"".into()
                },
                CsvCard {
                    code: None,
                    name: "Unknown Card".into()
                },
            ]
        );
    }

    #[test]
    fn writes_what_it_reads() {
        let text = write([
            (1, "Say \"Hi\"", "Normal Spell"),
            (2, "A, B", "Effect Monster"),
        ]);
        assert!(text.starts_with('\u{feff}') && text.ends_with("Effect Monster,1\r"));
        let names: Vec<String> = parse(&text).into_iter().map(|c| c.name).collect();
        assert_eq!(names, ["Say \"Hi\"", "A, B"]);
    }
}
