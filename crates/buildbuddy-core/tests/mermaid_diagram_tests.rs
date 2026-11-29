use buildbuddy_core::diagram::{build_mermaid_diagram, DiagramType};
use buildbuddy_core::store::connection::open_in_memory;
use buildbuddy_core::store::migrations::run_migrations;

fn setup_test_db() -> rusqlite::Connection {
    let conn = open_in_memory().unwrap();
    run_migrations(&conn).unwrap();
    conn.execute(
        "INSERT INTO projects (id, name, root_path) VALUES (1, 'demo', '/tmp/demo')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO files (id, project_id, relative_path, file_name, extension, size_bytes, line_count, content_hash, status)
         VALUES (1, 1, 'src/server/index.ts', 'index.ts', 'ts', 120, 20, 'h1', 'parsed'),
                (2, 1, 'src/client/app.tsx', 'app.tsx', 'tsx', 200, 35, 'h2', 'parsed'),
                (3, 1, 'schema.sql', 'schema.sql', 'sql', 90, 12, 'h3', 'parsed'),
                (4, 1, 'package.json', 'package.json', 'json', 80, 10, 'h4', 'parsed')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO source_evidence (id, project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type)
         VALUES (1, 1, 'src/server/index.ts', 1, 1, 0, 0, 'import app', 'static', 'import_stmt'),
                (2, 1, 'src/server/index.ts', 5, 12, 0, 0, 'class Server {}', 'confirmed', 'ast_node'),
                (3, 1, 'src/client/app.tsx', 3, 8, 0, 0, 'function renderApp() {}', 'confirmed', 'ast_node'),
                (4, 1, 'src/client/app.tsx', 6, 6, 0, 0, 'fetchApi()', 'inferred', 'call_site'),
                (5, 1, 'schema.sql', 1, 5, 0, 0, 'CREATE TABLE users (id INT PRIMARY KEY);', 'static', 'source_pattern'),
                (6, 1, 'schema.sql', 6, 10, 0, 0, 'CREATE TABLE orders (id INT PRIMARY KEY, user_id INT REFERENCES users(id));', 'static', 'source_pattern'),
                (7, 1, 'schema.sql', 8, 8, 0, 0, 'user_id INT REFERENCES users(id)', 'static', 'source_pattern'),
                (8, 1, 'package.json', 4, 4, 0, 0, 'express', 'confirmed', 'manifest_entry'),
                (9, 1, 'src/server/index.ts', 2, 2, 0, 0, 'server listen', 'static', 'entry_point')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO modules (project_id, name, root_directory, layer, file_count, cohesion_score)
         VALUES (1, 'root', '.', 'config', 2, 1.0),
                (1, 'src::server', 'src/server', 'backend', 1, 1.0),
                (1, 'src::client', 'src/client', 'frontend', 1, 1.0)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO entry_points (project_id, name, entry_type, file_path, start_line, end_line, snippet, confidence, source_evidence_id)
         VALUES (1, 'Express Entry', 'framework_entry', 'src/server/index.ts', 2, 2, 'app.listen()', 'static', 9)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO manifest_dependencies (project_id, manifest_file_id, package_name, version_spec, dependency_type, source_evidence_id)
         VALUES (1, 4, 'express', '^4.19.0', 'direct', 8)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO import_edges (project_id, source_file_id, target_file_id, target_module, imported_name, is_type_only, line_number, resolution_status, source_evidence_id)
         VALUES (1, 1, 2, '../client/app', 'renderApp', 0, 1, 'internal', 1)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO symbols (id, project_id, file_id, stable_id, name, qualified_name, kind, source_evidence_id)
         VALUES (1, 1, 1, 'sym-cls', 'Server', 'server.Server', 'class', 2),
                (2, 1, 2, 'sym-fn', 'renderApp', 'client.renderApp', 'function', 3)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO classes (project_id, file_id, symbol_id, name, superclass_name, interfaces_json, properties_json, methods_json, source_evidence_id)
         VALUES (1, 1, 1, 'Server', 'BaseServer', '[]', '[{\"name\":\"port\",\"type_annotation\":\"number\"}]', '[{\"name\":\"start\",\"signature\":\"start()\"}]', 2)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO functions (project_id, file_id, symbol_id, name, cyclomatic_complexity, source_evidence_id)
         VALUES (1, 2, 2, 'renderApp', 2, 3)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO call_relationships (project_id, file_id, caller_symbol_id, callee_symbol_id, callee_name, resolution_status, is_dynamic, source_evidence_id)
         VALUES (1, 2, 2, NULL, 'fetchApi', 'inferred', 0, 4)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO database_tables (id, project_id, name, file_path, start_line, end_line, confidence, source_evidence_id)
         VALUES (1, 1, 'users', 'schema.sql', 1, 5, 'static', 5),
                (2, 1, 'orders', 'schema.sql', 6, 10, 'static', 6)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO database_fields (table_id, name, declared_type, is_primary_key, is_foreign_key, line_number, source_evidence_id)
         VALUES (1, 'id', 'INT', 1, 0, 2, 5),
                (2, 'user_id', 'INTEGER', 0, 1, 8, 7)",
        [],
    )
    .unwrap();
    conn
}

