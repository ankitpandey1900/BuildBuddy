//! Saves and reads HTTP routes and the client calls matched to them.

use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};

use crate::api::{ApiEndpoint, ClientApiCall};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoredApiEndpoint {
    pub id: i64,
    pub framework: String,
    pub method: String,
    pub route: String,
    pub controller_name: Option<String>,
    pub file_path: String,
    pub start_line: i64,
    pub end_line: i64,
    pub snippet: String,
    pub confidence: String,
    pub source_evidence_id: i64,
    #[serde(default)]
    pub caller_files: Vec<String>,
    #[serde(default)]
    pub affected_models: Vec<String>,
    #[serde(default)]
    pub downstream_packages: Vec<String>,
    #[serde(default)]
    pub blast_radius: String,
}

pub struct ApiStore;

impl ApiStore {
    pub fn replace_endpoints(
        conn: &mut Connection,
        project_id: i64,
        endpoints: &[ApiEndpoint],
        client_calls: &[ClientApiCall],
    ) -> Result<()> {
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute("DELETE FROM api_endpoints WHERE project_id = ?1", [project_id])?;
        tx.execute(
            "CREATE TABLE IF NOT EXISTS api_client_calls (
                id INTEGER PRIMARY KEY,
                project_id INTEGER NOT NULL,
                caller_file TEXT NOT NULL,
                line_number INTEGER NOT NULL,
                route TEXT NOT NULL,
                method TEXT,
                snippet TEXT
            )",
            [],
        )?;
        tx.execute("DELETE FROM api_client_calls WHERE project_id = ?1", [project_id])?;

        for endpoint in endpoints {
            tx.execute(
                "INSERT INTO source_evidence (project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type)
                 VALUES (?1, ?2, ?3, ?4, 0, 0, ?5, ?6, 'source_pattern')",
                params![project_id, endpoint.file_path, endpoint.start_line, endpoint.end_line, endpoint.snippet, endpoint.confidence],
            )?;
            let evidence_id = tx.last_insert_rowid();
            tx.execute(
                "INSERT INTO api_endpoints (project_id, framework, method, route, controller_name, file_path, start_line, end_line, confidence, source_evidence_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![project_id, endpoint.framework, endpoint.method, endpoint.route, endpoint.controller_name, endpoint.file_path, endpoint.start_line, endpoint.end_line, endpoint.confidence, evidence_id],
            )?;
        }

        for call in client_calls {
            tx.execute(
                "INSERT INTO api_client_calls (project_id, caller_file, line_number, route, method, snippet)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![project_id, call.caller_file, call.line_number, call.route, call.method, call.snippet],
            )?;
        }

