//! Projects and their settings; deleting one removes every row it owns.

use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: i64,
    pub name: String,
    pub root_path: String,
    pub created_at: String,
    pub updated_at: String,
    pub settings_json: String,
}

pub fn create_or_get_project(conn: &Connection, root_path: &str, name: &str) -> Result<Project> {
    // Check if project exists by root_path
    let existing = conn.query_row(
        "SELECT id, name, root_path, created_at, updated_at, settings_json 
         FROM projects WHERE root_path = ?1",
        params![root_path],
        |row| {
            Ok(Project {
                id: row.get(0)?,
                name: row.get(1)?,
                root_path: row.get(2)?,
                created_at: row.get(3)?,
                updated_at: row.get(4)?,
                settings_json: row.get(5)?,
            })
        },
    );

    match existing {
        Ok(mut proj) => {
            // Update updated_at
            conn.execute(
                "UPDATE projects SET updated_at = CURRENT_TIMESTAMP WHERE id = ?1",
                params![proj.id],
            )?;
            proj.updated_at = chrono::Utc::now().to_rfc3339();
            Ok(proj)
        }
        Err(rusqlite::Error::QueryReturnedNoRows) => {
            conn.execute(
                "INSERT INTO projects (name, root_path, settings_json) VALUES (?1, ?2, '{}')",
                params![name, root_path],
            )?;
            let id = conn.last_insert_rowid();
            get_project_by_id(conn, id)
        }
        Err(e) => Err(e),
    }
}

pub fn list_projects(conn: &Connection) -> Result<Vec<Project>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, root_path, created_at, updated_at, settings_json 
         FROM projects ORDER BY updated_at DESC",
    )?;

    let iter = stmt.query_map([], |row| {
        Ok(Project {
            id: row.get(0)?,
            name: row.get(1)?,
            root_path: row.get(2)?,
            created_at: row.get(3)?,
            updated_at: row.get(4)?,
            settings_json: row.get(5)?,
        })
    })?;

    let mut projects = Vec::new();
    for p in iter {
        projects.push(p?);
    }
    Ok(projects)
}

pub fn get_project_by_id(conn: &Connection, id: i64) -> Result<Project> {
    conn.query_row(
        "SELECT id, name, root_path, created_at, updated_at, settings_json 
         FROM projects WHERE id = ?1",
        params![id],
        |row| {
            Ok(Project {
                id: row.get(0)?,
                name: row.get(1)?,
                root_path: row.get(2)?,
                created_at: row.get(3)?,
                updated_at: row.get(4)?,
                settings_json: row.get(5)?,
            })
        },
    )
}

pub fn update_project_settings(conn: &Connection, id: i64, settings_json: &str) -> Result<()> {
    conn.execute(
        "UPDATE projects SET settings_json = ?1, updated_at = CURRENT_TIMESTAMP WHERE id = ?2",
        params![settings_json, id],
    )?;
    Ok(())
}

