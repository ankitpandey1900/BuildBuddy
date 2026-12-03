//! One analysis run, start to finish: scan, parse, link, check, save. Each stage checks the cancel
//! flag, and unchanged files (same BLAKE3 hash) are not parsed again.

use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;
use rayon::prelude::*;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::arch::ArchitectureAnalyzer;
use crate::api::ApiExtractor;
use crate::database::DatabaseExtractor;
use crate::health::SecretDetector;
use crate::arch::model::ProjectArchReport;
use crate::graph::call_resolver::CallResolver;
use crate::graph::FileImportItem;
use crate::graph::ProjectGraphResolver;
use crate::graph::{CycleDetector, UnusedDependencyDetector, UnusedExportDetector};
use crate::manifest::go_mod::parse_go_mod;
use crate::manifest::package_json::parse_package_json;
use crate::manifest::python::{parse_pyproject_toml, parse_requirements_txt};
use crate::manifest::ManifestDependency;
use crate::parser::traits::FileParseResult;
use crate::parser::{FileToParse, ParserLimits, ParserManager, ParserWorkerPool, WorkerPoolConfig};
use crate::scanner::incremental::IncrementalEngine;
use crate::scanner::walker::scan_directory;
use crate::store::arch::ArchStore;
use crate::store::api::ApiStore;
use crate::store::database::DatabaseStore;
use crate::store::files::batch_insert_or_update_files;
use crate::store::graph::GraphStore;
use crate::store::projects::get_project_by_id;
use crate::store::symbols::persist_file_parse_result;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PipelineStage {
    Scanning,
    Scanned,
    Parsing,
    Analyzing,
    Completed,
    Failed,
    Cancelled,
}

impl PipelineStage {
    pub fn as_str(&self) -> &'static str {
        match self {
            PipelineStage::Scanning => "in_progress",
            PipelineStage::Scanned => "scanned",
            PipelineStage::Parsing => "parsing",
            PipelineStage::Analyzing => "analyzing",
            PipelineStage::Completed => "completed",
            PipelineStage::Failed => "failed",
            PipelineStage::Cancelled => "cancelled",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PipelineProgress {
    pub project_id: i64,
    pub stage: PipelineStage,
    pub message: String,
    pub count: usize,
    pub total: usize,
}

pub struct PipelineRunner;

/// User ignore patterns from a project's settings JSON (also used by the file watcher).
pub fn ignore_patterns_from_settings(settings: &serde_json::Value) -> Vec<String> {
    let mut ignores = Vec::new();
    for key in ["ignore_patterns", "ignorePatterns", "exclude_patterns", "excludes"] {
        if let Some(arr) = settings.get(key).and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(s) = item.as_str() {
                    let trimmed = s.trim();
                    if !trimmed.is_empty() {
                        ignores.push(trimmed.to_string());
                    }
                }
            }
        }
    }
    ignores
}

impl PipelineRunner {
    fn abort_if_cancelled(
        conn: &Connection,
        run_id: i64,
        cancel_flag: &AtomicBool,
        message: &str,
    ) -> Result<(), String> {
        if cancel_flag.load(Ordering::Relaxed) {
            conn.execute(
                "UPDATE analysis_runs SET status = 'cancelled', completed_at = CURRENT_TIMESTAMP WHERE id = ?1",
                params![run_id],
            )
            .map_err(|e| e.to_string())?;
            return Err(message.to_string());
        }
        Ok(())
    }

