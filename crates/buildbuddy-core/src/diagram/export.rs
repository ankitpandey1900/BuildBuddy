//! Writes exported diagrams to disk, refusing any path inside the analyzed project.

use std::fs;
use std::path::{Component, Path, PathBuf};

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut normalized = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::Prefix(p) => normalized.push(p.as_os_str()),
            Component::RootDir => normalized.push(Component::RootDir.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                normalized.pop();
            }
            Component::Normal(c) => normalized.push(c),
        }
    }
    normalized
}

/// Validates that an export file path does not reside within the analyzed project directory.
///
/// Security guarantee:
/// - Strictly prohibits writing or modifying any file inside the analyzed project root.
/// - Rejects symlinks at the target path (including dangling symlinks) and resolves ancestor
///   symlinks + `..` components even when leaf directories do not exist yet.
pub fn validate_export_path(target_path: &Path, project_root: &Path) -> Result<PathBuf, String> {
    if target_path.as_os_str().is_empty() {
        return Err("Export path cannot be empty".to_string());
    }

    // Canonicalize project root
    let canonical_root = project_root
        .canonicalize()
        .map_err(|e| format!("Failed to canonicalize project root {:?}: {}", project_root, e))?;

    let abs_raw = if target_path.is_absolute() {
        target_path.to_path_buf()
    } else {
        std::env::current_dir()
            .map_err(|e| format!("Failed to resolve current working directory: {}", e))?
            .join(target_path)
    };

    // Check target itself before creating/writing: never follow an existing symlink (live or dangling)
    if let Ok(meta) = fs::symlink_metadata(&abs_raw) {
        if meta.file_type().is_symlink() {
            return Err(format!(
                "Security violation: export target {:?} cannot be a symbolic link",
                target_path
            ));
        }
    }

    let normalized = normalize_lexical(&abs_raw);
    if normalized.file_name().is_none() {
        return Err("Export path must include a valid file name".to_string());
    }

    // Find the deepest existing ancestor so we can canonicalize it and re-attach remaining segments
    let mut existing = normalized.as_path();
    let mut tail: Vec<&std::ffi::OsStr> = Vec::new();
    while !existing.exists() {
        if let Some(name) = existing.file_name() {
            tail.push(name);
        } else {
            break;
        }
        match existing.parent() {
            Some(parent) if !parent.as_os_str().is_empty() => existing = parent,
            _ => break,
        }
    }

    let canonical_existing = existing
        .canonicalize()
        .map_err(|e| format!("Export parent directory {:?} does not exist or is invalid: {}", existing, e))?;

    let mut canonical_target = canonical_existing;
    for part in tail.into_iter().rev() {
        canonical_target.push(part);
    }

    // Check if resolved canonical target starts with canonical project root
    if canonical_target.starts_with(&canonical_root) {
        return Err(format!(
            "Security violation: export path {:?} is inside the analyzed project directory {:?}",
            canonical_target, canonical_root
        ));
    }

    Ok(canonical_target)
}

/// Safely writes export content to disk after validating path security.
pub fn save_export_file(target_path: &Path, project_root: &Path, content: &[u8]) -> Result<PathBuf, String> {
    let safe_path = validate_export_path(target_path, project_root)?;
    if let Some(parent) = safe_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create export directory {:?}: {}", parent, e))?;
        }
    }
    fs::write(&safe_path, content)
        .map_err(|e| format!("Failed to write export file to {:?}: {}", safe_path, e))?;
    Ok(safe_path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_rejects_export_directly_in_project_root() {
        let root = tempdir().unwrap();
        let target = root.path().join("export.svg");

        let res = validate_export_path(&target, root.path());
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Security violation"));
    }

    #[test]
    fn test_rejects_export_in_subdirectory_of_project_root() {
        let root = tempdir().unwrap();
        let sub = root.path().join("src").join("diagrams");
        fs::create_dir_all(&sub).unwrap();
        let target = sub.join("architecture.mmd");

        let res = validate_export_path(&target, root.path());
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Security violation"));
    }

    #[test]
    fn test_rejects_traversal_into_project_root() {
        let temp = tempdir().unwrap();
        let project_dir = temp.path().join("project");
        let other_dir = temp.path().join("other");
        fs::create_dir_all(&project_dir).unwrap();
        fs::create_dir_all(&other_dir).unwrap();

        // Traversal starting from other_dir navigating into project_dir
        let target = other_dir.join("..").join("project").join("traversal.png");

        let res = validate_export_path(&target, &project_dir);
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Security violation"));
    }

    #[test]
    fn test_allows_valid_export_outside_project_root() {
        let temp = tempdir().unwrap();
        let project_dir = temp.path().join("project");
        let exports_dir = temp.path().join("exports");
        fs::create_dir_all(&project_dir).unwrap();
        fs::create_dir_all(&exports_dir).unwrap();

        let target = exports_dir.join("diagram.svg");
        let res = validate_export_path(&target, &project_dir);
        assert!(res.is_ok());
        let validated = res.unwrap();
        assert_eq!(validated.file_name().unwrap(), "diagram.svg");
        assert!(!validated.starts_with(&project_dir.canonicalize().unwrap()));
    }

    #[test]
    fn test_save_export_file_writes_safely() {
        let temp = tempdir().unwrap();
        let project_dir = temp.path().join("project");
        let exports_dir = temp.path().join("exports");
        fs::create_dir_all(&project_dir).unwrap();
        fs::create_dir_all(&exports_dir).unwrap();

        let target = exports_dir.join("diagram.mmd");
        let content = b"graph TD\n  A --> B";

        let res = save_export_file(&target, &project_dir, content);
        assert!(res.is_ok());
        assert!(target.exists());
        assert_eq!(fs::read(&target).unwrap(), content);
    }

    #[test]
    fn test_rejects_nonexistent_subdir_inside_project_root() {
        let root = tempdir().unwrap();
        let target = root.path().join("new_dir").join("nested").join("export.svg");

        let res = validate_export_path(&target, root.path());
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Security violation"));
    }

    #[test]
    fn test_allows_creating_missing_parent_dirs_outside_project_root() {
        let temp = tempdir().unwrap();
        let project_dir = temp.path().join("project");
        fs::create_dir_all(&project_dir).unwrap();

        let target = temp.path().join("exports").join("nested").join("diagram.md");
        let content = b"# Exported Doc";

        let res = save_export_file(&target, &project_dir, content);
        assert!(res.is_ok());
        assert!(target.exists());
        assert_eq!(fs::read(&target).unwrap(), content);
    }

    #[test]
    fn test_rejects_symlink_export_target() {
        let temp = tempdir().unwrap();
        let project_dir = temp.path().join("project");
        let exports_dir = temp.path().join("exports");
        fs::create_dir_all(&project_dir).unwrap();
        fs::create_dir_all(&exports_dir).unwrap();

        let secret_inside = project_dir.join("secret.txt");
        fs::write(&secret_inside, "original").unwrap();
        let link_target = exports_dir.join("sneaky.txt");

        #[cfg(windows)]
        let link_res = std::os::windows::fs::symlink_file(&secret_inside, &link_target);
        #[cfg(unix)]
        let link_res = std::os::unix::fs::symlink(&secret_inside, &link_target);

        if let Ok(()) = link_res {
            let res = save_export_file(&link_target, &project_dir, b"overwrite");
            assert!(res.is_err());
            assert!(res.unwrap_err().contains("Security violation"));
            assert_eq!(fs::read_to_string(&secret_inside).unwrap(), "original");
        }
    }
}
