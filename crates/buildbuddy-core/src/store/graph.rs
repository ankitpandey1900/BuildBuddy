//! Import edges, findings and the file details the inspector shows.

use rusqlite::{params, Connection, OptionalExtension, Result};
use serde::{Deserialize, Serialize};

use crate::graph::model::{DependencyOverview, ImportEdge, ResolutionStatus};
use crate::manifest::ManifestDependency;
use crate::health::HealthFinding;

pub struct GraphStore;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StoredFinding {
    pub id: i64,
    pub category: String,
    pub title: String,
    pub description: String,
    pub severity: String,
    pub confidence: String,
    pub file_path: Option<String>,
    pub start_line: Option<i64>,
    pub end_line: Option<i64>,
    pub source_evidence_id: Option<i64>,
    pub metadata_json: String,
}

impl GraphStore {
    pub fn insert_import_edges(
        conn: &mut Connection,
        project_id: i64,
        edges: &[ImportEdge],
    ) -> Result<()> {
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        {
            let mut stmt = tx.prepare(
                "INSERT INTO import_edges (
                    project_id, source_file_id, target_file_id, target_module,
                    imported_name, is_type_only, line_number, resolution_status,
                    source_evidence_id
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            )?;

            for edge in edges {
                let evidence_id = if let Some(eid) = edge.source_evidence_id {
                    eid
                } else {
                    tx.query_row(
                        "INSERT INTO source_evidence (
                            project_id, file_path, start_line, end_line,
                            start_column, end_column, snippet, confidence, evidence_type
                        ) VALUES (?1, ?2, ?3, ?3, 0, 0, ?4, 'static', 'import_stmt')
                        RETURNING id",
                        params![
                            project_id,
                            edge.source_file_path,
                            edge.line_number as i64,
                            format!("import {} from '{}'", edge.imported_name, edge.target_module),
                        ],
                        |row| row.get(0),
                    )?
                };

                stmt.execute(params![
                    project_id,
                    edge.source_file_id,
                    edge.target_file_id,
                    edge.target_module,
                    edge.imported_name,
                    if edge.is_type_only { 1 } else { 0 },
                    edge.line_number as i64,
                    edge.resolution_status.as_str(),
                    evidence_id,
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn insert_manifest_dependencies(
        conn: &mut Connection,
        project_id: i64,
        manifest_file_id: i64,
        deps: &[ManifestDependency],
    ) -> Result<()> {
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        {
            let mut stmt = tx.prepare(
                "INSERT INTO manifest_dependencies (
                    project_id, manifest_file_id, package_name, version_spec,
                    dependency_type, source_evidence_id
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            )?;

            for dep in deps {
                let evidence_id: Option<i64> = if let Some(line) = dep.line_number {
                    // Create evidence row
                    tx.query_row(
                        "INSERT INTO source_evidence (
                            project_id, file_path, start_line, end_line,
                            start_column, end_column, snippet, confidence, evidence_type
                        ) VALUES (?1, ?2, ?3, ?4, 0, 0, ?5, 'confirmed', 'manifest_entry')
                        RETURNING id",
                        params![
                            project_id,
                            dep.source_file,
                            line as i64,
                            line as i64,
                            format!("{} ({})", dep.name, dep.version_spec.as_deref().unwrap_or("*")),
                        ],
                        |row| row.get(0),
                    ).ok()
                } else {
                    None
                };

                stmt.execute(params![
                    project_id,
                    manifest_file_id,
                    dep.name,
                    dep.version_spec,
                    dep.dep_type.as_str(),
                    evidence_id,
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn insert_finding_evidence(
        conn: &Connection,
        project_id: i64,
        file_path: &str,
        line_number: usize,
        snippet: &str,
        confidence: &str,
        evidence_type: &str,
    ) -> Option<i64> {
        let line = line_number.max(1) as i64;
        conn.query_row(
            "INSERT INTO source_evidence (
                project_id, file_path, start_line, end_line,
                start_column, end_column, snippet, confidence, evidence_type
            ) VALUES (?1, ?2, ?3, ?4, 0, 0, ?5, ?6, ?7)
            RETURNING id",
            params![
                project_id,
                file_path,
                line,
                line,
                snippet,
                confidence,
                evidence_type,
            ],
            |row| row.get(0),
        )
        .ok()
    }

    pub fn insert_finding(
        conn: &Connection,
        project_id: i64,
        category: &str,
        title: &str,
        description: &str,
        severity: &str,
        confidence: &str,
        source_evidence_id: Option<i64>,
        metadata_json: &str,
    ) -> Result<i64> {
        conn.query_row(
            "INSERT INTO findings (
                project_id, category, title, description, severity, confidence,
                source_evidence_id, metadata_json
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            RETURNING id",
            params![
                project_id,
                category,
                title,
                description,
                severity,
                confidence,
                source_evidence_id,
                metadata_json,
            ],
            |row| row.get(0),
        )
    }

    pub fn get_import_edges(
        conn: &Connection,
        project_id: i64,
    ) -> Result<Vec<ImportEdge>> {
        let mut stmt = conn.prepare(
            "SELECT e.source_file_id, sf.relative_path, e.target_file_id, tf.relative_path,
                    e.target_module, e.imported_name, e.is_type_only, e.line_number,
                    e.resolution_status, e.source_evidence_id
             FROM import_edges e
             JOIN files sf ON e.source_file_id = sf.id
             LEFT JOIN files tf ON e.target_file_id = tf.id
             WHERE e.project_id = ?1
             ORDER BY e.id ASC",
        )?;

        let rows = stmt.query_map(params![project_id], |row| {
            let res_status_str: String = row.get(8)?;
            let resolution_status = ResolutionStatus::from_str(&res_status_str)
                .unwrap_or(ResolutionStatus::Unresolved);

            Ok(ImportEdge {
                source_file_id: row.get(0)?,
                source_file_path: row.get(1)?,
                target_file_id: row.get(2)?,
                target_file_path: row.get(3)?,
                target_module: row.get(4)?,
                imported_name: row.get(5)?,
                is_type_only: row.get::<_, i64>(6)? != 0,
                line_number: row.get::<_, i64>(7)? as usize,
                resolution_status,
                source_evidence_id: row.get(9)?,
            })
        })?;

        let mut edges = Vec::new();
        for r in rows {
            edges.push(r?);
        }
        Ok(edges)
    }

    pub fn get_dependency_overview(
        conn: &Connection,
        project_id: i64,
    ) -> Result<DependencyOverview> {
        let internal_count: usize = conn.query_row(
            "SELECT COUNT(*) FROM import_edges WHERE project_id = ?1 AND resolution_status = 'internal'",
            params![project_id],
            |r| r.get(0),
        )?;

        let external_count: usize = conn.query_row(
            "SELECT COUNT(DISTINCT target_module) FROM import_edges WHERE project_id = ?1 AND resolution_status = 'external'",
            params![project_id],
            |r| r.get(0),
        )?;

        let unresolved_count: usize = conn.query_row(
            "SELECT COUNT(*) FROM import_edges WHERE project_id = ?1 AND resolution_status = 'unresolved'",
            params![project_id],
            |r| r.get(0),
        )?;

        let circular_cycles_count: usize = conn.query_row(
            "SELECT COUNT(*) FROM findings WHERE project_id = ?1 AND category = 'circular_dependency'",
            params![project_id],
            |r| r.get(0),
        )?;

        let unused_dependencies_count: usize = conn.query_row(
            "SELECT COUNT(*) FROM findings WHERE project_id = ?1 AND category = 'unused_dependency'",
            params![project_id],
            |r| r.get(0),
        )?;

        Ok(DependencyOverview {
            internal_edges_count: internal_count,
            external_dependencies_count: external_count,
            unresolved_count,
            circular_cycles_count,
            unused_dependencies_count,
        })
    }

    /// Rebuild findings that are derived directly from persisted function metrics.
    /// A complexity score is an objective static metric, while the threshold is a
    /// review prompt rather than a claim that the function is defective.
    pub fn refresh_complexity_findings(conn: &Connection, project_id: i64) -> Result<()> {
        Self::refresh_complexity_findings_with_threshold(conn, project_id, 10)
    }

    pub fn refresh_complexity_findings_with_threshold(
        conn: &Connection,
        project_id: i64,
        threshold: i64,
    ) -> Result<()> {
        let min_complexity = threshold.clamp(3, 50);
        let high_cutoff = min_complexity + 5;
        conn.execute(
            "DELETE FROM findings WHERE project_id = ?1 AND category = 'complexity'",
            params![project_id],
        )?;

        let mut statement = conn.prepare(
            "SELECT func.name, func.cyclomatic_complexity, f.relative_path,
                    evidence.start_line, evidence.end_line, func.source_evidence_id
             FROM functions func
             JOIN files f ON f.id = func.file_id
             LEFT JOIN source_evidence evidence ON evidence.id = func.source_evidence_id
             WHERE func.project_id = ?1 AND func.cyclomatic_complexity >= ?2
             ORDER BY func.cyclomatic_complexity DESC, f.relative_path ASC, func.name ASC",
        )?;
        let rows = statement.query_map(params![project_id, min_complexity], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<i64>>(3)?,
                row.get::<_, Option<i64>>(4)?,
                row.get::<_, Option<i64>>(5)?,
            ))
        })?;

        for row in rows {
            let (name, complexity, file_path, start_line, end_line, evidence_id) = row?;
            let severity = if complexity >= high_cutoff { "high" } else { "medium" };
            let title = format!("High complexity: {}", name);
            let description = format!(
                "{} has cyclomatic complexity {}. Review its branching and loop paths before changing it.",
                name, complexity
            );
            let metadata = format!(
                r#"{{"function_name":{},"cyclomatic_complexity":{},"threshold":{},"file_path":{},"start_line":{},"end_line":{}}}"#,
                serde_json::to_string(&name).unwrap_or_default(),
                complexity,
                min_complexity,
                serde_json::to_string(&file_path).unwrap_or_default(),
                start_line.map_or("null".to_string(), |line| line.to_string()),
                end_line.map_or("null".to_string(), |line| line.to_string()),
            );
            Self::insert_finding(
                conn,
                project_id,
                "complexity",
                &title,
                &description,
                severity,
                "static",
                evidence_id,
                &metadata,
            )?;
        }
        Ok(())
    }

    pub fn append_unused_export_findings(
        conn: &Connection,
        project_id: i64,
        candidates: &[crate::graph::UnusedExportCandidate],
    ) -> Result<()> {
        for candidate in candidates {
            let title = format!("Unused export: {}", candidate.exported_name);
            let description = format!(
                "'{}' in {} is exported but has no cross-file import or call references.",
                candidate.exported_name, candidate.file_path
            );
            let metadata = format!(
                r#"{{"rule":"unused_export","symbol":{},"file_path":{},"line":{}}}"#,
                serde_json::to_string(&candidate.exported_name).unwrap_or_default(),
                serde_json::to_string(&candidate.file_path).unwrap_or_default(),
                candidate.line_number,
            );
            Self::insert_finding(
                conn,
                project_id,
                "dead_code",
                &title,
                &description,
                "low",
                "static",
                candidate.source_evidence_id,
                &metadata,
            )?;
        }
        Ok(())
    }

    /// Status of the dependency-vulnerability check from the most recent run that recorded one.
    pub fn get_latest_vuln_scan(conn: &Connection, project_id: i64) -> Result<Option<crate::vuln::VulnScanStatus>> {
        let raw: Option<String> = conn
            .query_row(
                "SELECT vuln_scan_json FROM analysis_runs
                 WHERE project_id = ?1 AND vuln_scan_json IS NOT NULL
                 ORDER BY id DESC LIMIT 1",
                params![project_id],
                |r| r.get(0),
            )
            .optional()?;
        Ok(raw.and_then(|json| serde_json::from_str(&json).ok()))
    }

    /// One security finding per (package version, advisory), anchored to the lockfile line.
    pub fn append_vulnerable_dependency_findings(
        conn: &Connection,
        project_id: i64,
        matches: &[crate::vuln::VulnerableMatch],
    ) -> Result<()> {
        for m in matches {
            let p = &m.package;
            let a = &m.advisory;
            let title = format!("{} {} has a known vulnerability ({})", p.name, p.version, a.id);
            let mut description = if a.summary.is_empty() { a.id.clone() } else { a.summary.clone() };
            if !description.ends_with('.') {
                description.push('.');
            }
            match &m.fixed_in {
                Some(fix) => description.push_str(&format!(" Fixed in {}.", fix)),
                None => description.push_str(" The advisory lists no fixed version."),
            }
            let cves: Vec<&str> = a.aliases.iter().filter(|x| x.starts_with("CVE-")).map(String::as_str).collect();
            if !cves.is_empty() {
                description.push_str(&format!(" Also tracked as {}.", cves.join(", ")));
            }
            let evidence_id = Self::insert_finding_evidence(
                conn,
                project_id,
                &p.lockfile,
                p.line,
                &format!("{} {} ({})", p.name, p.version, p.ecosystem),
                "static",
                "manifest_entry",
            );
            let metadata = serde_json::json!({
                "rule": "known_vulnerable_dependency",
                "cwe": a.cwe_ids.first().cloned().unwrap_or_else(|| "CWE-1395".to_string()),
                "advisory_id": a.id,
                "aliases": a.aliases,
                "ecosystem": p.ecosystem,
                "package": p.name,
                "version": p.version,
                "fixed_in": m.fixed_in,
                "file_path": p.lockfile,
                "line": p.line,
            })
            .to_string();
            Self::insert_finding(conn, project_id, "security", &title, &description, a.severity, "static", evidence_id, &metadata)?;
        }
        Ok(())
    }

    /// Files no import chain from an entry point reaches (category dead_code, cleared with health findings).
    pub fn append_unreachable_file_findings(conn: &Connection, project_id: i64, paths: &[String]) -> Result<()> {
        for path in paths {
            let evidence_id = Self::insert_finding_evidence(conn, project_id, path, 1, "File-level reachability", "inferred", "heuristic");
            let metadata = serde_json::json!({
                "rule": "unreachable_file",
                "cwe": crate::health::cwe_for_rule("unreachable_file"),
                "file_path": path,
                "line": 1,
            })
            .to_string();
            Self::insert_finding(
                conn,
                project_id,
                "dead_code",
                "File not reached from any entry point",
                "No chain of imports from a detected entry point or route reaches this file. It may be unused, or loaded in a way static imports do not show (dynamic import, plugin, script).",
                "low",
                "inferred",
                evidence_id,
                &metadata,
            )?;
        }
        Ok(())
    }

    pub fn refresh_health_findings(conn: &Connection, project_id: i64, candidates: &[HealthFinding]) -> Result<()> {
        conn.execute("DELETE FROM findings WHERE project_id = ?1 AND category IN ('security', 'dead_code')", params![project_id])?;
        for candidate in candidates {
            let evidence_type = if candidate.confidence == "inferred" { "heuristic" } else { "source_pattern" };
            let evidence_id = conn.query_row(
                "INSERT INTO source_evidence (project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type)
                 VALUES (?1, ?2, ?3, ?3, 0, 0, ?4, ?5, ?6) RETURNING id",
                params![project_id, candidate.file_path, candidate.line_number as i64, candidate.evidence_snippet, candidate.confidence, evidence_type], |row| row.get(0),
            )?;
            let metadata = serde_json::json!({
                "rule": candidate.rule,
                "cwe": crate::health::cwe_for_rule(candidate.rule),
                "file_path": candidate.file_path,
                "line": candidate.line_number,
            })
            .to_string();
            Self::insert_finding(conn, project_id, candidate.category, candidate.title, candidate.description, candidate.severity, candidate.confidence, Some(evidence_id), &metadata)?;
        }
        Ok(())
    }

    pub fn get_findings(conn: &Connection, project_id: i64) -> Result<Vec<StoredFinding>> {
        let mut statement = conn.prepare(
            "SELECT finding.id, finding.category, finding.title, finding.description,
                    finding.severity, finding.confidence, evidence.file_path,
                    evidence.start_line, evidence.end_line, finding.source_evidence_id,
                    finding.metadata_json
             FROM findings finding
             LEFT JOIN source_evidence evidence ON evidence.id = finding.source_evidence_id
             WHERE finding.project_id = ?1
             ORDER BY CASE finding.severity
                WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2
                WHEN 'low' THEN 3 ELSE 4 END, finding.id ASC",
        )?;
        let findings = statement
            .query_map(params![project_id], |row| {
                Ok(StoredFinding {
                    id: row.get(0)?, category: row.get(1)?, title: row.get(2)?,
                    description: row.get(3)?, severity: row.get(4)?, confidence: row.get(5)?,
                    file_path: row.get(6)?, start_line: row.get(7)?, end_line: row.get(8)?,
                    source_evidence_id: row.get(9)?, metadata_json: row.get(10)?,
                })
            })?
            .collect::<Result<Vec<_>>>()?;
        Ok(findings)
    }

    pub fn get_package_inventory(conn: &Connection, project_id: i64) -> Result<Vec<PackageInventoryItem>> {
        let mut stmt = conn.prepare(
            "SELECT md.package_name, md.version_spec, md.dependency_type, f.relative_path
             FROM manifest_dependencies md
             JOIN files f ON f.id = md.manifest_file_id
             WHERE md.project_id = ?1
             ORDER BY md.package_name ASC, f.relative_path ASC",
        )?;

        let mut manifest_map: std::collections::HashMap<String, (Option<String>, String, String)> = std::collections::HashMap::new();
        let rows = stmt.query_map(params![project_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
            ))
        })?;

        for r in rows {
            let (name, ver, dtype, manifest_file) = r?;
            manifest_map.entry(name).or_insert((ver, dtype, manifest_file));
        }

        // Find which source files actually import each external module
        let mut import_stmt = conn.prepare(
            "SELECT ie.target_module, f.relative_path
             FROM import_edges ie
             JOIN files f ON f.id = ie.source_file_id
             WHERE ie.project_id = ?1 AND ie.resolution_status = 'external'
             ORDER BY ie.target_module, f.relative_path",
        )?;

        let mut usages_map: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
        let imp_rows = import_stmt.query_map(params![project_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;

        for r in imp_rows {
            let (target_mod, source_file) = r?;
            let is_python = source_file.ends_with(".py")
                || source_file.ends_with(".pyw")
                || source_file.ends_with(".pyi");
            let root_name = if is_python {
                let top = target_mod.split('.').next().unwrap_or(&target_mod);
                if manifest_map.contains_key(top) {
                    top.to_string()
                } else {
                    let hyphenated = top.replace('_', "-");
                    if manifest_map.contains_key(&hyphenated) {
                        hyphenated
                    } else {
                        top.to_string()
                    }
                }
            } else if target_mod.starts_with('@') {
                let parts: Vec<&str> = target_mod.split('/').collect();
                if parts.len() >= 2 {
                    format!("{}/{}", parts[0], parts[1])
                } else {
                    target_mod.clone()
                }
            } else {
                target_mod.split('/').next().unwrap_or(&target_mod).to_string()
            };

            let list = usages_map.entry(root_name).or_default();
            if !list.contains(&source_file) {
                list.push(source_file);
            }
        }

        let mut results = Vec::new();
        for (pkg_name, (version, dep_type, manifest_file)) in manifest_map {
            let category = classify_package_category(&pkg_name).to_string();
            let usage_files = usages_map.get(&pkg_name).cloned().unwrap_or_default();
            let usage_count = usage_files.len();

            results.push(PackageInventoryItem {
                name: pkg_name,
                version,
                category,
                dep_type,
                manifest_file,
                usage_count,
                usage_files,
            });
        }

        results.sort_by(|a, b| b.usage_count.cmp(&a.usage_count).then_with(|| a.name.cmp(&b.name)));
        Ok(results)
    }

    pub fn get_file_intelligence(conn: &Connection, project_id: i64, file_path: &str) -> Result<Option<FileIntelligenceDto>> {
        let norm_fwd = file_path.replace('\\', "/");
        let norm_back = file_path.replace('/', "\\");
        let trimmed_fwd = norm_fwd.trim_start_matches("./").trim_start_matches('/');
        let trimmed_back = norm_back.trim_start_matches(".\\").trim_start_matches('\\');

        let file_row: Result<(i64, String, String)> = conn.query_row(
            "SELECT id, relative_path, status FROM files WHERE project_id = ?1 AND (relative_path = ?2 OR relative_path = ?3 OR relative_path = ?4 OR relative_path = ?5 OR relative_path = ?6)",
            params![project_id, file_path, norm_fwd, norm_back, trimmed_fwd, trimmed_back],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        );
        let (file_id, stored_path, file_status) = match file_row {
            Ok(row) => row,
            Err(_) => return Ok(None),
        };

        // 1. Direct dependants (files that import this file)
        let mut dep_stmt = conn.prepare(
            "SELECT DISTINCT f.relative_path
             FROM import_edges ie
             JOIN files f ON f.id = ie.source_file_id
             WHERE ie.project_id = ?1 AND ie.target_file_id = ?2
             ORDER BY f.relative_path ASC",
        )?;
        let direct_dependants: Vec<String> = dep_stmt.query_map(params![project_id, file_id], |r| r.get(0))?
            .filter_map(|r| r.ok())
            .collect();

        // 2. Internal dependencies (files this file imports)
        let mut int_stmt = conn.prepare(
            "SELECT DISTINCT tf.relative_path
             FROM import_edges ie
             JOIN files tf ON tf.id = ie.target_file_id
             WHERE ie.project_id = ?1 AND ie.source_file_id = ?2
             ORDER BY tf.relative_path ASC",
        )?;
        let internal_dependencies: Vec<String> = int_stmt.query_map(params![project_id, file_id], |r| r.get(0))?
            .filter_map(|r| r.ok())
            .collect();

        // 3. External packages used
        let mut ext_stmt = conn.prepare(
            "SELECT DISTINCT ie.target_module
             FROM import_edges ie
             WHERE ie.project_id = ?1 AND ie.source_file_id = ?2 AND ie.resolution_status = 'external'
             ORDER BY ie.target_module ASC",
        )?;
        let external_packages_used: Vec<String> = ext_stmt.query_map(params![project_id, file_id], |r| r.get(0))?
            .filter_map(|r| r.ok())
            .collect();

        // 4. Exported symbols (join source_evidence for start_line and functions for cyclomatic_complexity)
        let mut sym_stmt = conn.prepare(
            "SELECT s.name, s.kind, COALESCE(se.start_line, 1), s.is_exported, COALESCE(f.cyclomatic_complexity, 1),
                    s.docstring, s.parent_name
             FROM symbols s
             LEFT JOIN source_evidence se ON s.source_evidence_id = se.id
             LEFT JOIN functions f ON f.symbol_id = s.id
             WHERE s.file_id = ?1
             ORDER BY se.start_line ASC, s.name ASC",
        )?;
        let exported_symbols: Vec<SymbolSummaryDto> = sym_stmt.query_map(params![file_id], |r| {
            let is_exp_int: i64 = r.get(3)?;
            Ok(SymbolSummaryDto {
                name: r.get(0)?,
                kind: r.get(1)?,
                line_number: r.get(2)?,
                is_exported: is_exp_int != 0,
                complexity: r.get(4)?,
                doc: r.get::<_, Option<String>>(5)?.map(|d| first_paragraph(&d)).filter(|d| !d.is_empty()),
                parent_name: r.get(6)?,
            })
        })?
        .filter_map(|r| r.ok())
        .collect();

        // 5. API Endpoints declared in this file
        let like_suffix = format!("%{}", trimmed_fwd);
        let mut api_stmt = conn.prepare(
            "SELECT method, route, framework
             FROM api_endpoints
             WHERE project_id = ?1 AND (file_path = ?2 OR file_path = ?3 OR file_path = ?4 OR file_path LIKE ?5)
             ORDER BY route ASC, method ASC",
        )?;
        let api_endpoints: Vec<FileApiEndpointDto> = api_stmt.query_map(
            params![project_id, file_path, norm_fwd, norm_back, like_suffix],
            |r| {
                Ok(FileApiEndpointDto {
                    method: r.get(0)?,
                    route: r.get(1)?,
                    framework: r.get(2)?,
                })
            },
        )?
        .filter_map(|r| r.ok())
        .collect();

        // 6. Blast Radius Level
        let dep_count = direct_dependants.len();
        let blast_radius_level = if dep_count >= 8 {
            "critical".to_string()
        } else if dep_count >= 3 {
            "warning".to_string()
        } else {
            "low".to_string()
        };

        // 7. Detected side effects per function -> behaviours.
        let mut fx_stmt = conn.prepare(
            "SELECT name, COALESCE(side_effects_json, '[]') FROM functions WHERE file_id = ?1 ORDER BY name ASC",
        )?;
        let mut by_category: std::collections::BTreeMap<String, Vec<String>> = std::collections::BTreeMap::new();
        for row in fx_stmt.query_map(params![file_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
            let Ok((func, json)) = row else { continue };
            let markers: Vec<serde_json::Value> = serde_json::from_str(&json).unwrap_or_default();
            for marker in markers {
                if let Some(cat) = marker.get("category").and_then(|c| c.as_str()) {
                    let list = by_category.entry(cat.to_string()).or_default();
                    if !list.contains(&func) {
                        list.push(func.clone());
                    }
                }
            }
        }
        let mut behaviours: Vec<String> = Vec::new();
        if !api_endpoints.is_empty() {
            let routes: Vec<String> = api_endpoints.iter().map(|e| format!("{} {}", e.method.to_uppercase(), e.route)).collect();
            behaviours.push(format!(
                "Handles {} HTTP route{}: {}",
                routes.len(),
                if routes.len() == 1 { "" } else { "s" },
                crate::explain::list_names(&routes, 4)
            ));
        }
        for (cat, funcs) in &by_category {
            if let Some(phrase) = crate::explain::behaviour_phrase(cat) {
                behaviours.push(format!("{} (in {})", phrase, crate::explain::list_names(funcs, 3)));
            }
        }

        // 8. Active findings in this file.
        let mut fc_stmt = conn.prepare(
            "SELECT f.category, COUNT(*) FROM active_findings f
             JOIN source_evidence se ON se.id = f.source_evidence_id
             WHERE f.project_id = ?1 AND se.file_path = ?2
             GROUP BY f.category ORDER BY COUNT(*) DESC",
        )?;
        let finding_counts: Vec<FileFindingCount> = fc_stmt
            .query_map(params![project_id, stored_path], |r| Ok(FileFindingCount { category: r.get(0)?, count: r.get(1)? }))?
            .filter_map(|r| r.ok())
            .collect();

        // 9. The author's own header comment, read from disk (read-only, first lines only).
        let root: Option<String> = conn
            .query_row("SELECT root_path FROM projects WHERE id = ?1", params![project_id], |r| r.get(0))
            .ok();
        let self_description = root.and_then(|root| {
            let path = std::path::Path::new(&root).join(&stored_path);
            let meta = std::fs::metadata(&path).ok()?;
            if meta.len() > 2 * 1024 * 1024 {
                return None;
            }
            let content = std::fs::read_to_string(&path).ok()?;
            crate::explain::leading_description(&content, &stored_path)
        });

        // 10. Kind and a plain summary assembled only from the facts above.
        let lower = stored_path.to_ascii_lowercase();
        let top_level: Vec<&SymbolSummaryDto> = exported_symbols.iter().filter(|s| s.parent_name.is_none()).collect();
        let uses_react = external_packages_used.iter().any(|p| p == "react" || p.starts_with("react/") || p == "react-dom");
        let renders_ui = (lower.ends_with(".tsx") || lower.ends_with(".jsx"))
            && uses_react
            && top_level.iter().any(|s| s.name.chars().next().is_some_and(|c| c.is_ascii_uppercase()));
        let role = crate::explain::file_kind(&stored_path, renders_ui);

        let mut sentences: Vec<String> = Vec::new();
        let mut kinds: std::collections::BTreeMap<&str, Vec<String>> = std::collections::BTreeMap::new();
        for sym in &top_level {
            let group = match sym.kind.as_str() {
                "function" | "method" => "function",
                "class" | "struct" => "class",
                "interface" | "trait" | "protocol" => "interface",
                "type" | "type_alias" | "enum" => "type",
                _ => "value",
            };
            kinds.entry(group).or_default().push(sym.name.clone());
        }
        let plural = |group: &str, n: usize| -> String {
            let word = match group {
                "function" => "function",
                "class" => "class",
                "interface" => "interface",
                "type" => "type",
                _ => "top-level value",
            };
            if n == 1 { word.to_string() } else if word == "class" { "classes".into() } else { format!("{}s", word) }
        };
        let parts: Vec<String> = ["function", "class", "interface", "type", "value"]
            .iter()
            .filter_map(|g| kinds.get(g).map(|names| format!("{} {} ({})", names.len(), plural(g, names.len()), crate::explain::list_names(names, 3))))
            .collect();
        if !parts.is_empty() {
            sentences.push(format!("Defines {}.", crate::explain::list_names(&parts, 5)));
        } else if file_status == "parsed" && crate::scanner::classifier::classify_file(std::path::Path::new(&stored_path)).is_some_and(|l| l.category == "programming") {
            sentences.push("Has no named functions, classes or types; it runs code at the top level or only re-exports.".into());
        }
        let is_code = !exported_symbols.is_empty() || !internal_dependencies.is_empty() || !external_packages_used.is_empty();
        if is_code {
            sentences.push(match dep_count {
                0 => "No other project file imports it.".to_string(),
                1 => "1 other project file imports it, so changes here can affect it.".to_string(),
                n => format!("{} other project files import it, so changes here can affect them.", n),
            });
            let mut uses = Vec::new();
            if !internal_dependencies.is_empty() {
                uses.push(format!(
                    "{} project file{}",
                    internal_dependencies.len(),
                    if internal_dependencies.len() == 1 { "" } else { "s" }
                ));
            }
            if !external_packages_used.is_empty() {
                uses.push(format!(
                    "the package{} {}",
                    if external_packages_used.len() == 1 { "" } else { "s" },
                    crate::explain::list_names(&external_packages_used, 3)
                ));
            }
            if !uses.is_empty() {
                sentences.push(format!("It uses {}.", uses.join(" and ")));
            }
        }
        let explanation = sentences.join(" ");
        let role = role.as_str();

        Ok(Some(FileIntelligenceDto {
            file_path: file_path.to_string(),
            role: role.to_string(),
            explanation,
            self_description,
            behaviours,
            finding_counts,
            blast_radius_level,
            direct_dependants_count: dep_count,
            direct_dependants,
            external_packages_used,
            internal_dependencies,
            exported_symbols,
            api_endpoints,
        }))
    }
}

fn classify_package_category(name: &str) -> &'static str {
    let lower = name.to_ascii_lowercase();
    if lower.contains("prisma") || lower.contains("drizzle") || lower == "pg" || lower.contains("mysql") || lower.contains("sqlite") || lower.contains("mongo") || lower.contains("redis") || lower.contains("typeorm") || lower.contains("sequelize") {
        "Database & Persistence"
    } else if lower == "react" || lower == "react-dom" || lower.contains("vue") || lower.contains("svelte") || lower.contains("tailwind") || lower.contains("lucide") || lower.contains("radix") || lower.contains("shadcn") || lower.contains("framer") || lower.contains("icon") || lower.contains("ui") {
        "UI & Components"
    } else if lower == "next" || lower == "express" || lower == "fastapi" || lower == "flask" || lower == "remix" || lower == "astro" || lower == "nuxt" || lower == "hono" || lower == "koa" || lower == "nest" || lower == "@nestjs/core" {
        "Web Framework & Routing"
    } else if lower.contains("zod") || lower.contains("yup") || lower.contains("joi") || lower.contains("valibot") || lower == "typescript" {
        "Validation & Type Safety"
    } else if lower.contains("zustand") || lower.contains("redux") || lower.contains("query") || lower.contains("axios") || lower.contains("swr") || lower.contains("trpc") {
        "State & Network"
    } else if lower.contains("auth") || lower.contains("jwt") || lower.contains("jose") || lower.contains("bcrypt") || lower.contains("clerk") || lower.contains("lucia") {
        "Auth & Security"
    } else if lower.contains("vite") || lower.contains("turbo") || lower.contains("vitest") || lower.contains("jest") || lower.contains("eslint") || lower.contains("prettier") || lower.contains("postcss") || lower.contains("babel") || lower.contains("tsup") {
        "Build & Tooling"
    } else {
        "Utility & Domain Logic"
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SymbolSummaryDto {
    pub name: String,
    pub kind: String,
    pub line_number: i64,
    pub is_exported: bool,
    pub complexity: Option<i64>,
    /// First paragraph of the symbol's doc comment, when it has one.
    #[serde(default)]
    pub doc: Option<String>,
    /// Enclosing class or type for methods; `None` for top-level definitions.
    #[serde(default)]
    pub parent_name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileApiEndpointDto {
    pub method: String,
    pub route: String,
    pub framework: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileIntelligenceDto {
    pub file_path: String,
    /// What kind of file this is, from its name and language (e.g. "React component (TypeScript)").
    pub role: String,
    /// Plain-language summary built from the index: definitions, routes, who imports it, what it uses.
    pub explanation: String,
    /// The author's own description from the top of the file, quoted as written.
    #[serde(default)]
    pub self_description: Option<String>,
    /// Detected behaviours such as "Makes network requests (in fetchUser)".
    #[serde(default)]
    pub behaviours: Vec<String>,
    /// Active findings located in this file, per category.
    #[serde(default)]
    pub finding_counts: Vec<FileFindingCount>,
    pub blast_radius_level: String,
    pub direct_dependants_count: usize,
    pub direct_dependants: Vec<String>,
    pub external_packages_used: Vec<String>,
    pub internal_dependencies: Vec<String>,
    pub exported_symbols: Vec<SymbolSummaryDto>,
    #[serde(default)]
    pub api_endpoints: Vec<FileApiEndpointDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileFindingCount {
    pub category: String,
    pub count: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PackageInventoryItem {
    pub name: String,
    pub version: Option<String>,
    pub category: String,
    pub dep_type: String,
    pub manifest_file: String,
    pub usage_count: usize,
    pub usage_files: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::connection::open_in_memory;
    use crate::store::migrations::run_migrations;
    use crate::store::projects::create_or_get_project;

    #[test]
    fn test_graph_store_edges_and_findings() {
        let mut conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let project_id = create_or_get_project(&conn, "Test Project", "/tmp/test").unwrap().id;

        // Insert two test files
        conn.execute(
            "INSERT INTO files (project_id, relative_path, file_name, size_bytes, content_hash, status)
             VALUES (?1, 'src/a.ts', 'a.ts', 100, 'hash1', 'parsed')",
            params![project_id],
        ).unwrap();
        let file_a_id = conn.last_insert_rowid();

        conn.execute(
            "INSERT INTO files (project_id, relative_path, file_name, size_bytes, content_hash, status)
             VALUES (?1, 'src/b.ts', 'b.ts', 120, 'hash2', 'parsed')",
            params![project_id],
        ).unwrap();
        let file_b_id = conn.last_insert_rowid();

        let edge = ImportEdge {
            source_file_id: file_a_id,
            source_file_path: "src/a.ts".to_string(),
            target_file_id: Some(file_b_id),
            target_file_path: Some("src/b.ts".to_string()),
            target_module: "./b".to_string(),
            imported_name: "helper".to_string(),
            is_type_only: false,
            line_number: 1,
            resolution_status: ResolutionStatus::Internal,
            source_evidence_id: None,
        };

        GraphStore::insert_import_edges(&mut conn, project_id, &[edge]).unwrap();

        let edges = GraphStore::get_import_edges(&conn, project_id).unwrap();
        assert_eq!(edges.len(), 1);
        assert_eq!(edges[0].source_file_path, "src/a.ts");
        assert_eq!(edges[0].target_file_path.as_deref(), Some("src/b.ts"));

        // Insert finding
        GraphStore::insert_finding(
            &conn,
            project_id,
            "circular_dependency",
            "Circular cycle detected",
            "src/a.ts <-> src/b.ts",
            "medium",
            "confirmed",
            None,
            r#"{"cycle": ["src/a.ts", "src/b.ts"]}"#,
        ).unwrap();

        let overview = GraphStore::get_dependency_overview(&conn, project_id).unwrap();
        assert_eq!(overview.internal_edges_count, 1);
        assert_eq!(overview.circular_cycles_count, 1);
    }

    #[test]
    fn test_no_import_edge_without_provenance_evidence() {
        let mut conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let project_id = create_or_get_project(&conn, "Test Evidence", "/tmp/evidence").unwrap().id;

        conn.execute(
            "INSERT INTO files (project_id, relative_path, file_name, size_bytes, content_hash, status)
             VALUES (?1, 'src/main.ts', 'main.ts', 100, 'hash1', 'parsed')",
            params![project_id],
        ).unwrap();
        let file_id = conn.last_insert_rowid();

        let edge = ImportEdge {
            source_file_id: file_id,
            source_file_path: "src/main.ts".to_string(),
            target_file_id: None,
            target_file_path: None,
            target_module: "react".to_string(),
            imported_name: "useState".to_string(),
            is_type_only: false,
            line_number: 1,
            resolution_status: ResolutionStatus::External,
            source_evidence_id: None,
        };

        GraphStore::insert_import_edges(&mut conn, project_id, &[edge]).unwrap();

        // Check that source_evidence_id was automatically populated
        let count_null: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM import_edges WHERE source_evidence_id IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count_null, 0, "No import_edges row should ever have NULL source_evidence_id");

        let edges = GraphStore::get_import_edges(&conn, project_id).unwrap();
        assert!(edges[0].source_evidence_id.is_some());
    }

    #[test]
    fn test_get_file_intelligence_with_symbols_and_endpoints() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let project_id = create_or_get_project(&conn, "Test Intel", "/tmp/intel").unwrap().id;

        // 1. Insert file
        conn.execute(
            "INSERT INTO files (project_id, relative_path, file_name, size_bytes, content_hash, status)
             VALUES (?1, 'apps/api/src/app/api/academies/[id]/route.ts', 'route.ts', 448, 'hash_abc', 'parsed')",
            params![project_id],
        ).unwrap();
        let file_id = conn.last_insert_rowid();

        // 2. Insert source evidence and symbol
        conn.execute(
            "INSERT INTO source_evidence (project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type)
             VALUES (?1, 'apps/api/src/app/api/academies/[id]/route.ts', 15, 30, 1, 10, 'export async function GET()', 'confirmed', 'ast_node')",
            params![project_id],
        ).unwrap();
        let evidence_id = conn.last_insert_rowid();

        conn.execute(
            "INSERT INTO symbols (project_id, file_id, stable_id, name, qualified_name, kind, is_exported, source_evidence_id)
             VALUES (?1, ?2, 'sym_get_1', 'GET', 'api.academies.GET', 'function', 1, ?3)",
            params![project_id, file_id, evidence_id],
        ).unwrap();
        let sym_id = conn.last_insert_rowid();

        conn.execute(
            "INSERT INTO functions (project_id, file_id, symbol_id, name, cyclomatic_complexity)
             VALUES (?1, ?2, ?3, 'GET', 4)",
            params![project_id, file_id, sym_id],
        ).unwrap();

        // 3. Insert API endpoint
        conn.execute(
            "INSERT INTO api_endpoints (project_id, framework, method, route, file_path, start_line, end_line, confidence, source_evidence_id)
             VALUES (?1, 'Next.js App Router', 'GET', '/api/academies/[id]', 'apps/api/src/app/api/academies/[id]/route.ts', 15, 30, 'confirmed', ?2)",
            params![project_id, evidence_id],
        ).unwrap();

        // 4. Test get_file_intelligence
        let intel_opt = GraphStore::get_file_intelligence(&conn, project_id, "apps/api/src/app/api/academies/[id]/route.ts").unwrap();
        assert!(intel_opt.is_some());
        let intel = intel_opt.unwrap();

        assert_eq!(intel.role, "TypeScript source file");
        assert_eq!(intel.behaviours, vec!["Handles 1 HTTP route: GET /api/academies/[id]".to_string()]);
        assert!(intel.explanation.starts_with("Defines 1 function (GET)."), "{}", intel.explanation);
        assert_eq!(intel.exported_symbols.len(), 1);
        assert_eq!(intel.exported_symbols[0].name, "GET");
        assert_eq!(intel.exported_symbols[0].line_number, 15);
        assert_eq!(intel.exported_symbols[0].complexity, Some(4));
        assert!(intel.exported_symbols[0].is_exported);

        assert_eq!(intel.api_endpoints.len(), 1);
        assert_eq!(intel.api_endpoints[0].method, "GET");
        assert_eq!(intel.api_endpoints[0].route, "/api/academies/[id]");

        // Also test Windows backslash matching
        let intel_win = GraphStore::get_file_intelligence(&conn, project_id, "apps\\api\\src\\app\\api\\academies\\[id]\\route.ts").unwrap();
        assert!(intel_win.is_some());
    }

    #[test]
    fn test_get_package_inventory_schema_and_python_dotted() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let project_id = create_or_get_project(&conn, "/tmp/py-inv", "py-inv").unwrap().id;

        conn.execute(
            "INSERT INTO files (id, project_id, relative_path, file_name, extension, size_bytes, content_hash, status)
             VALUES (10, ?1, 'requirements.txt', 'requirements.txt', 'txt', 32, 'h1', 'parsed'),
                    (11, ?1, 'app/main.py', 'main.py', 'py', 64, 'h2', 'parsed')",
            params![project_id],
        ).unwrap();

        conn.execute(
            "INSERT INTO manifest_dependencies (project_id, manifest_file_id, package_name, version_spec, dependency_type)
             VALUES (?1, 10, 'fastapi', '>=0.110.0', 'direct'),
                    (?1, 10, 'uvicorn', '>=0.29.0', 'direct')",
            params![project_id],
        ).unwrap();

        conn.execute(
            "INSERT INTO source_evidence (id, project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type)
             VALUES (99, ?1, 'app/main.py', 1, 1, 0, 0, 'from fastapi.responses import JSONResponse', 'static', 'import_stmt')",
            params![project_id],
        ).unwrap();

        conn.execute(
            "INSERT INTO import_edges (project_id, source_file_id, target_file_id, target_module, imported_name, is_type_only, line_number, resolution_status, source_evidence_id)
             VALUES (?1, 11, NULL, 'fastapi.responses', 'JSONResponse', 0, 1, 'external', 99)",
            params![project_id],
        ).unwrap();

        let inv = GraphStore::get_package_inventory(&conn, project_id).unwrap();
        assert_eq!(inv.len(), 2);
        let fastapi = inv.iter().find(|p| p.name == "fastapi").unwrap();
        assert_eq!(fastapi.dep_type, "direct");
        assert_eq!(fastapi.manifest_file, "requirements.txt");
        assert_eq!(fastapi.usage_count, 1);
        assert_eq!(fastapi.usage_files, vec!["app/main.py"]);
    }

    #[test]
    fn test_complexity_threshold_override_and_unused_export_findings() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let project_id = create_or_get_project(&conn, "/tmp/settings-test", "settings-test").unwrap().id;

        conn.execute(
            "INSERT INTO files (id, project_id, relative_path, file_name, extension, size_bytes, content_hash, status)
             VALUES (1, ?1, 'src/worker.ts', 'worker.ts', 'ts', 120, 'h1', 'parsed')",
            params![project_id],
        ).unwrap();

        conn.execute(
            "INSERT INTO source_evidence (id, project_id, file_path, start_line, end_line, start_column, end_column, snippet, confidence, evidence_type)
             VALUES (101, ?1, 'src/worker.ts', 5, 25, 0, 0, 'export function runJob() {}', 'static', 'symbol_decl')",
            params![project_id],
        ).unwrap();

        conn.execute(
            "INSERT INTO symbols (id, project_id, file_id, stable_id, name, qualified_name, kind, is_exported, source_evidence_id)
             VALUES (50, ?1, 1, 'sym_runJob', 'runJob', 'worker.runJob', 'function', 1, 101)",
            params![project_id],
        ).unwrap();

        conn.execute(
            "INSERT INTO functions (project_id, file_id, symbol_id, name, cyclomatic_complexity, source_evidence_id)
             VALUES (?1, 1, 50, 'runJob', 7, 101)",
            params![project_id],
        ).unwrap();

        // Default threshold (10) ignores CC = 7
        GraphStore::refresh_complexity_findings(&conn, project_id).unwrap();
        assert!(GraphStore::get_findings(&conn, project_id).unwrap().is_empty());

        // Custom threshold (6) catches CC = 7 with medium severity (since 7 < 6 + 5)
        GraphStore::refresh_complexity_findings_with_threshold(&conn, project_id, 6).unwrap();
        let findings = GraphStore::get_findings(&conn, project_id).unwrap();
        assert_eq!(findings.len(), 1);
        assert_eq!(findings[0].category, "complexity");
        assert_eq!(findings[0].severity, "medium");

        // Append AST unused export finding
        GraphStore::append_unused_export_findings(
            &conn,
            project_id,
            &[crate::graph::UnusedExportCandidate {
                file_id: 1,
                file_path: "src/worker.ts".to_string(),
                exported_name: "runJob".to_string(),
                local_name: "runJob".to_string(),
                line_number: 5,
                source_evidence_id: Some(101),
            }],
        ).unwrap();

        let after = GraphStore::get_findings(&conn, project_id).unwrap();
        assert_eq!(after.len(), 2);
        assert!(after.iter().any(|f| f.category == "dead_code" && f.title == "Unused export: runJob"));
    }
}

/// First paragraph of a doc comment, on one line.
fn first_paragraph(doc: &str) -> String {
    doc.split("\n\n").next().unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ")
}