    pub fn run<F>(
        conn: &mut Connection,
        project_id: i64,
        run_id: i64,
        root_path: &Path,
        cancel_flag: Arc<AtomicBool>,
        progress_cb: F,
    ) -> Result<ProjectArchReport, String>
    where
        F: Fn(PipelineProgress) + Send + Sync + 'static,
    {
        let start_time = Instant::now();
        let progress_cb = Arc::new(progress_cb);

        // ================= STAGE 1: SCANNING =================
        progress_cb(PipelineProgress {
            project_id,
            stage: PipelineStage::Scanning,
            message: "Scanning directory...".to_string(),
            count: 0,
            total: 0,
        });

        let (custom_ignores, complexity_threshold, vulnerability_db) = get_project_by_id(conn, project_id)
            .ok()
            .and_then(|proj| serde_json::from_str::<serde_json::Value>(&proj.settings_json).ok())
            .map(|val| {
                let ignores = ignore_patterns_from_settings(&val);
                let threshold = val
                    .get("complexity_threshold")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(10);
                let vuln_db = val
                    .get("vulnerability_db_path")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(std::path::PathBuf::from);
                (ignores, threshold, vuln_db)
            })
            .unwrap_or_else(|| (Vec::new(), 10, None));

        let scanned_files = scan_directory(
            root_path,
            &custom_ignores,
            cancel_flag.clone(),
            |progress| {
                progress_cb(PipelineProgress {
                    project_id,
                    stage: PipelineStage::Scanning,
                    message: format!("Scanning: {}", progress.current_file),
                    count: progress.files_scanned,
                    total: 0,
                });
            },
        ).map_err(|e| e.to_string())?;

        Self::abort_if_cancelled(conn, run_id, &cancel_flag, "Scan cancelled by user")?;

        // Apply incremental plan
        let plan = IncrementalEngine::compute_plan(conn, project_id, &scanned_files)
            .map_err(|e| e.to_string())?;
        // File change lists for the "what changed" snapshot; deleted paths must be read before deletion.
        let changed_added: Vec<String> = plan.added.iter().map(|f| f.relative_path.clone()).collect();
        let changed_modified: Vec<String> = plan.modified.iter().map(|(_, f)| f.relative_path.clone()).collect();
        let changed_deleted: Vec<String> = plan
            .deleted_file_ids
            .iter()
            .filter_map(|id| {
                conn.query_row("SELECT relative_path FROM files WHERE id = ?1", params![id], |r| r.get(0)).ok()
            })
            .collect();
        IncrementalEngine::apply_plan_deletions(conn, &plan)
            .map_err(|e| e.to_string())?;

        let mut to_update = plan.added;
        for (_, m) in plan.modified {
            to_update.push(m);
        }

        if !to_update.is_empty() {
            batch_insert_or_update_files(conn, project_id, run_id, &to_update)
                .map_err(|e| e.to_string())?;
        }

        let total_scanned = scanned_files.len();
        let _ = conn.execute(
            "UPDATE analysis_runs 
             SET status = 'scanned', files_discovered = ?1, files_scanned = ?1 
             WHERE id = ?2",
            params![total_scanned as i64, run_id],
        ).or_else(|_| {
            conn.execute(
                "UPDATE analysis_runs 
                 SET files_discovered = ?1, files_scanned = ?1 
                 WHERE id = ?2",
                params![total_scanned as i64, run_id],
            )
        });

        progress_cb(PipelineProgress {
            project_id,
            stage: PipelineStage::Scanned,
            message: format!("Scanned {} files", total_scanned),
            count: total_scanned,
            total: total_scanned,
        });

        Self::abort_if_cancelled(conn, run_id, &cancel_flag, "Pipeline cancelled")?;

        // ================= STAGE 2: PARSING =================
        let _ = conn.execute(
            "UPDATE analysis_runs SET status = 'parsing' WHERE id = ?1",
            params![run_id],
        );

        progress_cb(PipelineProgress {
            project_id,
            stage: PipelineStage::Parsing,
            message: "Parsing source files...".to_string(),
            count: 0,
            total: 0,
        });

        let files_to_parse: Vec<FileToParse> = {
            let mut stmt = conn.prepare(
                "SELECT id, relative_path, extension FROM files WHERE project_id = ?1 AND status = 'pending'",
            ).map_err(|e| e.to_string())?;
            let rows = stmt.query_map([project_id], |r| {
                Ok(FileToParse {
                    file_id: r.get(0)?,
                    relative_path: r.get(1)?,
                    extension: r.get(2)?,
                })
            }).map_err(|e| e.to_string())?;

            let mut list = Vec::new();
            for r in rows {
                if let Ok(item) = r {
                    list.push(item);
                }
            }
            list
        };

        let total_to_parse = files_to_parse.len();
        let mut stage2_parsed_map: std::collections::HashMap<i64, FileParseResult> =
            std::collections::HashMap::new();
        if total_to_parse > 0 {
            let pool = ParserWorkerPool::new(WorkerPoolConfig::default());
            let cancel_for_worker = cancel_flag.clone();
            let cb_parse = progress_cb.clone();
            let parsed_results = pool.parse_project_files(
                root_path,
                files_to_parse,
                cancel_for_worker,
                move |p| {
                    cb_parse(PipelineProgress {
                        project_id,
                        stage: PipelineStage::Parsing,
                        message: format!("Parsing: {}", p.current_file),
                        count: p.files_parsed,
                        total: p.total_files,
                    });
                },
            ).map_err(|e| e.to_string())?;

            for (file_id, result) in parsed_results {
                if cancel_flag.load(Ordering::Relaxed) {
                    break;
                }
                if let Err(e) = persist_file_parse_result(conn, project_id, file_id, &result) {
                    eprintln!("Failed to persist parsed symbols for {}: {}", result.relative_path, e);
                    let err_msg = format!("Failed to persist symbols: {}", e);
                    let _ = conn.execute(
                        "UPDATE files SET status = 'error', error_message = ?1 WHERE id = ?2",
                        params![err_msg, file_id],
                    );
                } else {
                    stage2_parsed_map.insert(file_id, result);
                }
            }
        }

        let parsed_count: i64 = conn.query_row(
            "SELECT count(*) FROM files WHERE project_id = ?1 AND status = 'parsed'",
            params![project_id],
            |r| r.get(0),
        ).unwrap_or(0);

        conn.execute(
            "UPDATE analysis_runs SET files_parsed = ?1 WHERE id = ?2",
            params![parsed_count, run_id],
        ).ok();

        Self::abort_if_cancelled(conn, run_id, &cancel_flag, "Pipeline cancelled")?;

        // ================= STAGE 3: ANALYZING =================
        let _ = conn.execute(
            "UPDATE analysis_runs SET status = 'analyzing' WHERE id = ?1",
            params![run_id],
        );

        progress_cb(PipelineProgress {
            project_id,
            stage: PipelineStage::Analyzing,
            message: "Analyzing architecture & dependencies...".to_string(),
            count: 0,
            total: 0,
        });

        let files: Vec<(i64, String)> = {
            let mut stmt = conn
                .prepare("SELECT id, relative_path FROM files WHERE project_id = ?1")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([project_id], |row| Ok((row.get(0)?, row.get(1)?)))
                .map_err(|e| e.to_string())?;
            let mut list = Vec::new();
            for r in rows {
                if let Ok(item) = r {
                    list.push(item);
                }
            }
            list
        };

        // Clean previous dependencies so fresh analysis is consistent
        conn.execute("DELETE FROM import_edges WHERE project_id = ?1", params![project_id]).ok();
        conn.execute("DELETE FROM manifest_dependencies WHERE project_id = ?1", params![project_id]).ok();

        let parser = ParserManager::new();
        let max_file_size = ParserLimits::default().max_file_size_bytes as u64;

        // Read and parse on all cores. Files parsed earlier in this run reuse that result;
        // unchanged files are parsed again here because analysis needs their imports and symbols.
        let pre_parsed: Vec<Option<FileParseResult>> =
            files.iter().map(|(id, _)| stage2_parsed_map.remove(id)).collect();
        let loaded: Vec<Option<(String, Option<FileParseResult>)>> = files
            .par_iter()
            .zip(pre_parsed.into_par_iter())
            .map(|((_, rel_path), pre)| {
                if cancel_flag.load(Ordering::Relaxed) {
                    return None;
                }
                let abs_path = root_path.join(rel_path);
                let meta = fs::metadata(&abs_path).ok()?;
                if !meta.is_file() || meta.len() > max_file_size {
                    return None;
                }
                let bytes = fs::read(&abs_path).ok()?;
                if bytes.contains(&0) {
                    return None;
                }
                let content = String::from_utf8(bytes).ok()?;
                let parsed = match abs_path.extension().and_then(|s| s.to_str()) {
                    Some(e) if matches!(e, "ts" | "tsx" | "js" | "jsx" | "py" | "go") => {
                        pre.or_else(|| parser.parse_source(rel_path, Some(e), &content).ok())
                    }
                    _ => None,
                };
                Some((content, parsed))
            })
            .collect();

        Self::abort_if_cancelled(conn, run_id, &cancel_flag, "Pipeline cancelled")?;

        // Each file's text is kept once; parsed results point at it by index.
        let mut all_files: Vec<(String, String)> = Vec::new();
        let mut parsed_results: Vec<(String, FileParseResult, usize)> = Vec::new();
        let mut manifest_deps: Vec<ManifestDependency> = Vec::new();
        let mut raw_imports = Vec::new();

        for ((file_id, rel_path), item) in files.iter().zip(loaded) {
            let Some((content, parsed)) = item else { continue };

            let is_package_json = rel_path == "package.json"
                || (rel_path.ends_with("/package.json") || rel_path.ends_with(r"\package.json"));
            let is_requirements = rel_path == "requirements.txt"
                || (rel_path.ends_with("/requirements.txt") || rel_path.ends_with(r"\requirements.txt"));
            let is_pyproject = rel_path == "pyproject.toml"
                || (rel_path.ends_with("/pyproject.toml") || rel_path.ends_with(r"\pyproject.toml"));
            let is_go_mod = rel_path == "go.mod"
                || rel_path.ends_with("/go.mod") || rel_path.ends_with(r"\go.mod");

            if is_package_json {
                if let Ok(deps) = parse_package_json(&content, rel_path) {
                    GraphStore::insert_manifest_dependencies(conn, project_id, *file_id, &deps).ok();
                    manifest_deps.extend(deps);
                }
            } else if is_requirements {
                if let Ok(deps) = parse_requirements_txt(&content, rel_path) {
                    GraphStore::insert_manifest_dependencies(conn, project_id, *file_id, &deps).ok();
                    manifest_deps.extend(deps);
                }
            } else if is_pyproject {
                if let Ok(deps) = parse_pyproject_toml(&content, rel_path) {
                    GraphStore::insert_manifest_dependencies(conn, project_id, *file_id, &deps).ok();
                    manifest_deps.extend(deps);
                }
            } else if is_go_mod {
                let deps = parse_go_mod(&content, rel_path);
                GraphStore::insert_manifest_dependencies(conn, project_id, *file_id, &deps).ok();
                manifest_deps.extend(deps);
            }

            all_files.push((rel_path.clone(), content));
            if let Some(parsed) = parsed {
                for imp in &parsed.imports {
                    raw_imports.push(FileImportItem {
                        source_file_id: *file_id,
                        source_file_path: rel_path.clone(),
                        source_module: imp.source_module.clone(),
                        imported_name: imp.imported_name.clone(),
                        is_type_only: imp.is_type_only,
                        line_number: imp.line_number,
                        source_evidence_id: None,
                    });
                }
                parsed_results.push((rel_path.clone(), parsed, all_files.len() - 1));
            }
        }

        Self::abort_if_cancelled(conn, run_id, &cancel_flag, "Pipeline cancelled")?;

        let tsconfig_content = fs::read_to_string(root_path.join("tsconfig.json")).ok();
        let go_mod_content = fs::read_to_string(root_path.join("go.mod")).ok();
        let resolver = ProjectGraphResolver::new(&files, tsconfig_content.as_deref())
            .with_go_mod(go_mod_content.as_deref());
        let edges = resolver.resolve_all(&raw_imports);
        GraphStore::insert_import_edges(conn, project_id, &edges).ok();

        // Resolve cross-file calls after import_edges are persisted
        CallResolver::resolve_project_calls_cancellable(conn, project_id, &cancel_flag).ok();
        Self::abort_if_cancelled(conn, run_id, &cancel_flag, "Pipeline cancelled")?;

        // Refresh cycle and unused-dependency findings using Docs-compatible metadata_json
        conn.execute(
            "DELETE FROM findings WHERE project_id = ?1 AND category IN ('circular_dependency', 'unused_dependency')",
            params![project_id],
        ).ok();

        let cycles = CycleDetector::find_circular_dependencies(&edges);
        for cycle in cycles {
            let desc = cycle.cycle_files.join(" <-> ");
            let meta = serde_json::json!({ "cycle": cycle.cycle_files }).to_string();
            GraphStore::insert_finding(
                conn,
                project_id,
                "circular_dependency",
                "Circular cycle detected",
                &desc,
                "medium",
                "static",
                None,
                &meta,
            ).ok();
        }

        let unused = UnusedDependencyDetector::find_unused(&manifest_deps, &edges);
        for u in unused {
            if u.is_likely_tooling {
                continue;
            }
            let desc = format!("{} ({})", u.package_name, u.source_file);
            let evidence_id = GraphStore::insert_finding_evidence(
                conn,
                project_id,
                &u.source_file,
                u.line_number.unwrap_or(1),
                &desc,
                "inferred",
                "manifest_entry",
            );
            let meta = serde_json::json!({
                "package_name": u.package_name,
                "file": u.source_file,
                "line": u.line_number.unwrap_or(1),
                "is_tooling": u.is_likely_tooling,
            }).to_string();
            GraphStore::insert_finding(
                conn,
                project_id,
                "unused_dependency",
                "Potentially unused dependency",
                &desc,
                "low",
                "inferred",
                evidence_id,
                &meta,
            ).ok();
        }

        let all_files_refs: Vec<(String, &str)> = all_files
            .iter()
            .map(|(p, c)| (p.clone(), c.as_str()))
            .collect();

        let parsed_refs: Vec<(String, &FileParseResult, &str)> = parsed_results
            .iter()
            .map(|(p, res, idx)| (p.clone(), res, all_files[*idx].1.as_str()))
            .collect();

        Self::abort_if_cancelled(conn, run_id, &cancel_flag, "Pipeline cancelled")?;
        let report = ArchitectureAnalyzer::analyze(&all_files_refs, &parsed_refs, &manifest_deps, &edges);

        let endpoints = ApiExtractor::extract(&all_files_refs);
        let client_calls = ApiExtractor::extract_client_calls(&all_files_refs);
        ApiStore::replace_endpoints(conn, project_id, &endpoints, &client_calls).map_err(|e| e.to_string())?;
        let (engines, schemas) = DatabaseExtractor::extract(&all_files_refs);
        DatabaseStore::replace(conn, project_id, &engines, &schemas).map_err(|e| e.to_string())?;
        GraphStore::refresh_complexity_findings_with_threshold(conn, project_id, complexity_threshold)
            .map_err(|e| e.to_string())?;
        let mut secret_candidates = SecretDetector::scan(&all_files_refs);
        secret_candidates.extend(crate::health::scan_env_files(root_path));
        GraphStore::refresh_health_findings(conn, project_id, &secret_candidates).map_err(|e| e.to_string())?;
        let unused_exports = UnusedExportDetector::detect(conn, project_id).unwrap_or_default();
        GraphStore::append_unused_export_findings(conn, project_id, &unused_exports)
            .map_err(|e| e.to_string())?;
        let all_paths: Vec<String> = files.iter().map(|(_, p)| p.clone()).collect();
        let route_files: Vec<String> = endpoints.iter().map(|e| e.file_path.clone()).collect();
        let unreachable = crate::graph::reachability::unreachable_files(&all_paths, &edges, &report.entry_points, &route_files);
        GraphStore::append_unreachable_file_findings(conn, project_id, &unreachable)
            .map_err(|e| e.to_string())?;

        // Runs after refresh_health_findings, which clears all 'security' findings for this project.
        let (vulnerable, vuln_status) = crate::vuln::scan(root_path, vulnerability_db.as_deref());
        GraphStore::append_vulnerable_dependency_findings(conn, project_id, &vulnerable)
            .map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE analysis_runs SET vuln_scan_json = ?1 WHERE id = ?2",
            params![serde_json::to_string(&vuln_status).unwrap_or_default(), run_id],
        ).map_err(|e| e.to_string())?;