#[test]
fn test_generates_all_six_mermaid_diagram_types_deterministically() {
    let conn = setup_test_db();

    let arch = build_mermaid_diagram(&conn, DiagramType::ArchitectureOverview, 1, Some("TD")).unwrap();
    assert!(arch.code.starts_with("flowchart TD"));
    assert!(arch.code.contains("Express Entry"));
    assert!(arch.code.contains("express (^4.19.0)"));
    assert!(arch.edges.iter().any(|e| e.confidence == "inferred"));

    let mod_dep = build_mermaid_diagram(&conn, DiagramType::ModuleDependency, 1, Some("LR")).unwrap();
    assert!(mod_dep.code.starts_with("flowchart LR"));
    assert_eq!(mod_dep.edges.len(), 1);

    let file_dep = build_mermaid_diagram(&conn, DiagramType::FileDependency, 1, Some("TD")).unwrap();
    assert!(file_dep.code.contains("import renderApp"));
    assert_eq!(file_dep.edges.len(), 1);

    let call = build_mermaid_diagram(&conn, DiagramType::CallGraph, 1, Some("TD")).unwrap();
    assert!(call.code.contains("-.->|\"calls [inferred]\"|"));
    assert_eq!(call.edges.len(), 1);

    let cls = build_mermaid_diagram(&conn, DiagramType::ClassDiagram, 1, Some("LR")).unwrap();
    assert!(cls.code.starts_with("classDiagram"));
    assert!(cls.code.contains("direction LR"));
    assert!(cls.code.contains("-port: number"));
    assert!(cls.code.contains("+start()"));
    assert!(cls.code.contains("--|>"));

    let er = build_mermaid_diagram(&conn, DiagramType::ErDiagram, 1, Some("TD")).unwrap();
    assert!(er.code.starts_with("erDiagram"));
    assert!(er.code.contains("INTEGER user_id FK"));
    assert!(er.code.contains("}o--||"));
}

#[test]
fn test_drops_edges_without_valid_source_evidence() {
    let conn = setup_test_db();
    conn.execute(
        "INSERT INTO import_edges (project_id, source_file_id, target_file_id, target_module, imported_name, is_type_only, line_number, resolution_status, source_evidence_id)
         VALUES (1, 1, 2, './b', 'Bogus', 0, 99, 'internal', NULL)",
        [],
    )
    .unwrap();

    let file_dep = build_mermaid_diagram(&conn, DiagramType::FileDependency, 1, Some("TD")).unwrap();
    assert_eq!(file_dep.edges.len(), 1);
    assert_eq!(file_dep.dropped_edges.len(), 1);
    assert!(!file_dep.code.contains("Bogus"));
}

