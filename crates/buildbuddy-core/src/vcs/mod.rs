//! Read-only git information.

pub mod git;

pub use git::{detect_git_status, GitRepoStatus};