        Self::abort_if_cancelled(conn, run_id, &cancel_flag, "Pipeline cancelled")?;
        ArchStore::persist_architecture(
            conn,
            project_id,
            &report.frameworks,
            &report.declared_only,
            &report.entry_points,
            &report.modules,
            &report.architecture_model,
        ).map_err(|e| e.to_string())?;

        Self::abort_if_cancelled(conn, run_id, &cancel_flag, "Pipeline cancelled")?;
        let edited_or_removed: Vec<String> = changed_modified.iter().chain(changed_deleted.iter()).cloned().collect();
        crate::docs::store::DocStore::mark_sections_stale_for_files(conn, project_id, &edited_or_removed)
            .map_err(|e| e.to_string())?;
        let snapshot = crate::store::changes::capture_snapshot(
            conn,
            project_id,
            changed_added,
            changed_modified,
            changed_deleted,
        )
        .map_err(|e| e.to_string())?;
        crate::store::changes::save_snapshot(conn, run_id, &snapshot).map_err(|e| e.to_string())?;
        crate::store::evidence::prune_unreferenced(conn, project_id).map_err(|e| e.to_string())?;

        // ================= STAGE 4: COMPLETED =================
        let duration_ms = start_time.elapsed().as_millis() as u64;
        conn.execute(
            "UPDATE analysis_runs 
             SET status = 'completed', completed_at = CURRENT_TIMESTAMP, duration_ms = ?1 
             WHERE id = ?2",
            params![duration_ms as i64, run_id],
        ).map_err(|e| e.to_string())?;

