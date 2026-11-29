//! "What changed since the last analysis": each completed run stores a small snapshot of its
//! file changes, findings and packages; comparing the latest two snapshots gives the diff.

use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// Changed-file lists are capped so a first scan of a huge repo does not bloat the database.
const MAX_LISTED_FILES: usize = 200;

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct FindingRef {
    pub category: String,
    pub title: String,
    pub severity: String,
    pub file_path: Option<String>,
    pub start_line: Option<i64>,
}

impl FindingRef {
    /// Identity across runs. Line numbers are left out so an edit above a finding does not
    /// make it look resolved and new again.
    fn identity(&self) -> (String, String, String) {
        (
            self.category.clone(),
            self.file_path.clone().unwrap_or_default(),
            self.title.clone(),
        )
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FileChangeList {
    pub count: usize,
    /// Up to MAX_LISTED_FILES paths, sorted.
    pub paths: Vec<String>,
}

impl FileChangeList {
    pub fn from_paths(mut paths: Vec<String>) -> Self {
        paths.sort();
        let count = paths.len();
        paths.truncate(MAX_LISTED_FILES);
        Self { count, paths }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RunSnapshot {
    pub files_added: FileChangeList,
    pub files_modified: FileChangeList,
    pub files_deleted: FileChangeList,
    pub findings: Vec<FindingRef>,
    /// package name -> version spec ("" when unspecified)
    pub packages: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PackageChange {
    pub name: String,
    pub from: Option<String>,
    pub to: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanChanges {
    pub previous_completed_at: Option<String>,
    pub current_completed_at: Option<String>,
    pub files_added: FileChangeList,
    pub files_modified: FileChangeList,
    pub files_deleted: FileChangeList,
    pub new_findings: Vec<FindingRef>,
    pub resolved_findings: Vec<FindingRef>,
    pub added_packages: Vec<PackageChange>,
    pub removed_packages: Vec<PackageChange>,
    pub changed_packages: Vec<PackageChange>,
}

impl ScanChanges {
    pub fn is_empty(&self) -> bool {
        self.files_added.count == 0
            && self.files_modified.count == 0
            && self.files_deleted.count == 0
            && self.new_findings.is_empty()
            && self.resolved_findings.is_empty()
            && self.added_packages.is_empty()
            && self.removed_packages.is_empty()
            && self.changed_packages.is_empty()
    }
}

/// Reads the project's current findings and packages and combines them with the run's file changes.
pub fn capture_snapshot(
    conn: &Connection,
    project_id: i64,
    files_added: Vec<String>,
    files_modified: Vec<String>,
    files_deleted: Vec<String>,
) -> Result<RunSnapshot> {
    let mut stmt = conn.prepare(
        "SELECT f.category, f.title, f.severity, e.file_path, e.start_line
         FROM findings f
         LEFT JOIN source_evidence e ON e.id = f.source_evidence_id
         WHERE f.project_id = ?1",
    )?;
    let mut findings = stmt
        .query_map(params![project_id], |r| {
            Ok(FindingRef {
                category: r.get(0)?,
                title: r.get(1)?,
                severity: r.get(2)?,
                file_path: r.get(3)?,
                start_line: r.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>>>()?;
    findings.sort();

    let mut stmt = conn.prepare(
        "SELECT package_name, COALESCE(version_spec, '') FROM manifest_dependencies WHERE project_id = ?1",
    )?;
    let packages = stmt
        .query_map(params![project_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
        .collect::<Result<BTreeMap<_, _>>>()?;

    Ok(RunSnapshot {
        files_added: FileChangeList::from_paths(files_added),
        files_modified: FileChangeList::from_paths(files_modified),
        files_deleted: FileChangeList::from_paths(files_deleted),
        findings,
        packages,
    })
}

pub fn save_snapshot(conn: &Connection, run_id: i64, snapshot: &RunSnapshot) -> Result<()> {
    let json = serde_json::to_string(snapshot).unwrap_or_else(|_| "{}".to_string());
    conn.execute(
        "UPDATE analysis_runs SET snapshot_json = ?1 WHERE id = ?2",
        params![json, run_id],
    )?;
    Ok(())
}

/// Compares the two most recent completed runs. None until there are two runs to compare.
pub fn latest_changes(conn: &Connection, project_id: i64) -> Result<Option<ScanChanges>> {
    let mut stmt = conn.prepare(
        "SELECT completed_at, snapshot_json FROM analysis_runs
         WHERE project_id = ?1 AND status = 'completed' AND snapshot_json IS NOT NULL
         ORDER BY id DESC LIMIT 2",
    )?;
    let runs: Vec<(Option<String>, RunSnapshot)> = stmt
        .query_map(params![project_id], |r| {
            Ok((r.get::<_, Option<String>>(0)?, r.get::<_, String>(1)?))
        })?
        .collect::<Result<Vec<_>>>()?
        .into_iter()
        .filter_map(|(at, json)| serde_json::from_str(&json).ok().map(|s| (at, s)))
        .collect();

    let [(current_at, current), (previous_at, previous)] = match <[_; 2]>::try_from(runs) {
        Ok(pair) => pair,
        Err(_) => return Ok(None),
    };
    Ok(Some(diff(previous_at, &previous, current_at, current)))
}

fn diff(
    previous_at: Option<String>,
    previous: &RunSnapshot,
    current_at: Option<String>,
    current: RunSnapshot,
) -> ScanChanges {
    let before: BTreeSet<_> = previous.findings.iter().map(FindingRef::identity).collect();
    let after: BTreeSet<_> = current.findings.iter().map(FindingRef::identity).collect();
    let new_findings = current
        .findings
        .iter()
        .filter(|f| !before.contains(&f.identity()))
        .cloned()
        .collect();
    let resolved_findings = previous
        .findings
        .iter()
        .filter(|f| !after.contains(&f.identity()))
        .cloned()
        .collect();

    let mut added_packages = Vec::new();
    let mut changed_packages = Vec::new();
    for (name, version) in &current.packages {
        match previous.packages.get(name) {
            None => added_packages.push(PackageChange { name: name.clone(), from: None, to: Some(version.clone()) }),
            Some(old) if old != version => changed_packages.push(PackageChange {
                name: name.clone(),
                from: Some(old.clone()),
                to: Some(version.clone()),
            }),
            Some(_) => {}
        }
    }
    let removed_packages = previous
        .packages
        .iter()
        .filter(|(name, _)| !current.packages.contains_key(*name))
        .map(|(name, v)| PackageChange { name: name.clone(), from: Some(v.clone()), to: None })
        .collect();

    ScanChanges {
        previous_completed_at: previous_at,
        current_completed_at: current_at,
        files_added: current.files_added,
        files_modified: current.files_modified,
        files_deleted: current.files_deleted,
        new_findings,
        resolved_findings,
        added_packages,
        removed_packages,
        changed_packages,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::connection::open_in_memory;
    use crate::store::migrations::run_migrations;

    fn finding(category: &str, title: &str, file: &str, line: i64) -> FindingRef {
        FindingRef {
            category: category.into(),
            title: title.into(),
            severity: "high".into(),
            file_path: Some(file.into()),
            start_line: Some(line),
        }
    }

    fn completed_run(conn: &Connection, snapshot: &RunSnapshot) {
        conn.execute(
            "INSERT INTO analysis_runs (project_id, status, completed_at) VALUES (1, 'completed', CURRENT_TIMESTAMP)",
            [],
        )
        .unwrap();
        save_snapshot(conn, conn.last_insert_rowid(), snapshot).unwrap();
    }

    #[test]
    fn diffs_findings_packages_and_files_between_last_two_runs() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute("INSERT INTO projects (id, name, root_path) VALUES (1, 'p', '/p')", []).unwrap();

        let first = RunSnapshot {
            findings: vec![
                finding("security", "Hardcoded key", "src/a.ts", 10),
                finding("circular_dependency", "Cycle a-b", "src/a.ts", 1),
            ],
            packages: BTreeMap::from([
                ("react".to_string(), "^18.0.0".to_string()),
                ("lodash".to_string(), "^4".to_string()),
            ]),
            ..Default::default()
        };
        completed_run(&conn, &first);
        assert!(latest_changes(&conn, 1).unwrap().is_none(), "one run has nothing to compare");

        let second = RunSnapshot {
            files_modified: FileChangeList::from_paths(vec!["src/a.ts".into()]),
            findings: vec![
                // same finding, moved down 5 lines: not new
                finding("security", "Hardcoded key", "src/a.ts", 15),
                finding("complexity", "High complexity: run", "src/b.ts", 3),
            ],
            packages: BTreeMap::from([
                ("react".to_string(), "^18.3.0".to_string()),
                ("zod".to_string(), "^3".to_string()),
            ]),
            ..Default::default()
        };
        completed_run(&conn, &second);

        let changes = latest_changes(&conn, 1).unwrap().unwrap();
        assert_eq!(changes.files_modified.paths, vec!["src/a.ts"]);
        assert_eq!(changes.new_findings.len(), 1);
        assert_eq!(changes.new_findings[0].title, "High complexity: run");
        assert_eq!(changes.resolved_findings.len(), 1);
        assert_eq!(changes.resolved_findings[0].title, "Cycle a-b");
        assert_eq!(changes.added_packages[0].name, "zod");
        assert_eq!(changes.removed_packages[0].name, "lodash");
        assert_eq!(
            changes.changed_packages,
            vec![PackageChange { name: "react".into(), from: Some("^18.0.0".into()), to: Some("^18.3.0".into()) }]
        );
        assert!(!changes.is_empty());
    }

    #[test]
    fn caps_listed_files_but_keeps_true_count() {
        let list = FileChangeList::from_paths((0..250).map(|i| format!("f{:03}.ts", i)).collect());
        assert_eq!(list.count, 250);
        assert_eq!(list.paths.len(), MAX_LISTED_FILES);
        assert_eq!(list.paths[0], "f000.ts");
    }
}