        tx.commit()
    }

    pub fn get_endpoints(conn: &Connection, project_id: i64) -> Result<Vec<StoredApiEndpoint>> {
        let mut client_calls: Vec<(String, i64, String, Option<String>)> = Vec::new();
        let has_calls_table: bool = conn.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='api_client_calls'",
            [],
            |r| r.get::<_, i64>(0),
        ).unwrap_or(0) > 0;

        if has_calls_table {
            let mut call_stmt = conn.prepare(
                "SELECT caller_file, line_number, route, method FROM api_client_calls WHERE project_id = ?1 ORDER BY caller_file ASC, line_number ASC"
            )?;
            let call_rows = call_stmt.query_map([project_id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                ))
            })?;
            for r in call_rows {
                if let Ok(item) = r {
                    client_calls.push(item);
                }
            }
        }

        let mut db_tables = Vec::new();
        let has_db_table: bool = conn.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='database_tables'",
            [],
            |r| r.get::<_, i64>(0),
        ).unwrap_or(0) > 0;
        if has_db_table {
            let mut tbl_stmt = conn.prepare("SELECT name FROM database_tables WHERE project_id = ?1")?;
            let tbl_rows = tbl_stmt.query_map([project_id], |r| r.get::<_, String>(0))?;
            for r in tbl_rows {
                if let Ok(name) = r {
                    db_tables.push(name);
                }
            }
        }

        let mut file_imports_map: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
        let mut imp_stmt = conn.prepare(
            "SELECT f.relative_path, i.imported_name, i.source_module
             FROM imports i JOIN files f ON f.id = i.file_id
             WHERE i.project_id = ?1"
        )?;
        if let Ok(imp_rows) = imp_stmt.query_map([project_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?))
        }) {
            for r in imp_rows.flatten() {
                let entry = file_imports_map.entry(r.0).or_default();
                entry.push(r.1);
                entry.push(r.2);
            }
        }

        let mut stmt = conn.prepare(
            "SELECT e.id, e.framework, e.method, e.route, e.controller_name, e.file_path, e.start_line, e.end_line,
                    se.snippet, e.confidence, e.source_evidence_id
             FROM api_endpoints e JOIN source_evidence se ON se.id = e.source_evidence_id
             WHERE e.project_id = ?1 ORDER BY e.file_path, e.start_line, e.method, e.route",
        )?;
        let endpoints: Vec<StoredApiEndpoint> = stmt.query_map([project_id], |row| {
            let id: i64 = row.get(0)?;
            let framework: String = row.get(1)?;
            let method: String = row.get(2)?;
            let route: String = row.get(3)?;
            let controller_name: Option<String> = row.get(4)?;
            let file_path: String = row.get(5)?;
            let start_line: i64 = row.get(6)?;
            let end_line: i64 = row.get(7)?;
            let snippet: String = row.get(8)?;
            let confidence: String = row.get(9)?;
            let source_evidence_id: i64 = row.get(10)?;

            let mut callers = Vec::new();
            for (cf, ln, call_route, call_method) in &client_calls {
                if Self::route_matches_call(&route, &method, call_route, call_method.as_deref()) {
                    callers.push(format!("{}:{}", cf, ln));
                }
            }
            callers.sort();
            callers.dedup();

            let mut affected = Vec::new();
            let route_lower = route.to_lowercase();
            let snippet_lower = snippet.to_lowercase();
            let path_lower = file_path.to_lowercase();
            let file_imports = file_imports_map.get(&file_path);
            for tbl in &db_tables {
                let tbl_lower = tbl.to_lowercase();
                let in_route = Self::has_token(&route_lower, &tbl_lower);
                let in_snippet = Self::has_token(&snippet_lower, &tbl_lower);
                let in_path = Self::has_token(&path_lower, &tbl_lower);
                let in_imports = file_imports
                    .map(|list| list.iter().any(|imp| Self::has_token(&imp.to_lowercase(), &tbl_lower)))
                    .unwrap_or(false);
                if in_route || in_snippet || in_path || in_imports {
                    affected.push(tbl.clone());
                }
            }
            affected.sort();
            affected.dedup();

            let blast_radius = if callers.len() >= 3 || affected.len() >= 2 {
                "critical".to_string()
            } else if !callers.is_empty() || !affected.is_empty() {
                "warning".to_string()
            } else {
                "low".to_string()
            };

            Ok(StoredApiEndpoint {
                id,
                framework,
                method,
                route,
                controller_name,
                file_path,
                start_line,
                end_line,
                snippet,
                confidence,
                source_evidence_id,
                caller_files: callers,
                affected_models: affected,
                downstream_packages: Vec::new(),
                blast_radius,
            })
        })?.collect::<Result<Vec<_>>>()?;

        Ok(endpoints)
    }

    fn is_param_segment(seg: &str) -> bool {
        seg.starts_with(':')
            || (seg.starts_with('{') && seg.ends_with('}'))
            || (seg.starts_with('[') && seg.ends_with(']'))
    }

    fn is_catchall_segment(seg: &str) -> bool {
        (seg.starts_with("[...") && seg.ends_with(']'))
            || (seg.starts_with("[[...") && seg.ends_with("]]"))
    }

    fn route_matches_call(
        endpoint_route: &str,
        endpoint_method: &str,
        call_route: &str,
        call_method: Option<&str>,
    ) -> bool {
        if let Some(cm) = call_method {
            let ep_m = endpoint_method.to_ascii_uppercase();
            let cl_m = cm.to_ascii_uppercase();
            if ep_m != "ALL" && ep_m != cl_m {
                return false;
            }
        }

        let ep_clean = endpoint_route.trim().trim_end_matches('/');
        let call_clean = call_route.trim().trim_end_matches('/');
        if ep_clean.is_empty() {
            // Root endpoint "/" only matches root calls "/", never arbitrary "/api/*" calls.
            return call_clean.is_empty();
        }
        if ep_clean == call_clean {
            return true;
        }

        let ep_segs: Vec<&str> = ep_clean.split('/').filter(|s| !s.is_empty()).collect();
        let call_segs: Vec<&str> = call_clean.split('/').filter(|s| !s.is_empty()).collect();

        // Catch-all route e.g. `/api/auth/[...better-auth]` matches any `/api/auth/*` call
        if let Some((last_idx, last_seg)) = ep_segs.split_last().map(|(l, rest)| (rest.len(), *l)) {
            if Self::is_catchall_segment(last_seg) {
                return call_segs.len() >= last_idx && call_segs[..last_idx] == ep_segs[..last_idx];
            }
        }

        // Prefix match when client template literal truncated before dynamic param (e.g. fetch(`/api/users/${id}`) -> `/api/users` vs `/api/users/:id`)
        if call_segs.len() == ep_segs.len().saturating_sub(1)
            && ep_segs.last().is_some_and(|s| Self::is_param_segment(s))
        {
            return call_segs[..] == ep_segs[..call_segs.len()];
        }

        if ep_segs.len() != call_segs.len() {
            return false;
        }

        ep_segs.iter().zip(call_segs.iter()).all(|(ep_s, cl_s)| {
            ep_s == cl_s || Self::is_param_segment(ep_s)
        })
    }

    fn has_token(haystack: &str, token: &str) -> bool {
        if token.len() < 3 {
            return false;
        }
        let mut offset = 0;
        while let Some(pos) = haystack[offset..].find(token) {
            let abs = offset + pos;
            let prev_ok = if abs > 0 {
                haystack[..abs].chars().next_back().is_none_or(|c| !c.is_ascii_alphanumeric() && c != '_')
            } else {
                true
            };
            let end = abs + token.len();
            let next_ok = haystack[end..].chars().next().is_none_or(|c| !c.is_ascii_alphanumeric() && c != '_');
            if prev_ok && next_ok {
                return true;
            }
            offset = end;
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::{connection::open_in_memory, migrations::run_migrations};

    #[test]
    fn persists_only_endpoints_with_evidence() {
        let mut conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO projects (id, name, root_path) VALUES (1, 'fixture', '/fixture')", []).unwrap();
        ApiStore::replace_endpoints(&mut conn, 1, &[ApiEndpoint {
            framework: "Express".into(), method: "GET".into(), route: "/health".into(), controller_name: None,
            file_path: "src/server.ts".into(), start_line: 8, end_line: 8, snippet: "app.get('/health', handler)".into(), confidence: "static".into(),
        }], &[ClientApiCall {
            caller_file: "src/client.ts".into(),
            line_number: 12,
            route: "/health".into(),
            method: Some("GET".into()),
            snippet: "fetch('/health')".into(),
        }]).unwrap();
        let endpoints = ApiStore::get_endpoints(&conn, 1).unwrap();
        assert_eq!(endpoints.len(), 1);
        assert!(endpoints[0].source_evidence_id > 0);
        assert_eq!(endpoints[0].caller_files, vec!["src/client.ts:12"]);
        assert_eq!(endpoints[0].blast_radius, "warning");
    }

    #[test]
    fn matches_dynamic_catchall_routes_and_avoids_root_false_matches() {
        let mut conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO projects (id, name, root_path) VALUES (1, 'fixture', '/fixture')", []).unwrap();
        ApiStore::replace_endpoints(
            &mut conn,
            1,
            &[
                ApiEndpoint {
                    framework: "Flask".into(), method: "GET".into(), route: "/".into(), controller_name: None,
                    file_path: "app.py".into(), start_line: 1, end_line: 1, snippet: "@app.route('/')".into(), confidence: "static".into(),
                },
                ApiEndpoint {
                    framework: "Next.js (App Router)".into(), method: "POST".into(), route: "/api/auth/[...better-auth]".into(), controller_name: None,
                    file_path: "src/app/api/auth/[...better-auth]/route.ts".into(), start_line: 1, end_line: 1, snippet: "export const { POST } = toNextJsHandler(auth);".into(), confidence: "confirmed".into(),
                },
                ApiEndpoint {
                    framework: "Express".into(), method: "DELETE".into(), route: "/api/posts/:id".into(), controller_name: None,
                    file_path: "src/server.ts".into(), start_line: 10, end_line: 10, snippet: "app.delete('/api/posts/:id', removePost)".into(), confidence: "static".into(),
                },
            ],
            &[
                ClientApiCall {
                    caller_file: "src/Login.tsx".into(),
                    line_number: 22,
                    route: "/api/auth/sign-in".into(),
                    method: Some("POST".into()),
                    snippet: "fetch('/api/auth/sign-in', { method: 'POST' })".into(),
                },
                ClientApiCall {
                    caller_file: "src/PostCard.tsx".into(),
                    line_number: 18,
                    route: "/api/posts".into(),
                    method: Some("DELETE".into()),
                    snippet: "axios.delete(`/api/posts/${id}`)".into(),
                },
            ],
        ).unwrap();

        let endpoints = ApiStore::get_endpoints(&conn, 1).unwrap();
        let root_ep = endpoints.iter().find(|e| e.route == "/").unwrap();
        assert!(root_ep.caller_files.is_empty());

        let auth_ep = endpoints.iter().find(|e| e.route == "/api/auth/[...better-auth]").unwrap();
        assert_eq!(auth_ep.caller_files, vec!["src/Login.tsx:22"]);

        let post_ep = endpoints.iter().find(|e| e.route == "/api/posts/:id").unwrap();
        assert_eq!(post_ep.caller_files, vec!["src/PostCard.tsx:18"]);
    }
}
