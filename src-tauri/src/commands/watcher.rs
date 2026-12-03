//! Watches the open project and tells the UI when files change, so it can re-analyze.

use std::path::PathBuf;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::Duration;

use notify::{EventKind, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::core::pipeline::ignore_patterns_from_settings;
use crate::core::scanner::ignore::IgnoreFilter;
use crate::core::store::projects::get_project_by_id;
use crate::AppState;

/// Quiet period after the last change before telling the UI, so a burst of saves causes one re-scan.
const DEBOUNCE: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, Serialize)]
pub struct ProjectChangedPayload {
    pub project_id: i64,
}

/// Keeps the OS watcher alive. Dropping it stops watching and ends the debounce thread.
pub struct ProjectWatcher {
    pub project_id: i64,
    _watcher: notify::RecommendedWatcher,
}

/// Watches the project folder (read-only) and emits `project:changed` after relevant edits.
/// Replaces any previous watcher: only the open project is watched.
#[tauri::command]
pub async fn watch_project(
    project_id: i64,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let conn = state.conn().map_err(|e| e.to_string())?;
    let project = get_project_by_id(&conn, project_id).map_err(|e| e.to_string())?;
    let root = PathBuf::from(&project.root_path);
    let settings: serde_json::Value =
        serde_json::from_str(&project.settings_json).unwrap_or(serde_json::Value::Null);
    let filter = IgnoreFilter::new(&root, &ignore_patterns_from_settings(&settings));

    let (tx, rx) = mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(event) = res else { return };
        if matches!(event.kind, EventKind::Access(_)) {
            return;
        }
        if event.paths.iter().any(|p| filter.is_change_relevant(p)) {
            let _ = tx.send(());
        }
    })
    .map_err(|e| format!("Could not start file watcher: {}", e))?;
    watcher
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|e| format!("Could not watch {}: {}", root.display(), e))?;

    std::thread::spawn(move || {
        // Wait for a first change, then until changes stop for DEBOUNCE, then notify once.
        while rx.recv().is_ok() {
            loop {
                match rx.recv_timeout(DEBOUNCE) {
                    Ok(()) => continue,
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            let _ = app.emit("project:changed", ProjectChangedPayload { project_id });
        }
    });

    *state
        .watcher
        .lock()
        .map_err(|_| "Internal lock error".to_string())? = Some(ProjectWatcher {
        project_id,
        _watcher: watcher,
    });
    Ok(())
}

/// Stops watching the open project, if any.
#[tauri::command]
pub fn unwatch_project(state: State<'_, AppState>) -> Result<(), String> {
    *state
        .watcher
        .lock()
        .map_err(|_| "Internal lock error".to_string())? = None;
    Ok(())
}
