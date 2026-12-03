//! Commands for findings, imports, packages, file details, changes, git status and the vulnerability check.

use std::path::Path;
use tauri::State;

use crate::core::graph::{CircularDependencyCycle, CycleDetector, DependencyOverview, ImportEdge};
use crate::core::store::graph::GraphStore;
use crate::core::store::projects::get_project_by_id;
use crate::core::vcs::{detect_git_status, GitRepoStatus};
use crate::AppState;

#[tauri::command]
pub async fn get_dependencies_overview(
    state: State<'_, AppState>,
    project_id: i64,
) -> Result<DependencyOverview, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    GraphStore::get_dependency_overview(&conn, project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_import_edges(
    state: State<'_, AppState>,
    project_id: i64,
) -> Result<Vec<ImportEdge>, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    GraphStore::get_import_edges(&conn, project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_circular_dependencies(
    state: State<'_, AppState>,
    project_id: i64,
) -> Result<Vec<CircularDependencyCycle>, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    let edges = GraphStore::get_import_edges(&conn, project_id).map_err(|e| e.to_string())?;
    Ok(CycleDetector::find_circular_dependencies(&edges))
}

/// Read-only git status of the project's stored root (never a path supplied by the UI).
#[tauri::command]
pub async fn get_git_status(state: State<'_, AppState>, project_id: i64) -> Result<GitRepoStatus, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    let project = get_project_by_id(&conn, project_id).map_err(|e| e.to_string())?;
    Ok(detect_git_status(Path::new(&project.root_path)))
}

#[tauri::command]
pub async fn get_findings(
    state: State<'_, AppState>,
    project_id: i64,
) -> Result<Vec<crate::core::store::graph::StoredFinding>, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    GraphStore::get_findings(&conn, project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_vulnerability_scan_status(
    state: State<'_, AppState>,
    project_id: i64,
) -> Result<Option<crate::core::vuln::VulnScanStatus>, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    GraphStore::get_latest_vuln_scan(&conn, project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_package_inventory(
    state: State<'_, AppState>,
    project_id: i64,
) -> Result<Vec<crate::core::store::graph::PackageInventoryItem>, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    GraphStore::get_package_inventory(&conn, project_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_file_intelligence(
    state: State<'_, AppState>,
    project_id: i64,
    file_path: String,
) -> Result<Option<crate::core::store::graph::FileIntelligenceDto>, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    GraphStore::get_file_intelligence(&conn, project_id, &file_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_scan_changes(
    state: State<'_, AppState>,
    project_id: i64,
) -> Result<Option<crate::core::store::changes::ScanChanges>, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    crate::core::store::changes::latest_changes(&conn, project_id).map_err(|e| e.to_string())
}