#[test]
fn test_simplifies_large_graphs_filters_junk_and_sanitizes_types() {
    let conn = setup_test_db();

    // Seed dev dependency + stdlib call noise + intra-module self-loop + external subpath
    conn.execute(
        "INSERT INTO source_evidence (id, project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type)
         VALUES (20, 1, 'package.json', 8, 8, 0, 0, 'vitest', 'confirmed', 'manifest_entry'),
                (21, 1, 'src/client/app.tsx', 10, 10, 0, 0, 'console.log', 'inferred', 'call_site'),
                (22, 1, 'src/client/app.tsx', 11, 11, 0, 0, 'import lodash/debounce', 'static', 'import_stmt')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO manifest_dependencies (project_id, manifest_file_id, package_name, version_spec, dependency_type, source_evidence_id)
         VALUES (1, 4, 'vitest', '^2.0.0', 'dev', 20)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO call_relationships (project_id, file_id, caller_symbol_id, callee_symbol_id, callee_name, resolution_status, is_dynamic, source_evidence_id)
         VALUES (1, 2, 2, NULL, 'console.log', 'inferred', 0, 21)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO import_edges (project_id, source_file_id, target_file_id, target_module, imported_name, is_type_only, line_number, resolution_status, source_evidence_id)
         VALUES (1, 2, NULL, 'lodash/debounce', 'debounce', 0, 11, 'external', 22),
                (1, 2, 2, './self', 'selfRef', 0, 12, 'internal', 1)",
        [],
    )
    .unwrap();

    let arch = build_mermaid_diagram(&conn, DiagramType::ArchitectureOverview, 1, Some("TD")).unwrap();
    assert!(!arch.code.contains("vitest"));
    assert!(!arch.code.contains("console.log"));
    assert!(arch.code.contains("express (^4.19.0)"));

    let mod_dep = build_mermaid_diagram(&conn, DiagramType::ModuleDependency, 1, Some("TD")).unwrap();
    assert!(mod_dep.code.contains("lodash"));
    assert!(!mod_dep.code.contains("lodash/debounce"));
    assert!(mod_dep.edges.iter().all(|e| e.from != e.to));

    // Seed class with TS generics & inline braces/semicolons
    conn.execute(
        "INSERT INTO files (id, project_id, relative_path, file_name, extension, size_bytes, line_count, content_hash, status)
         VALUES (50, 1, 'src/base.ts', 'base.ts', 'ts', 100, 15, 'hb', 'parsed')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO symbols (id, project_id, file_id, stable_id, name, qualified_name, kind, source_evidence_id)
         VALUES (50, 1, 50, 'sym-base', 'BaseServer', 'base.BaseServer', 'class', 2)",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO classes (project_id, file_id, symbol_id, name, superclass_name, interfaces_json, properties_json, methods_json, source_evidence_id)
         VALUES (1, 50, 50, 'BaseServer', NULL, '[]', '[{\"name\":\"cache\",\"type_annotation\":\"Record<string, { id: number; ok: boolean }>\"}]', '[{\"name\":\"handle\"}]', 2)",
        [],
    )
    .unwrap();
    let cls = build_mermaid_diagram(&conn, DiagramType::ClassDiagram, 1, Some("TD")).unwrap();
    assert!(!cls.code.contains(';'));
    assert!(!cls.code.contains("<string"));
    assert!(cls.code.contains("Record~string, id: number ok: boolean ~"));
    // Server -> base.BaseServer resolved to indexed node without spawning a duplicate phantom BaseServer
    assert_eq!(cls.nodes.iter().filter(|n| n.label == "BaseServer").count(), 1);

    // Seed 120 extra orphan files to verify large-graph simplification & orphan pruning
    for idx in 100..220 {
        conn.execute(
            "INSERT INTO files (id, project_id, relative_path, file_name, extension, size_bytes, line_count, content_hash, status)
             VALUES (?1, 1, ?2, ?3, 'ts', 50, 10, 'hx', 'parsed')",
            rusqlite::params![idx, format!("src/bulk/file_{}.ts", idx), format!("file_{}.ts", idx)],
        )
        .unwrap();
    }
    let big_file_dep = build_mermaid_diagram(&conn, DiagramType::FileDependency, 1, Some("TD")).unwrap();
    assert!(big_file_dep.code.contains("%% Simplified:"));
    assert!(big_file_dep.nodes.len() <= 80);
    assert_eq!(big_file_dep.edges.len(), 1);
}