pub fn delete_project(conn: &Connection, id: i64) -> Result<()> {
    // Child rows for this project are deleted leaf-to-root below; disabling foreign keys outside
    // the transaction avoids 18 unindexed child-table scans per deleted source_evidence row.
    let fk_was_on: i64 = conn
        .query_row("PRAGMA foreign_keys;", [], |r| r.get(0))
        .unwrap_or(1);
    if fk_was_on != 0 {
        conn.execute_batch("PRAGMA foreign_keys = OFF;")?;
    }

    let delete_result = (|| -> Result<()> {
        // Acquire the write lock upfront so SQLite waits via busy_timeout instead of
        // failing immediately when upgrading a deferred read snapshot to a write.
        conn.execute_batch("BEGIN IMMEDIATE;")?;

        let result: Result<()> = (|| {
            let has_client_calls: bool = conn
                .query_row(
                    "SELECT COUNT(*) > 0 FROM sqlite_master WHERE type='table' AND name='api_client_calls'",
                    [],
                    |r| r.get(0),
                )
                .unwrap_or(false);
            if has_client_calls {
                conn.execute("DELETE FROM api_client_calls WHERE project_id = ?1", params![id])?;
            }

            // Delete leaf-to-root so cross-table FK triggers and dynamically migrated schemas
            // never fail regardless of declaration order.
            conn.execute(
                "DELETE FROM document_revisions WHERE document_id IN (SELECT id FROM documents WHERE project_id = ?1)",
                params![id],
            )?;
            conn.execute(
                "DELETE FROM document_sections WHERE document_id IN (SELECT id FROM documents WHERE project_id = ?1)",
                params![id],
            )?;
            conn.execute("DELETE FROM documents WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM diagrams WHERE project_id = ?1", params![id])?;
            conn.execute(
                "DELETE FROM database_fields WHERE table_id IN (SELECT id FROM database_tables WHERE project_id = ?1)",
                params![id],
            )?;
            conn.execute("DELETE FROM database_tables WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM database_engines WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM api_endpoints WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM modules WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM entry_points WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM declared_frameworks WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM frameworks WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM class_instantiations WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM call_relationships WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM classes WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM functions WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM findings WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM manifest_dependencies WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM import_edges WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM exports WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM imports WHERE project_id = ?1", params![id])?;

            // Heal external-content FTS5 index automatically if an older symbol row is out of sync,
            // without masking SQLite lock/busy contention.
            if let Err(err) = conn.execute("DELETE FROM symbols WHERE project_id = ?1", params![id]) {
                let msg = err.to_string().to_lowercase();
                if msg.contains("locked") || msg.contains("busy") {
                    return Err(err);
                }
                conn.execute("INSERT INTO fts_symbols(fts_symbols) VALUES('rebuild')", [])?;
                conn.execute("DELETE FROM symbols WHERE project_id = ?1", params![id])?;
            }

            conn.execute("DELETE FROM files WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM project_versions WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM analysis_runs WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM source_evidence WHERE project_id = ?1", params![id])?;
            conn.execute("DELETE FROM projects WHERE id = ?1", params![id])?;
            Ok(())
        })();

        match result {
            Ok(()) => conn.execute_batch("COMMIT;"),
            Err(err) => {
                let _ = conn.execute_batch("ROLLBACK;");
                Err(err)
            }
        }
    })();

    if fk_was_on != 0 {
        let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
    }
    delete_result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::connection::open_in_memory;
    use crate::store::migrations::run_migrations;

    #[test]
    fn test_project_crud() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();

        let proj = create_or_get_project(&conn, "/path/to/my-repo", "my-repo").unwrap();
        assert_eq!(proj.name, "my-repo");
        assert_eq!(proj.root_path, "/path/to/my-repo");

        // Reopening returns the same project ID
        let reopened = create_or_get_project(&conn, "/path/to/my-repo", "my-repo").unwrap();
        assert_eq!(proj.id, reopened.id);

        let list = list_projects(&conn).unwrap();
        assert_eq!(list.len(), 1);

        update_project_settings(&conn, proj.id, "{\"theme\":\"light\"}").unwrap();
        let updated = get_project_by_id(&conn, proj.id).unwrap();
        assert_eq!(updated.settings_json, "{\"theme\":\"light\"}");

        delete_project(&conn, proj.id).unwrap();
        let empty_list = list_projects(&conn).unwrap();
        assert_eq!(empty_list.len(), 0);
    }

    #[test]
    fn test_delete_project_recovers_from_desynced_fts_symbols() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();

        let proj = create_or_get_project(&conn, "/path/to/desynced", "desynced").unwrap();
        conn.execute(
            "INSERT INTO files (id, project_id, relative_path, file_name, extension, size_bytes, content_hash, status)
             VALUES (1, ?1, 'src/a.ts', 'a.ts', 'ts', 10, 'h1', 'parsed')",
            params![proj.id],
        ).unwrap();
        conn.execute(
            "INSERT INTO symbols (id, project_id, file_id, stable_id, name, qualified_name, kind)
             VALUES (10, ?1, 1, 's1', 'fnA', 'a.fnA', 'function')",
            params![proj.id],
        ).unwrap();

        // Simulate stale external-content FTS state
        conn.execute("INSERT INTO fts_symbols(fts_symbols) VALUES('delete-all')", []).unwrap();

        delete_project(&conn, proj.id).unwrap();
        assert!(list_projects(&conn).unwrap().is_empty());
    }

    #[test]
    fn test_delete_project_waits_for_concurrent_wal_writer_instead_of_locking() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("concurrent_delete.db");

        let conn1 = crate::store::connection::open_database(&db_path).unwrap();
        run_migrations(&conn1).unwrap();
        let proj = create_or_get_project(&conn1, "/path/to/concurrent-repo", "concurrent-repo").unwrap();

        let (tx, rx) = std::sync::mpsc::channel();
        let db_path_writer = db_path.clone();
        let writer = std::thread::spawn(move || {
            let writer_conn = crate::store::connection::open_database(&db_path_writer).unwrap();
            writer_conn.execute_batch("BEGIN IMMEDIATE;").unwrap();
            writer_conn
                .execute(
                    "INSERT INTO projects (name, root_path) VALUES ('other-repo', '/path/to/other-repo')",
                    [],
                )
                .unwrap();
            tx.send(()).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(200));
            writer_conn.execute_batch("COMMIT;").unwrap();
        });

        // Wait until the concurrent WAL writer actively holds the write lock, then delete.
        rx.recv().unwrap();
        delete_project(&conn1, proj.id).unwrap();
        writer.join().unwrap();

        let fk_on: i64 = conn1.query_row("PRAGMA foreign_keys;", [], |r| r.get(0)).unwrap();
        assert_eq!(fk_on, 1);
        let remaining = list_projects(&conn1).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].name, "other-repo");
    }

    #[test]
    fn test_delete_project_removes_evidence_and_preserves_other_projects() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();

        let del = create_or_get_project(&conn, "/path/del", "del").unwrap();
        let keep = create_or_get_project(&conn, "/path/keep", "keep").unwrap();

        for p in [&del, &keep] {
            conn.execute(
                "INSERT INTO source_evidence (project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type)
                 VALUES (?1, 'a.ts', 1, 1, 0, 1, 'x', 'confirmed', 'ast_node')",
                params![p.id],
            ).unwrap();
            let ev_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO files (project_id, relative_path, file_name, extension, size_bytes, content_hash, status)
                 VALUES (?1, 'a.ts', 'a.ts', 'ts', 10, 'h', 'parsed')",
                params![p.id],
            ).unwrap();
            let file_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO findings (project_id, category, title, description, severity, confidence, source_evidence_id, metadata_json)
                 VALUES (?1, 'security', 't', 'd', 'low', 'static', ?2, '{}')",
                params![p.id, ev_id],
            ).unwrap();
            conn.execute(
                "INSERT INTO symbols (project_id, file_id, stable_id, name, qualified_name, kind, source_evidence_id)
                 VALUES (?1, ?2, 's1', 'fn1', 'fn1', 'function', ?3)",
                params![p.id, file_id, ev_id],
            ).unwrap();
        }

        delete_project(&conn, del.id).unwrap();

        let del_ev: i64 = conn.query_row("SELECT COUNT(*) FROM source_evidence WHERE project_id = ?1", params![del.id], |r| r.get(0)).unwrap();
        let keep_ev: i64 = conn.query_row("SELECT COUNT(*) FROM source_evidence WHERE project_id = ?1", params![keep.id], |r| r.get(0)).unwrap();
        assert_eq!(del_ev, 0);
        assert_eq!(keep_ev, 1);
        assert_eq!(conn.query_row("PRAGMA foreign_keys;", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    }
}

