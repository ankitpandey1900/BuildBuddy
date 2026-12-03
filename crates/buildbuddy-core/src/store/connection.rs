//! Opens the database with WAL, foreign keys and a busy timeout.

use rusqlite::{Connection, Result};
use std::path::{Path, PathBuf};

pub fn open_database(db_path: &Path) -> Result<Connection> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    let conn = Connection::open(db_path)?;
    configure_database(&conn)?;
    Ok(conn)
}

pub fn open_in_memory() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    configure_database(&conn)?;
    Ok(conn)
}

pub fn configure_database(conn: &Connection) -> Result<()> {
    // Always set busy_timeout BEFORE any pragma/query that touches WAL headers.
    conn.busy_timeout(std::time::Duration::from_millis(15_000))?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA synchronous = NORMAL;
         PRAGMA temp_store = MEMORY;"
    )?;

    let journal_mode: String = conn
        .query_row("PRAGMA journal_mode;", [], |row| row.get(0))
        .unwrap_or_default();
    if !journal_mode.eq_ignore_ascii_case("wal") && !journal_mode.eq_ignore_ascii_case("memory") {
        conn.execute_batch("PRAGMA journal_mode = WAL;")?;
    }
    Ok(())
}

pub fn get_default_db_path() -> PathBuf {
    if let Ok(app_data) = std::env::var("APPDATA") {
        PathBuf::from(app_data).join("BuildBuddy").join("buildbuddy.db")
    } else if let Ok(home) = std::env::var("HOME") {
        PathBuf::from(home)
            .join(".local")
            .join("share")
            .join("BuildBuddy")
            .join("buildbuddy.db")
    } else {
        PathBuf::from("buildbuddy.db")
    }
}

