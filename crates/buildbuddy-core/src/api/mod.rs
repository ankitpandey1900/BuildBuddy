//! HTTP routes declared in the project and the client code that calls them.

pub mod extractor;
pub mod model;

pub use extractor::ApiExtractor;
pub use model::{ApiEndpoint, ClientApiCall};
