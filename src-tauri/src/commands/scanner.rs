use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::{AppHandle, Emitter, State};
use serde::{Deserialize, Serialize};

use crate::core::pipeline::PipelineRunner;
use crate::core::store::projects::get_project_by_id;
use crate::{ActiveScanEntry, AppState};

struct ActiveScanGuard<'a> {
    map: &'a Mutex<HashMap<i64, ActiveScanEntry>>,
    project_id: i64,
    run_id: i64,
}

impl<'a> Drop for ActiveScanGuard<'a> {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.map.lock() {
            if let Some(entry) = guard.get(&self.project_id) {
                if entry.run_id == self.run_id {
                    guard.remove(&self.project_id);
                }
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanProgressPayload {
    pub project_id: i64,
    pub files_scanned: usize,
    pub current_file: String,
    pub stage: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanCompletePayload {
    pub project_id: i64,
    pub analysis_run_id: i64,
    pub total_files: usize,
    pub duration_ms: u64,
    pub status: String,
}

#[tauri::command]
pub async fn start_scan(
    project_id: i64,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    // Guard against duplicate concurrent scans for the same project
    {
        let guard = state
            .active_scans
            .lock()
            .map_err(|_| "Internal lock error".to_string())?;
        if let Some(existing) = guard.get(&project_id) {
            return Ok(existing.run_id);
        }
    }

    let conn = state.conn().map_err(|e| e.to_string())?;
    let project = get_project_by_id(&conn, project_id).map_err(|e| e.to_string())?;

    // Create an analysis_runs record
    conn.execute(
        "INSERT INTO analysis_runs (project_id, status) VALUES (?1, 'in_progress')",
        rusqlite::params![project_id],
    ).map_err(|e| e.to_string())?;
    let run_id = conn.last_insert_rowid();

    let cancel_flag = Arc::new(AtomicBool::new(false));
    state.scan_cancel_flag.store(false, Ordering::Relaxed);
    {
        let mut guard = state
            .active_scans
            .lock()
            .map_err(|_| "Internal lock error".to_string())?;
        guard.insert(
            project_id,
            ActiveScanEntry {
                run_id,
                cancel_flag: cancel_flag.clone(),
            },
        );
    }

    let db_path = state.db_path.clone();
    let root_path = PathBuf::from(&project.root_path);
    let app_clone = app.clone();

    tokio::task::spawn_blocking(move || {
        use tauri::Manager;
        let app_handle = app_clone;
        let managed_state = app_handle.state::<AppState>();
        let _active_guard = ActiveScanGuard {
            map: &managed_state.active_scans,
            project_id,
            run_id,
        };
        let start_time = Instant::now();

        let mut db_conn = match crate::core::store::connection::open_database(&db_path) {
            Ok(c) => c,
            Err(e) => {
                eprintln!("Failed to open DB for pipeline: {}", e);
                app_handle.emit("scan:complete", ScanCompletePayload {
                    project_id,
                    analysis_run_id: run_id,
                    total_files: 0,
                    duration_ms: start_time.elapsed().as_millis() as u64,
                    status: "failed".to_string(),
                }).ok();
                return;
            }
        };

        let app_progress = app_handle.clone();
        let res = PipelineRunner::run(
            &mut db_conn,
            project_id,
            run_id,
            &root_path,
            cancel_flag.clone(),
            move |prog| {
                app_progress.emit("scan:progress", ScanProgressPayload {
                    project_id,
                    files_scanned: prog.count,
                    current_file: prog.message,
                    stage: Some(prog.stage.as_str().to_string()),
                }).ok();
            },
        );

        let duration_ms = start_time.elapsed().as_millis() as u64;

        let (final_status, total_files) = match res {
            Ok(_report) => {
                let count: i64 = db_conn.query_row(
                    "SELECT count(*) FROM files WHERE project_id = ?1",
                    rusqlite::params![project_id],
                    |r| r.get(0),
                ).unwrap_or(0);
                ("completed".to_string(), count as usize)
            }
            Err(e) => {
                let is_cancelled = cancel_flag.load(Ordering::Relaxed);
                let st = if is_cancelled { "cancelled" } else { "failed" };
                db_conn.execute(
                    "UPDATE analysis_runs SET status = ?1, error_summary = ?2 WHERE id = ?3",
                    rusqlite::params![st, e, run_id],
                ).ok();
                (st.to_string(), 0)
            }
        };

        app_handle.emit("scan:complete", ScanCompletePayload {
            project_id,
            analysis_run_id: run_id,
            total_files,
            duration_ms,
            status: final_status,
        }).ok();
    });

    Ok(run_id)
}

#[tauri::command]
pub async fn cancel_scan(
    project_id: Option<i64>,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    if let Some(pid) = project_id {
        if let Ok(guard) = state.active_scans.lock() {
            if let Some(entry) = guard.get(&pid) {
                entry.cancel_flag.store(true, Ordering::Relaxed);
            }
        }
    } else {
        state.scan_cancel_flag.store(true, Ordering::Relaxed);
        if let Ok(guard) = state.active_scans.lock() {
            for entry in guard.values() {
                entry.cancel_flag.store(true, Ordering::Relaxed);
            }
        }
    }
    Ok(true)
}

