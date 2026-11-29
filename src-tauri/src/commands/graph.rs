use tauri::State;

use crate::core::store::graph::GraphStore;
use crate::AppState;

#[tauri::command]
pub async fn get_findings(
    state: State<'_, AppState>,
    project_id: i64,
) -> Result<Vec<crate::core::store::graph::StoredFinding>, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    GraphStore::get_findings(&conn, project_id).map_err(|e| e.to_string())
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
