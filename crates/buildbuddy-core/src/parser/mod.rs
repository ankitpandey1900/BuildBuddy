//! Tree-sitter parsing for TypeScript/JavaScript, Python and Go.

pub mod ast_py;
pub mod ast_ts;
pub mod cognitive;
pub mod go;
pub mod manager;
pub mod python;
pub mod side_effects;
pub mod traits;
pub mod typescript;
pub mod worker_pool;

pub use manager::ParserManager;
pub use traits::{FileParseResult, LanguageAdapter, ParseError, ParseStatus, ParserLimits};
pub use worker_pool::{FileToParse, ParseProgress, ParserWorkerPool, WorkerPoolConfig};
