//! Everything about how files and functions connect: imports, calls, cycles and unused code.

pub mod call_resolver;
pub mod model;
pub mod reachability;
pub mod resolver;
pub mod resolver_go;
pub mod resolver_py;
pub mod resolver_ts;
pub mod topology;
pub mod unused;
pub mod unused_exports;

pub use call_resolver::CallResolver;
pub use model::{
    CircularDependencyCycle, DependencyOverview, ImportEdge, ManifestDependencySummary,
    ProjectResolutionReport, ResolutionStatus, ResolvedEdgeSummary,
};
pub use resolver::{FileImportItem, ProjectGraphResolver};
pub use topology::CycleDetector;
pub use unused::{UnusedDependencyDetector, UnusedDependencyFinding};
pub use unused_exports::{UnusedExportCandidate, UnusedExportDetector};
