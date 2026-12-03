//! Commands for the Overview screen.

use tauri::State;

use crate::core::arch::model::OverviewDataDto;
use crate::core::store::arch::ArchStore;
use crate::AppState;

#[tauri::command]
pub async fn get_overview_data(
    state: State<'_, AppState>,
    project_id: i64,
) -> Result<OverviewDataDto, String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    ArchStore::get_overview_data(&conn, project_id).map_err(|e| e.to_string())
}