        progress_cb(PipelineProgress {
            project_id,
            stage: PipelineStage::Completed,
            message: "Analysis completed successfully".to_string(),
            count: total_scanned,
            total: total_scanned,
        });

        Ok(report)
    }

    /// Marks runs left unfinished by a crash or forced quit as failed.
    /// Call once at app startup, before any scan can be running.
    pub fn fail_interrupted_runs(conn: &Connection) -> rusqlite::Result<usize> {
        conn.execute(
            "UPDATE analysis_runs
             SET status = 'failed', completed_at = CURRENT_TIMESTAMP,
                 error_summary = 'Interrupted: the app closed before this analysis finished'
             WHERE status IN ('in_progress', 'scanned', 'parsing', 'analyzing')",
            [],
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::connection::open_in_memory;
    use crate::store::migrations::run_migrations;
    use crate::store::projects::{create_or_get_project, update_project_settings};
    use tempfile::tempdir;

    #[test]
    fn second_run_reports_what_changed_since_the_first() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("package.json"), r#"{"name":"c","dependencies":{"react":"^18.0.0"}}"#).unwrap();
        fs::write(root.join("src/a.ts"), "export function a() { return 1; }
").unwrap();
        fs::write(root.join("src/old.ts"), "export const old = 1;
").unwrap();

        let mut conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let proj = create_or_get_project(&conn, &root.to_string_lossy(), "c").unwrap();
        let run = |conn: &mut Connection| {
            conn.execute("INSERT INTO analysis_runs (project_id, status) VALUES (?1, 'in_progress')", params![proj.id]).unwrap();
            let run_id = conn.last_insert_rowid();
            PipelineRunner::run(conn, proj.id, run_id, root, Arc::new(AtomicBool::new(false)), |_| {}).unwrap();
        };

        run(&mut conn);
        assert!(crate::store::changes::latest_changes(&conn, proj.id).unwrap().is_none());

        fs::write(root.join("src/a.ts"), "export function a() { return 2; }
").unwrap();
        fs::remove_file(root.join("src/old.ts")).unwrap();
        fs::write(root.join("src/new.ts"), "export const fresh = 1;
").unwrap();
        fs::write(root.join("package.json"), r#"{"name":"c","dependencies":{"react":"^18.0.0","zod":"^3"}}"#).unwrap();
        run(&mut conn);

        let changes = crate::store::changes::latest_changes(&conn, proj.id).unwrap().unwrap();
        assert_eq!(changes.files_added.paths, vec!["src/new.ts"]);
        assert!(changes.files_modified.paths.contains(&"src/a.ts".to_string()));
        assert_eq!(changes.files_deleted.paths, vec!["src/old.ts"]);
        assert_eq!(changes.added_packages.len(), 1);
        assert_eq!(changes.added_packages[0].name, "zod");
    }

    #[test]
    fn repeated_scans_do_not_grow_the_evidence_table() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("package.json"), r#"{"name":"g","dependencies":{"express":"^4"}}"#).unwrap();
        fs::write(root.join("src/a.ts"), "import { b } from './b';
import express from 'express';
const app = express();
app.get('/api/a', () => b());
const key = 'sk_live_abcdefghijklmnop';
").unwrap();
        fs::write(root.join("src/b.ts"), "export function b() { return fetch('/api/a'); }
").unwrap();

        let mut conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let proj = create_or_get_project(&conn, &root.to_string_lossy(), "g").unwrap();
        let mut counts = Vec::new();
        for _ in 0..3 {
            conn.execute("INSERT INTO analysis_runs (project_id, status) VALUES (?1, 'in_progress')", params![proj.id]).unwrap();
            let run_id = conn.last_insert_rowid();
            PipelineRunner::run(&mut conn, proj.id, run_id, root, Arc::new(AtomicBool::new(false)), |_| {}).unwrap();
            let n: i64 = conn.query_row("SELECT count(*) FROM source_evidence", [], |r| r.get(0)).unwrap();
            counts.push(n);
        }
        assert!(counts[0] > 0);
        assert_eq!(counts[1], counts[0], "evidence grew on re-scan: {:?}", counts);
        assert_eq!(counts[2], counts[0], "evidence grew on re-scan: {:?}", counts);
        // findings still point at real evidence after pruning
        let dangling: i64 = conn.query_row(
            "SELECT count(*) FROM findings f WHERE f.source_evidence_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM source_evidence e WHERE e.id = f.source_evidence_id)",
            [], |r| r.get(0)).unwrap();
        assert_eq!(dangling, 0);
    }

    #[test]
    fn analyzes_a_go_module() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("internal/db")).unwrap();
        fs::write(
            root.join("go.mod"),
            "module example.com/shop\n\ngo 1.22\n\nrequire (\n\tgithub.com/google/uuid v1.6.0\n\tgithub.com/gin-gonic/gin v1.10.0\n\tgolang.org/x/text v0.14.0 // indirect\n)\n",
        ).unwrap();
        fs::write(
            root.join("main.go"),
            "package main\n\nimport (\n\t\"fmt\"\n\t\"example.com/shop/internal/db\"\n\t\"github.com/google/uuid/v2x\"\n)\n\nfunc main() { fmt.Println(db.Open(), uuid.New()) }\n",
        ).unwrap();
        fs::write(root.join("internal/db/db.go"), "package db\n\n// Open connects.\nfunc Open() string { return \"ok\" }\n").unwrap();

        let mut conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let proj = create_or_get_project(&conn, &root.to_string_lossy(), "shop").unwrap();
        conn.execute("INSERT INTO analysis_runs (project_id, status) VALUES (?1, 'in_progress')", params![proj.id]).unwrap();
        let run_id = conn.last_insert_rowid();
        PipelineRunner::run(&mut conn, proj.id, run_id, root, Arc::new(AtomicBool::new(false)), |_| {}).unwrap();

        let open_symbol: (String, i64) = conn.query_row(
            "SELECT kind, is_exported FROM symbols WHERE project_id = ?1 AND name = 'Open'",
            params![proj.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        ).unwrap();
        assert_eq!(open_symbol, ("function".to_string(), 1));

        let internal_target: String = conn.query_row(
            "SELECT f.relative_path FROM import_edges e JOIN files f ON f.id = e.target_file_id
             WHERE e.project_id = ?1 AND e.target_module = 'example.com/shop/internal/db' AND e.resolution_status = 'internal'",
            params![proj.id],
            |r| r.get(0),
        ).unwrap();
        assert_eq!(internal_target, "internal/db/db.go");

        let mut stmt = conn.prepare(
            "SELECT json_extract(metadata_json, '$.package_name') FROM findings
             WHERE project_id = ?1 AND category = 'unused_dependency' ORDER BY 1",
        ).unwrap();
        let unused: Vec<String> = stmt.query_map(params![proj.id], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect();
        // gin is never imported; uuid is (via a sub-path); x/text is indirect and never reported.
        assert_eq!(unused, vec!["github.com/gin-gonic/gin"]);
    }

    #[test]
    fn fail_interrupted_runs_only_touches_unfinished_runs() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let proj = create_or_get_project(&conn, "/tmp/interrupted", "interrupted").unwrap();
        for status in ["completed", "parsing", "in_progress", "cancelled"] {
            conn.execute(
                "INSERT INTO analysis_runs (project_id, status) VALUES (?1, ?2)",
                params![proj.id, status],
            ).unwrap();
        }

        assert_eq!(PipelineRunner::fail_interrupted_runs(&conn).unwrap(), 2);

        let statuses: Vec<String> = conn
            .prepare("SELECT status FROM analysis_runs ORDER BY id").unwrap()
            .query_map([], |r| r.get(0)).unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(statuses, vec!["completed", "failed", "failed", "cancelled"]);
    }

    #[test]
    fn test_pipeline_resolves_calls_cycles_unused_and_ignores() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("ignored_gen")).unwrap();

        fs::write(
            root.join("package.json"),
            r#"{"name":"pipe-test","dependencies":{"unusedpkg":"^1.0.0"}}"#,
        ).unwrap();
        fs::write(
            root.join("src/a.ts"),
            "import { bHelper } from './b';\nexport function aMain() { return bHelper(); }\n",
        ).unwrap();
        fs::write(
            root.join("src/b.ts"),
            "import { aMain } from './a';\nexport function bHelper() { return aMain; }\n",
        ).unwrap();
        fs::write(
            root.join("ignored_gen/skip.ts"),
            "export function shouldBeIgnored() { return 42; }\n",
        ).unwrap();

        let mut conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let proj = create_or_get_project(&conn, &root.to_string_lossy(), "pipe-test").unwrap();
        update_project_settings(&conn, proj.id, r#"{"ignore_patterns":["ignored_gen/**"]}"#).unwrap();

        conn.execute(
            "INSERT INTO analysis_runs (project_id, status) VALUES (?1, 'in_progress')",
            params![proj.id],
        ).unwrap();
        let run_id = conn.last_insert_rowid();

        let cancel = Arc::new(AtomicBool::new(false));
        PipelineRunner::run(&mut conn, proj.id, run_id, root, cancel, |_| {}).unwrap();

        // 1. Custom ignore_patterns from settings_json respected
        let ignored_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM files WHERE project_id = ?1 AND relative_path LIKE '%skip.ts'",
            params![proj.id],
            |r| r.get(0),
        ).unwrap();
        assert_eq!(ignored_count, 0, "ignored_gen/skip.ts should be ignored by settings_json");

        // 2. Cross-file call resolution populated callers_json AFTER import_edges persisted
        let callers_json: String = conn.query_row(
            "SELECT COALESCE(callers_json, '[]') FROM functions WHERE project_id = ?1 AND name = 'bHelper'",
            params![proj.id],
            |r| r.get(0),
        ).unwrap();
        assert!(callers_json.contains("aMain"), "Expected bHelper callers_json to include aMain, got {}", callers_json);

        // 3. CycleDetector and UnusedDependencyDetector findings populated with structured metadata
        let cycle_meta: String = conn.query_row(
            "SELECT metadata_json FROM findings WHERE project_id = ?1 AND category = 'circular_dependency' LIMIT 1",
            params![proj.id],
            |r| r.get(0),
        ).unwrap();
        let cycle_val: serde_json::Value = serde_json::from_str(&cycle_meta).unwrap();
        assert!(cycle_val.get("cycle").and_then(|v| v.as_array()).map(|a| !a.is_empty()).unwrap_or(false));

        let (unused_meta, unused_ev_id): (String, Option<i64>) = conn.query_row(
            "SELECT metadata_json, source_evidence_id FROM findings WHERE project_id = ?1 AND category = 'unused_dependency' LIMIT 1",
            params![proj.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        ).unwrap();
        let unused_val: serde_json::Value = serde_json::from_str(&unused_meta).unwrap();
        assert_eq!(unused_val.get("package_name").and_then(|v| v.as_str()), Some("unusedpkg"));
        assert!(unused_ev_id.is_some(), "Expected unused_dependency finding to link source_evidence provenance");
    }

    #[test]
    fn pipeline_stops_when_cancelled_at_stage_three() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("src/a.ts"), "export function alpha() { return 1; }\n").unwrap();

        let mut conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let proj = create_or_get_project(&conn, &root.to_string_lossy(), "cancel-stage3").unwrap();
        conn.execute(
            "INSERT INTO analysis_runs (project_id, status) VALUES (?1, 'in_progress')",
            params![proj.id],
        ).unwrap();
        let run_id = conn.last_insert_rowid();

        let cancel = Arc::new(AtomicBool::new(false));
        let cancel_on_stage3 = cancel.clone();
        let res = PipelineRunner::run(&mut conn, proj.id, run_id, root, cancel, move |p| {
            if p.stage == PipelineStage::Analyzing {
                cancel_on_stage3.store(true, Ordering::Relaxed);
            }
        });

        assert!(res.is_err());
        let status: String = conn
            .query_row("SELECT status FROM analysis_runs WHERE id = ?1", params![run_id], |r| r.get(0))
            .unwrap();
        assert_eq!(status, "cancelled");
    }

    #[test]
    fn pipeline_tracks_dynamic_imports_and_skips_fixtures_and_rust_cfg_test() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("fixtures/demo")).unwrap();
        fs::create_dir_all(root.join("crates/core/src")).unwrap();

        fs::write(
            root.join("package.json"),
            r#"{"name":"dyn-test","dependencies":{"@tauri-apps/plugin-dialog":"^2.0.1"},"devDependencies":{"typescript":"^5.7.2","@tauri-apps/cli":"^2.1.0","jsdom":"^25.0.1"}}"#,
        ).unwrap();
        fs::write(
            root.join("src/main.ts"),
            "import { run } from './app';\nvoid run();\n",
        ).unwrap();
        fs::write(
            root.join("src/app.ts"),
            "export async function run() {\n  const { save } = await import('@tauri-apps/plugin-dialog');\n  const { renderChart } = await import('./chart');\n  const lazy = await import('./lazy');\n  return { save, renderChart, lazy };\n}\n",
        ).unwrap();
        fs::write(
            root.join("src/chart.ts"),
            "export function renderChart() { return 'ok'; }\n",
        ).unwrap();
        fs::write(
            root.join("src/lazy.ts"),
            "export function LazyView() { return 'lazy'; }\n",
        ).unwrap();
        fs::write(
            root.join("fixtures/demo/package.json"),
            r#"{"name":"demo","dependencies":{"uvicorn":"^0.30.0"}}"#,
        ).unwrap();
        fs::write(
            root.join("fixtures/demo/routes.py"),
            "def fixture_only():\n    return 'unused'\n",
        ).unwrap();
        fs::write(
            root.join("crates/core/src/lib.rs"),
            "pub fn rules(line: &str) -> bool { line.contains(\"sk_live_\") || line.contains(\"ssl_verify=false\") }\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn sample() {\n        let _k = \"sk_live_1234567890abcdef\";\n    }\n}\n",
        ).unwrap();

        let mut conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let proj = create_or_get_project(&conn, &root.to_string_lossy(), "dyn-test").unwrap();
        conn.execute(
            "INSERT INTO analysis_runs (project_id, status) VALUES (?1, 'in_progress')",
            params![proj.id],
        ).unwrap();
        let run_id = conn.last_insert_rowid();

        PipelineRunner::run(&mut conn, proj.id, run_id, root, Arc::new(AtomicBool::new(false)), |_| {}).unwrap();

        let categories: Vec<(String, String)> = conn
            .prepare("SELECT category, title FROM findings WHERE project_id = ?1")
            .unwrap()
            .query_map(params![proj.id], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .filter_map(|r| r.ok())
            .collect();

        assert!(
            categories.is_empty(),
            "Expected zero false-positive findings across dynamic imports, fixtures, and Rust cfg(test), got: {:?}",
            categories
        );
    }
}
