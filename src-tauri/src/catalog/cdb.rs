use std::path::Path;

use rusqlite::{Connection, OpenFlags};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CdbRow {
    pub id: u32,
    pub alias: u32,
    pub kind: u32,
    pub name: Option<String>,
    pub desc: Option<String>,
}

pub fn read(path: &Path) -> rusqlite::Result<Vec<CdbRow>> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut stmt = conn.prepare(
        "SELECT d.id, d.alias, d.type, t.name, t.desc FROM datas d LEFT JOIN texts t ON t.id = d.id",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, i64>(2)?,
            row.get(3)?,
            row.get(4)?,
        ))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (id, alias, kind, name, desc) = row?;
        if let (Ok(id), Ok(alias), Ok(kind)) =
            (u32::try_from(id), u32::try_from(alias), u32::try_from(kind))
        {
            out.push(CdbRow {
                id,
                alias,
                kind,
                name,
                desc,
            });
        }
    }
    Ok(out)
}
