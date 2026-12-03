//! Exports that nothing imports or calls from another file.

use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UnusedExportCandidate {
    pub file_id: i64,
    pub file_path: String,
    pub exported_name: String,
    pub local_name: String,
    pub line_number: i64,
    pub source_evidence_id: Option<i64>,
}

pub struct UnusedExportDetector;

impl UnusedExportDetector {
    /// Identifies exported runtime symbols that have no cross-file import or call references.
    /// Framework entrypoint files (`index.*`, `page.*`, `route.*`, `layout.*`, etc.) and tests are excluded.
    pub fn detect(conn: &Connection, project_id: i64) -> Result<Vec<UnusedExportCandidate>> {
        // 1. Collect target files that have namespace (`*`) imports from other files
        let mut wildcard_targets: HashSet<i64> = HashSet::new();
        let mut named_imports: HashMap<i64, HashSet<String>> = HashMap::new();

        {
            let mut imp_stmt = conn.prepare(
                "SELECT source_file_id, target_file_id, imported_name
                 FROM import_edges
                 WHERE project_id = ?1 AND target_file_id IS NOT NULL",
            )?;
            let rows = imp_stmt.query_map(params![project_id], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?;
            for r in rows {
                let (src_id, tgt_id, name) = r?;
                if src_id == tgt_id {
                    continue;
                }
                let trimmed = name.trim();
                // "" is a side-effect import or a re-export (`export { x } from`, `export * from`):
                // the parser does not record which names pass through, so treat it like `*`.
                if trimmed.is_empty() || trimmed == "*" || trimmed.starts_with("* as ") {
                    wildcard_targets.insert(tgt_id);
                } else {
                    named_imports.entry(tgt_id).or_default().insert(trimmed.to_string());
                }
            }
        }

        // 2. Collect cross-file resolved call targets (callee_symbol_id or callee_name)
        let mut called_names_globally: HashSet<String> = HashSet::new();
        let mut called_symbol_ids: HashSet<i64> = HashSet::new();
        {
            let mut call_stmt = conn.prepare(
                "SELECT cr.file_id, cr.callee_symbol_id, cr.callee_name, s.file_id
                 FROM call_relationships cr
                 LEFT JOIN symbols s ON s.id = cr.callee_symbol_id
                 WHERE cr.project_id = ?1",
            )?;
            let rows = call_stmt.query_map(params![project_id], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, Option<i64>>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<i64>>(3)?,
                ))
            })?;
            for r in rows {
                let (caller_file_id, callee_sym_id, callee_name, callee_file_id) = r?;
                if let (Some(sym_id), Some(tgt_file)) = (callee_sym_id, callee_file_id) {
                    if tgt_file != caller_file_id {
                        called_symbol_ids.insert(sym_id);
                    }
                } else if callee_sym_id.is_none() {
                    called_names_globally.insert(callee_name);
                }
            }
        }

        // 3. Map exported symbol kinds so type-only exports aren't treated as runtime dead code
        let mut symbol_info: HashMap<(i64, String), (i64, String)> = HashMap::new();
        {
            let mut sym_stmt = conn.prepare(
                "SELECT id, file_id, name, kind FROM symbols WHERE project_id = ?1 AND is_exported = 1",
            )?;
            let rows = sym_stmt.query_map(params![project_id], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                ))
            })?;
            for r in rows {
                let (id, file_id, name, kind) = r?;
                symbol_info.insert((file_id, name), (id, kind));
            }
        }

        // 4. Inspect persisted exports joined to files
        let mut stmt = conn.prepare(
            "SELECT e.file_id, f.relative_path, e.exported_name, e.local_name, e.is_default, e.line_number, e.source_evidence_id
             FROM exports e
             JOIN files f ON f.id = e.file_id
             WHERE e.project_id = ?1
             ORDER BY f.relative_path ASC, e.line_number ASC, e.exported_name ASC",
        )?;
        let rows = stmt.query_map(params![project_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, i64>(4)? != 0,
                row.get::<_, i64>(5)?,
                row.get::<_, Option<i64>>(6)?,
            ))
        })?;

        let rows = rows.collect::<Result<Vec<_>>>()?;

        // Default imports are stored under the importer's local binding (`import Foo from`),
        // so any imported name that is not a named export of the target binds its default export.
        let mut named_exports: HashMap<i64, HashSet<String>> = HashMap::new();
        for (file_id, _, exported_name, _, is_default, _, _) in &rows {
            if !is_default {
                named_exports.entry(*file_id).or_default().insert(exported_name.clone());
            }
        }

        let mut results = Vec::new();
        for (file_id, file_path, exported_name, local_name, is_default, line_number, evidence_id) in rows {
            if Self::is_entrypoint_or_excluded(&file_path) {
                continue;
            }
            if wildcard_targets.contains(&file_id) {
                continue;
            }
            if let Some((sym_id, kind)) = symbol_info.get(&(file_id, local_name.clone()))
                .or_else(|| symbol_info.get(&(file_id, exported_name.clone())))
            {
                if matches!(kind.as_str(), "interface" | "type_alias") {
                    continue;
                }
                if called_symbol_ids.contains(sym_id) {
                    continue;
                }
            }
            if is_default {
                let named = named_exports.get(&file_id);
                let default_bound = named_imports.get(&file_id).map_or(false, |names| {
                    names.iter().any(|n| n == "default" || !named.map_or(false, |set| set.contains(n)))
                });
                if default_bound {
                    continue;
                }
            }
            if let Some(names) = named_imports.get(&file_id) {
                if names.contains(&exported_name) || names.contains(&local_name) {
                    continue;
                }
            }
            if called_names_globally.contains(&exported_name) || called_names_globally.contains(&local_name) {
                continue;
            }

            results.push(UnusedExportCandidate {
                file_id,
                file_path,
                exported_name,
                local_name,
                line_number,
                source_evidence_id: evidence_id,
            });
        }

        Ok(results)
    }

    fn is_entrypoint_or_excluded(path: &str) -> bool {
        if crate::scanner::ignore::is_test_or_fixture_path(path) {
            return true;
        }
        let lower = path.replace('\\', "/").to_ascii_lowercase();
        let file_name = lower.rsplit('/').next().unwrap_or(&lower);
        lower.ends_with(".d.ts")
            || file_name.starts_with("index.")
            || file_name.starts_with("route.")
            || file_name.starts_with("page.")
            || file_name.starts_with("layout.")
            || file_name.starts_with("loading.")
            || file_name.starts_with("error.")
            || file_name.starts_with("global-error.")
            || file_name.starts_with("not-found.")
            || file_name.starts_with("template.")
            || file_name.starts_with("default.")
            || file_name.starts_with("middleware.")
            || file_name == "__init__.py"
            || file_name == "main.ts"
            || file_name == "main.tsx"
            || file_name == "main.py"
            || file_name == "app.tsx"
            || file_name == "server.ts"
            || file_name == "vite.config.ts"
            || file_name == "tailwind.config.ts"
            || file_name == "next.config.ts"
            || file_name == "next.config.mjs"
    }
}

