use std::{
    fs::OpenOptions,
    io::{self, Write as _},
    path::{Path, PathBuf},
};

use super::Sections;
use crate::ydk;

const MAX_STEM: usize = 100;
const RESERVED: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    Written(PathBuf),
    Exists(PathBuf),
}

/// A file name that is valid on Windows and Linux for the deck's name.
#[must_use]
pub fn file_name(deck_name: &str) -> String {
    let cleaned: String = deck_name
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .take(MAX_STEM)
        .collect();
    let mut stem = cleaned.trim().trim_end_matches(['.', ' ']).to_owned();
    if stem.is_empty() {
        stem = "deck".into();
    }
    let device = stem.split('.').next().unwrap_or_default();
    if RESERVED.iter().any(|r| r.eq_ignore_ascii_case(device)) {
        stem.insert(0, '_');
    }
    format!("{stem}.ydk")
}

/// Never replaces an existing file unless `overwrite` is set.
pub fn to_folder(
    folder: &Path,
    deck_name: &str,
    sections: &Sections,
    overwrite: bool,
) -> io::Result<Outcome> {
    std::fs::create_dir_all(folder)?;
    let path = folder.join(file_name(deck_name));
    let mut options = OpenOptions::new();
    options.write(true);
    if overwrite {
        options.create(true).truncate(true);
    } else {
        options.create_new(true);
    }
    let mut file = match options.open(&path) {
        Ok(file) => file,
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => return Ok(Outcome::Exists(path)),
        Err(err) => return Err(err),
    };
    file.write_all(ydk::write(sections).as_bytes())?;
    file.sync_all()?;
    Ok(Outcome::Written(path))
}

/// For "Save as": the system dialog has already asked about replacing the file.
pub fn to_path(path: &Path, sections: &Sections) -> io::Result<PathBuf> {
    let path = if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("ydk"))
    {
        path.to_owned()
    } else {
        let mut name = path.as_os_str().to_owned();
        name.push(".ydk");
        PathBuf::from(name)
    };
    std::fs::write(&path, ydk::write(sections))?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn deck() -> Sections {
        Sections {
            main: vec![89_631_139, 89_631_139],
            extra: vec![],
            side: vec![83_764_718],
        }
    }

    #[test]
    fn file_names_are_safe_everywhere() {
        assert_eq!(
            file_name("Drago Bianco · Ep. 2"),
            "Drago Bianco · Ep. 2.ydk"
        );
        assert_eq!(
            file_name("a/b\\c:d*e?f\"g<h>i|j"),
            "a_b_c_d_e_f_g_h_i_j.ydk"
        );
        assert_eq!(file_name("  Deck finale.  "), "Deck finale.ydk");
        assert_eq!(file_name("..."), "deck.ydk");
        assert_eq!(file_name("con"), "_con.ydk");
        assert_eq!(file_name("Aux.v2"), "_Aux.v2.ydk");
        assert_eq!(file_name("Console"), "Console.ydk");
        assert_eq!(file_name(&"x".repeat(300)).len(), MAX_STEM + 4);
    }

    #[test]
    fn asks_before_replacing_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("Yugi-Draft").join("Deck");
        let first = to_folder(&folder, "Drago", &deck(), false).unwrap();
        let path = folder.join("Drago.ydk");
        assert_eq!(first, Outcome::Written(path.clone()));
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "#created by Yugi-Draft\r\n#main\r\n89631139\r\n89631139\r\n#extra\r\n!side\r\n83764718\r\n"
        );

        let empty = Sections::default();
        assert_eq!(
            to_folder(&folder, "Drago", &empty, false).unwrap(),
            Outcome::Exists(path.clone())
        );
        assert!(std::fs::read_to_string(&path).unwrap().contains("89631139"));
        assert_eq!(
            to_folder(&folder, "Drago", &empty, true).unwrap(),
            Outcome::Written(path.clone())
        );
        assert!(!std::fs::read_to_string(&path).unwrap().contains("89631139"));
    }

    #[test]
    fn save_as_adds_the_extension() {
        let dir = tempfile::tempdir().unwrap();
        let written = to_path(&dir.path().join("mio deck"), &deck()).unwrap();
        assert_eq!(written, dir.path().join("mio deck.ydk"));
        assert!(written.is_file());
        let kept = to_path(&dir.path().join("x.YDK"), &deck()).unwrap();
        assert_eq!(kept, dir.path().join("x.YDK"));
    }
}
