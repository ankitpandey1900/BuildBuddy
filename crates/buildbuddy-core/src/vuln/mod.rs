//! Offline dependency vulnerability check: lockfile versions matched against a local OSV database.
mod lockfiles;
mod osv;
mod version;

pub use lockfiles::{read_lockfiles, LockedPackage};
pub use osv::{normalize, Advisory, OsvIndex, VulnerableMatch};
pub use version::compare as compare_versions;

use std::path::Path;

/// What the check did on the last analysis, so the UI can say "off", "failed" or how much was checked.
#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize, PartialEq)]
pub struct VulnScanStatus {
    pub configured: bool,
    pub database_path: Option<String>,
    pub lockfiles: Vec<String>,
    pub packages_checked: usize,
    pub advisories_loaded: usize,
    pub database_files_read: usize,
    pub vulnerable_packages: usize,
    pub error: Option<String>,
}

/// Reads lockfiles under `root` and matches them against the OSV folder, when one is configured.
pub fn scan(root: &Path, database: Option<&Path>) -> (Vec<VulnerableMatch>, VulnScanStatus) {
    let (packages, lockfiles) = read_lockfiles(root);
    let mut status = VulnScanStatus {
        configured: database.is_some(),
        database_path: database.map(|p| p.display().to_string()),
        packages_checked: packages.len(),
        lockfiles,
        ..Default::default()
    };
    let Some(db) = database else { return (Vec::new(), status) };
    match OsvIndex::load_dir(db, &packages) {
        Ok(index) => {
            status.advisories_loaded = index.advisories_loaded;
            status.database_files_read = index.files_read;
            let found = index.matches(&packages);
            let mut distinct: Vec<(&str, &str, &str)> = found
                .iter()
                .map(|m| (m.package.ecosystem, m.package.name.as_str(), m.package.version.as_str()))
                .collect();
            distinct.sort();
            distinct.dedup();
            status.vulnerable_packages = distinct.len();
            if index.files_read == 0 {
                status.error = Some("The folder contains no OSV .json records. Extract an ecosystem archive from osv.dev into it.".into());
            }
            (found, status)
        }
        Err(e) => {
            status.error = Some(e);
            (Vec::new(), status)
        }
    }
}