#[cfg(test)]
mod tests {
    use super::UnusedExportDetector;
    use crate::store::connection::open_in_memory;
    use crate::store::migrations::run_migrations;

    #[test]
    fn detects_unused_runtime_exports_while_skipping_referenced_and_entrypoints() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO projects (id, name, root_path) VALUES (1, 'app', '/app')", []).unwrap();
        conn.execute(
            "INSERT INTO files (id, project_id, relative_path, file_name, extension, size_bytes, content_hash, status) VALUES
             (1, 1, 'src/utils.ts', 'utils.ts', 'ts', 100, 'h1', 'parsed'),
             (2, 1, 'src/consumer.ts', 'consumer.ts', 'ts', 100, 'h2', 'parsed'),
             (3, 1, 'src/app/page.tsx', 'page.tsx', 'tsx', 100, 'h3', 'parsed')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO source_evidence (id, project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type) VALUES
             (10, 1, 'src/utils.ts', 1, 1, 0, 10, 'export function usedHelper() {}', 'confirmed', 'symbol'),
             (11, 1, 'src/utils.ts', 5, 5, 0, 10, 'export function deadHelper() {}', 'confirmed', 'symbol'),
             (12, 1, 'src/app/page.tsx', 1, 1, 0, 10, 'export default function Page() {}', 'confirmed', 'symbol'),
             (13, 1, 'src/consumer.ts', 1, 1, 0, 10, 'import { usedHelper } from \"./utils\"', 'static', 'import_stmt')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO exports (project_id, file_id, exported_name, local_name, is_default, line_number, source_evidence_id) VALUES
             (1, 1, 'usedHelper', 'usedHelper', 0, 1, 10),
             (1, 1, 'deadHelper', 'deadHelper', 0, 5, 11),
             (1, 3, 'Page', 'Page', 1, 1, 12)",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO import_edges (project_id, source_file_id, target_file_id, target_module, imported_name, line_number, resolution_status, source_evidence_id) VALUES
             (1, 2, 1, './utils', 'usedHelper', 1, 'internal', 13)",
            [],
        ).unwrap();

