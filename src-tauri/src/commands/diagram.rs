//! Commands to build and export diagrams.

use buildbuddy_core::diagram::export::save_export_file;
use buildbuddy_core::diagram::{build_mermaid_diagram, DiagramType, MermaidDiagram};
use rusqlite::{params, Connection};
use std::path::Path;
use tauri::State;

use crate::AppState;

/// Core implementation for generating a Mermaid diagram directly from SQLite.
pub fn get_diagram_impl(
    conn: &Connection,
    diagram_type: &str,
    project_id: i64,
    direction: Option<&str>,
) -> Result<MermaidDiagram, String> {
    let dtype = DiagramType::from_str(diagram_type)
        .ok_or_else(|| format!("Unknown diagram type: {}", diagram_type))?;
    build_mermaid_diagram(conn, dtype, project_id, direction).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_diagram(
    diagram_type: String,
    project_id: i64,
    direction: Option<String>,
    state: State<'_, AppState>,
) -> Result<MermaidDiagram, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    get_diagram_impl(&conn, &diagram_type, project_id, direction.as_deref())
}

#[tauri::command]
pub async fn export_diagram_file(
    target_path: String,
    project_id: i64,
    content: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    let root_path: String = conn
        .query_row(
            "SELECT root_path FROM projects WHERE id = ?1",
            params![project_id],
            |row| row.get(0),
        )
        .map_err(|e| format!("Project not found: {}", e))?;

    let saved = save_export_file(
        Path::new(&target_path),
        Path::new(&root_path),
        content.as_bytes(),
    )?;

    Ok(saved.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use buildbuddy_core::store::connection::open_in_memory;
    use buildbuddy_core::store::migrations::run_migrations;
    use rusqlite::params;

    #[test]
    fn test_get_diagram_impl_returns_mermaid_with_provenance() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();

        conn.execute(
            "INSERT INTO projects (id, name, root_path) VALUES (1, 'test', 'C:/test')",
            params![],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO files (id, project_id, relative_path, file_name, extension, size_bytes, content_hash, status)
             VALUES (1, 1, 'src/a.ts', 'a.ts', 'ts', 100, 'h1', 'parsed'),
                    (2, 1, 'src/b.ts', 'b.ts', 'ts', 50, 'h2', 'parsed')",
            params![],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO source_evidence (id, project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type)
             VALUES (1, 1, 'src/a.ts', 1, 1, 0, 0, 'import b', 'static', 'import_stmt')",
            params![],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO import_edges (project_id, source_file_id, target_file_id, target_module, imported_name, is_type_only, line_number, resolution_status, source_evidence_id)
             VALUES (1, 1, 2, './b', 'Foo', 0, 1, 'internal', 1)",
            params![],
        )
        .unwrap();

        let resp = get_diagram_impl(&conn, "file_dependency", 1, Some("LR")).unwrap();
        assert_eq!(resp.diagram_type, DiagramType::FileDependency);
        assert!(resp.code.starts_with("flowchart LR"));
        assert!(resp.code.contains("import Foo"));
        assert_eq!(resp.edges.len(), 1);
        assert_eq!(resp.edges[0].confidence, "static");
        assert!(resp.dropped_edges.is_empty());
    }
}
