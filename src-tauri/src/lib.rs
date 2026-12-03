//! The desktop shell: opens the database, registers the commands and plugins, and starts the app.

pub mod commands;
pub mod core;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use rusqlite::Connection;

pub struct ActiveScanEntry {
    pub run_id: i64,
    pub cancel_flag: Arc<AtomicBool>,
}

pub struct AppState {
    pub db_path: PathBuf,
    pub active_scans: Mutex<HashMap<i64, ActiveScanEntry>>,
    pub watcher: Mutex<Option<commands::watcher::ProjectWatcher>>,
}

impl AppState {
    pub fn new(db_path: PathBuf) -> Self {
        Self {
            db_path,
            active_scans: Mutex::new(HashMap::new()),
            watcher: Mutex::new(None),
        }
    }

    pub fn conn(&self) -> rusqlite::Result<Connection> {
        core::store::connection::open_database(&self.db_path)
    }
}

pub fn run() {
    let db_path = core::store::connection::get_default_db_path();

    // Ensure database directory exists and run migrations
    if let Ok(conn) = core::store::connection::open_database(&db_path) {
        if let Err(e) = core::store::migrations::run_migrations(&conn) {
            eprintln!("Failed to run database migrations: {}", e);
        } else if let Err(e) = core::pipeline::PipelineRunner::fail_interrupted_runs(&conn) {
            eprintln!("Failed to mark interrupted analysis runs: {}", e);
        }
    } else {
        eprintln!("Warning: Failed to initialize SQLite database at {:?}", db_path);
    }

    let state = AppState::new(db_path);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            commands::project::select_and_open_project,
            commands::project::open_project_by_path,
            commands::project::get_recent_projects,
            commands::project::set_project_settings,
            commands::project::remove_project,
            commands::scanner::start_scan,
            commands::scanner::cancel_scan,
            commands::watcher::watch_project,
            commands::watcher::unwatch_project,
            commands::explorer::get_files,
            commands::explorer::read_file_content,
            commands::explorer::get_file_symbols,
            commands::explorer::list_symbols,
            commands::explorer::get_symbol_detail,
            commands::explorer::get_class_detail,
            commands::graph::get_findings,
            commands::graph::get_vulnerability_scan_status,
            commands::graph::get_dependencies_overview,
            commands::graph::get_import_edges,
            commands::graph::get_circular_dependencies,
            commands::graph::get_git_status,
            commands::graph::get_scan_changes,
            commands::graph::get_package_inventory,
            commands::graph::get_file_intelligence,
            commands::arch::get_overview_data,
            commands::api::get_api_endpoints,
            commands::database::get_database_tables,
            commands::diagram::get_diagram,
            commands::diagram::export_diagram_file,
            commands::docs::get_document,
            commands::docs::generate_document,
            commands::docs::save_document_section,
            commands::docs::list_document_revisions,
            commands::docs::export_document,
        ])
        .run(tauri::generate_context!())
        .expect("error while running BuildBuddy application");
}


