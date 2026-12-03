//! Source evidence rows (file, lines, confidence), and pruning of rows nothing points at anymore.

use rusqlite::{Connection, Result};

/// Deletes this project's evidence rows that no table references any more.
///
/// Analysis recreates import, pattern, heuristic and manifest evidence on every scan, so
/// without this the table grew on every re-scan (and, with auto re-scan, on every save).
/// Referencing columns are discovered from the schema, so new tables are covered too.
/// Text fields such as documents' `evidence_keys` hold file:line strings, not row ids.
pub fn prune_unreferenced(conn: &Connection, project_id: i64) -> Result<usize> {
    let tables: Vec<String> = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'source_evidence'")?
        .query_map([], |r| r.get(0))?
        .collect::<Result<_>>()?;

    let mut references = Vec::new();
    for table in tables {
        let has_column = conn
            .prepare("SELECT 1 FROM pragma_table_info(?1) WHERE name = 'source_evidence_id'")?
            .exists([&table])?;
        if has_column {
            let quoted = table.replace('"', "\"\"");
            references.push(format!(
                "SELECT source_evidence_id FROM \"{quoted}\" WHERE source_evidence_id IS NOT NULL"
            ));
        }
    }
    if references.is_empty() {
        return Ok(0);
    }
    // The rows are unreferenced by construction, so foreign-key checks have nothing to do;
    // with none of the referencing columns indexed they cost a scan of every table per row
    // (minutes on large projects). Checks are switched back on whatever the outcome.
    conn.execute_batch("PRAGMA foreign_keys = OFF")?;
    let deleted = conn.execute(
        &format!(
            "DELETE FROM source_evidence WHERE project_id = ?1 AND id NOT IN ({})",
            references.join(" UNION ")
        ),
        [project_id],
    );
    conn.execute_batch("PRAGMA foreign_keys = ON")?;
    deleted
}

#[cfg(test)]
mod tests {
    use super::prune_unreferenced;
    use crate::store::connection::open_in_memory;
    use crate::store::migrations::run_migrations;

    #[test]
    fn removes_only_unreferenced_rows_of_the_project() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO projects (id, name, root_path) VALUES (1, 'a', '/a'), (2, 'b', '/b');
             INSERT INTO source_evidence (id, project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type) VALUES
               (1, 1, 'x.ts', 1, 1, 0, 0, 's', 'static', 'import_stmt'),
               (2, 1, 'x.ts', 2, 2, 0, 0, 's', 'static', 'import_stmt'),
               (3, 2, 'y.ts', 1, 1, 0, 0, 's', 'static', 'import_stmt');
             INSERT INTO findings (project_id, category, title, description, severity, confidence, source_evidence_id, metadata_json)
               VALUES (1, 'security', 't', 'd', 'high', 'static', 1, '{}');",
        )
        .unwrap();

        assert_eq!(prune_unreferenced(&conn, 1).unwrap(), 1);
        let left: Vec<i64> = conn
            .prepare("SELECT id FROM source_evidence ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        // row 1 is referenced, row 3 belongs to another project
        assert_eq!(left, vec![1, 3]);
        let fk_on: i64 = conn.query_row("PRAGMA foreign_keys", [], |r| r.get(0)).unwrap();
        assert_eq!(fk_on, 1, "foreign keys must be re-enabled");
    }
}
