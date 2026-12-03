//! Mermaid diagrams built from the index, and safe export to disk.

pub mod export;
pub mod mermaid;

pub use export::{save_export_file, validate_export_path};
pub use mermaid::{
    build_mermaid_diagram, DiagramType, DroppedEdge, MermaidDiagram, MermaidEdgeRef,
    MermaidNodeRef, SourceRef,
};