        let unused = UnusedExportDetector::detect(&conn, 1).unwrap();
        assert_eq!(unused.len(), 1);
        assert_eq!(unused[0].exported_name, "deadHelper");
        assert_eq!(unused[0].file_path, "src/utils.ts");
        assert_eq!(unused[0].line_number, 5);
    }

    #[test]
    fn default_imports_and_reexports_count_as_usage() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO projects (id, name, root_path) VALUES (1, 'app', '/app')", []).unwrap();
        conn.execute(
            "INSERT INTO files (id, project_id, relative_path, file_name, extension, size_bytes, content_hash, status) VALUES
             (1, 1, 'src/Button.tsx', 'Button.tsx', 'tsx', 100, 'h1', 'parsed'),
             (2, 1, 'src/consumer.ts', 'consumer.ts', 'ts', 100, 'h2', 'parsed'),
             (3, 1, 'src/helpers.ts', 'helpers.ts', 'ts', 100, 'h3', 'parsed'),
             (4, 1, 'src/barrel.ts', 'barrel.ts', 'ts', 100, 'h4', 'parsed')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO exports (project_id, file_id, exported_name, local_name, is_default, line_number) VALUES
             (1, 1, 'default', 'Button', 1, 1),
             (1, 1, 'ButtonSize', 'ButtonSize', 0, 2),
             (1, 3, 'reexported', 'reexported', 0, 1)",
            [],
        ).unwrap();
        // `import Btn from './Button'` is stored under the local name; barrel does `export { reexported } from './helpers'`.
        conn.execute(
            "INSERT INTO import_edges (project_id, source_file_id, target_file_id, target_module, imported_name, line_number, resolution_status) VALUES
             (1, 2, 1, './Button', 'Btn', 1, 'internal'),
             (1, 4, 3, './helpers', '', 1, 'internal')",
            [],
        ).unwrap();

        let unused = UnusedExportDetector::detect(&conn, 1).unwrap();
        let names: Vec<&str> = unused.iter().map(|u| u.exported_name.as_str()).collect();
        assert_eq!(names, vec!["ButtonSize"]);
    }

    #[test]
    fn skips_root_and_nested_fixtures_exports() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO projects (id, name, root_path) VALUES (1, 'app', '/app')", []).unwrap();
        conn.execute(
            "INSERT INTO files (id, project_id, relative_path, file_name, extension, size_bytes, content_hash, status) VALUES
             (1, 1, 'fixtures/arch-fastapi/routes.py', 'routes.py', 'py', 100, 'h1', 'parsed'),
             (2, 1, 'packages/fixtures/demo.ts', 'demo.ts', 'ts', 100, 'h2', 'parsed'),
             (3, 1, 'src/fixtures_helper.ts', 'fixtures_helper.ts', 'ts', 100, 'h3', 'parsed')",
            [],
        ).unwrap();
        conn.execute(
            "INSERT INTO exports (project_id, file_id, exported_name, local_name, is_default, line_number) VALUES
             (1, 1, 'router', 'router', 0, 1),
             (1, 2, 'demoHelper', 'demoHelper', 0, 1),
             (1, 3, 'realHelper', 'realHelper', 0, 1)",
            [],
        ).unwrap();

        let unused = UnusedExportDetector::detect(&conn, 1).unwrap();
        let names: Vec<&str> = unused.iter().map(|u| u.exported_name.as_str()).collect();
        assert_eq!(names, vec!["realHelper"]);
    }
}
