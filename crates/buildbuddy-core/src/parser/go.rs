//! Go adapter: symbols, imports and exports from Tree-sitter.
//! Call graph and complexity metrics are not produced for Go yet (see docs/LANGUAGE_SCOPE.md).

use tree_sitter::{Node, Parser};

use crate::parser::traits::{FileParseResult, LanguageAdapter, ParseError, ParseStatus, ParserLimits};
use crate::symbols::model::{ExtractedExport, ExtractedImport, ExtractedSymbol, Parameter, SymbolKind};

pub struct GoAdapter;

impl GoAdapter {
    pub fn new() -> Self {
        Self
    }
}

fn empty_result(relative_path: &str, status: ParseStatus, error: String) -> FileParseResult {
    FileParseResult {
        relative_path: relative_path.to_string(),
        language: "go".to_string(),
        status,
        symbols: Vec::new(),
        imports: Vec::new(),
        exports: Vec::new(),
        functions: Vec::new(),
        classes: Vec::new(),
        calls: Vec::new(),
        errors: vec![error],
    }
}

impl LanguageAdapter for GoAdapter {
    fn name(&self) -> &'static str {
        "go"
    }

    fn supported_extensions(&self) -> &'static [&'static str] {
        &["go"]
    }

    fn parse(&self, relative_path: &str, source: &str, limits: &ParserLimits) -> Result<FileParseResult, ParseError> {
        if source.len() > limits.max_file_size_bytes {
            return Ok(empty_result(
                relative_path,
                ParseStatus::SkippedTooLarge,
                format!("File size {} bytes exceeds limit of {} bytes", source.len(), limits.max_file_size_bytes),
            ));
        }

        let mut parser = Parser::new();
        parser
            .set_language(&tree_sitter_go::language())
            .map_err(|e| ParseError::Internal(format!("Failed to set Go language: {}", e)))?;
        if limits.timeout_ms > 0 {
            parser.set_timeout_micros(limits.timeout_ms * 1000);
        }
        let Some(tree) = parser.parse(source, None) else {
            return Ok(empty_result(
                relative_path,
                ParseStatus::Timeout,
                format!("Parser timed out after {} ms", limits.timeout_ms),
            ));
        };

        let root = tree.root_node();
        let src = source.as_bytes();
        let package = package_name(root, src).unwrap_or_default();
        let mut out = Extracted::default();

        let mut cursor = root.walk();
        for child in root.children(&mut cursor) {
            match child.kind() {
                "import_declaration" => extract_imports(child, src, &mut out.imports),
                "function_declaration" => out.push_function(child, src, relative_path, &package, None),
                "method_declaration" => {
                    let receiver = child.child_by_field_name("receiver").and_then(|r| receiver_type(r, src));
                    out.push_function(child, src, relative_path, &package, receiver);
                }
                "type_declaration" => out.push_types(child, src, relative_path, &package),
                "const_declaration" | "var_declaration" => out.push_values(child, src, relative_path, &package),
                _ => {}
            }
        }

        let mut errors = Vec::new();
        let status = if root.has_error() {
            errors.push("Source contains syntax errors; parsed partially".to_string());
            ParseStatus::Partial
        } else {
            ParseStatus::Full
        };

        Ok(FileParseResult {
            relative_path: relative_path.to_string(),
            language: "go".to_string(),
            status,
            symbols: out.symbols,
            imports: out.imports,
            exports: out.exports,
            functions: Vec::new(),
            classes: Vec::new(),
            calls: Vec::new(),
            errors,
        })
    }
}

#[derive(Default)]
struct Extracted {
    symbols: Vec<ExtractedSymbol>,
    imports: Vec<ExtractedImport>,
    exports: Vec<ExtractedExport>,
}

impl Extracted {
    fn push_function(&mut self, node: Node, src: &[u8], path: &str, package: &str, receiver: Option<String>) {
        let Some(name) = node.child_by_field_name("name").map(|n| text(n, src)) else { return };
        let parameters = node
            .child_by_field_name("parameters")
            .map(|p| extract_parameters(p, src))
            .unwrap_or_default();
        let return_type = node.child_by_field_name("result").map(|r| text(r, src));
        let receiver_prefix = node
            .child_by_field_name("receiver")
            .map(|r| format!("{} ", text(r, src)))
            .unwrap_or_default();
        let signature = format!(
            "func {}{}{}{}",
            receiver_prefix,
            name,
            node.child_by_field_name("parameters").map(|p| text(p, src)).unwrap_or_else(|| "()".into()),
            return_type.as_ref().map(|r| format!(" {}", r)).unwrap_or_default()
        );
        let kind = if receiver.is_some() { SymbolKind::Method } else { SymbolKind::Function };
        self.push(node, src, path, package, name, kind, receiver, parameters, return_type, signature);
    }

    fn push_types(&mut self, decl: Node, src: &[u8], path: &str, package: &str) {
        let mut cursor = decl.walk();
        for spec in decl.children(&mut cursor) {
            if !matches!(spec.kind(), "type_spec" | "type_alias") {
                continue;
            }
            let Some(name) = spec.child_by_field_name("name").map(|n| text(n, src)) else { continue };
            let kind = match spec.child_by_field_name("type").map(|t| t.kind()) {
                Some("struct_type") => SymbolKind::Class,
                Some("interface_type") => SymbolKind::Interface,
                _ => SymbolKind::TypeAlias,
            };
            let signature = format!("type {}", text(spec, src).lines().next().unwrap_or_default());
            self.push(spec, src, path, package, name, kind, None, Vec::new(), None, signature);
        }
    }

    fn push_values(&mut self, decl: Node, src: &[u8], path: &str, package: &str) {
        let kind = if decl.kind() == "const_declaration" { SymbolKind::Constant } else { SymbolKind::Variable };
        let keyword = if kind == SymbolKind::Constant { "const" } else { "var" };
        let mut specs = Vec::new();
        collect_kind(decl, &["const_spec", "var_spec"], &mut specs);
        for spec in specs {
            let mut cursor = spec.walk();
            // A spec can declare several names: `const a, b = 1, 2`.
            let names: Vec<Node> = spec
                .children_by_field_name("name", &mut cursor)
                .filter(|n| n.kind() == "identifier" && text(*n, src) != "_")
                .collect();
            for name_node in names {
                let name = text(name_node, src);
                let signature = format!("{} {}", keyword, text(spec, src).lines().next().unwrap_or_default());
                self.push(spec, src, path, package, name, kind, None, Vec::new(), None, signature);
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn push(
        &mut self,
        node: Node,
        src: &[u8],
        path: &str,
        package: &str,
        name: String,
        kind: SymbolKind,
        parent: Option<String>,
        parameters: Vec<Parameter>,
        return_type: Option<String>,
        signature: String,
    ) {
        // Go exports by capitalisation.
        let is_exported = name.chars().next().map_or(false, char::is_uppercase);
        let qualified_name = match (&parent, package.is_empty()) {
            (Some(p), _) => format!("{}.{}.{}", package, p, name),
            (None, false) => format!("{}.{}", package, name),
            (None, true) => name.clone(),
        };
        let start = node.start_position();
        let end = node.end_position();
        if is_exported && parent.is_none() {
            self.exports.push(ExtractedExport {
                exported_name: name.clone(),
                local_name: name.clone(),
                is_default: false,
                line_number: start.row + 1,
            });
        }
        self.symbols.push(ExtractedSymbol {
            stable_id: ExtractedSymbol::compute_stable_id(path, &qualified_name, kind),
            name,
            qualified_name,
            kind,
            parent_name: parent,
            start_line: start.row + 1,
            end_line: end.row + 1,
            start_column: start.column,
            end_column: end.column,
            parameters,
            return_type,
            is_exported,
            is_async: false,
            visibility: Some(if is_exported { "public" } else { "package" }.to_string()),
            docstring: doc_comment(node, src),
            signature,
        });
    }
}

fn text(node: Node, src: &[u8]) -> String {
    node.utf8_text(src).unwrap_or("").to_string()
}

fn collect_kind<'a>(node: Node<'a>, kinds: &[&str], out: &mut Vec<Node<'a>>) {
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        if kinds.contains(&child.kind()) {
            out.push(child);
        } else {
            collect_kind(child, kinds, out);
        }
    }
}

fn package_name(root: Node, src: &[u8]) -> Option<String> {
    let mut cursor = root.walk();
    let clause = root.children(&mut cursor).find(|c| c.kind() == "package_clause")?;
    let mut inner = clause.walk();
    let ident = clause.children(&mut inner).find(|c| c.kind() == "package_identifier")?;
    Some(text(ident, src))
}

/// `import "fmt"`, `import f "fmt"`, and grouped imports. A Go import brings in a whole
/// package, so imported_name is "*" and the local name (if any) is the alias.
fn extract_imports(decl: Node, src: &[u8], imports: &mut Vec<ExtractedImport>) {
    let mut specs = Vec::new();
    collect_kind(decl, &["import_spec"], &mut specs);
    for spec in specs {
        let Some(path_node) = spec.child_by_field_name("path") else { continue };
        let module = text(path_node, src).trim_matches(|c| c == '"' || c == '`').to_string();
        if module.is_empty() {
            continue;
        }
        imports.push(ExtractedImport {
            source_module: module,
            imported_name: "*".to_string(),
            alias: spec.child_by_field_name("name").map(|n| text(n, src)),
            is_type_only: false,
            line_number: spec.start_position().row + 1,
        });
    }
}

/// Receiver type name without pointer or type parameters: `(s *Server[T])` -> "Server".
fn receiver_type(receiver: Node, src: &[u8]) -> Option<String> {
    let mut decls = Vec::new();
    collect_kind(receiver, &["parameter_declaration"], &mut decls);
    let ty = decls.first()?.child_by_field_name("type")?;
    let raw = text(ty, src);
    let base = raw.trim_start_matches('*');
    let base = base.split('[').next().unwrap_or(base).trim();
    (!base.is_empty()).then(|| base.to_string())
}

fn extract_parameters(list: Node, src: &[u8]) -> Vec<Parameter> {
    let mut params = Vec::new();
    let mut cursor = list.walk();
    for decl in list.children(&mut cursor) {
        if !matches!(decl.kind(), "parameter_declaration" | "variadic_parameter_declaration") {
            continue;
        }
        let ty = decl.child_by_field_name("type").map(|t| {
            let t = text(t, src);
            if decl.kind() == "variadic_parameter_declaration" { format!("...{}", t) } else { t }
        });
        let mut name_cursor = decl.walk();
        let names: Vec<String> = decl.children_by_field_name("name", &mut name_cursor).map(|n| text(n, src)).collect();
        if names.is_empty() {
            // Unnamed parameter: `func(int, string)`
            params.push(Parameter { name: String::new(), type_annotation: ty.clone(), default_value: None });
        }
        for name in names {
            params.push(Parameter { name, type_annotation: ty.clone(), default_value: None });
        }
    }
    params
}

/// Consecutive `//` comment lines directly above a declaration.
fn doc_comment(node: Node, src: &[u8]) -> Option<String> {
    let mut lines = Vec::new();
    let mut expected_row = node.start_position().row;
    let mut prev = node.prev_sibling();
    while let Some(p) = prev {
        if p.kind() != "comment" || p.end_position().row + 1 != expected_row {
            break;
        }
        let t = text(p, src);
        lines.push(t.trim_start_matches("//").trim().to_string());
        expected_row = p.start_position().row;
        prev = p.prev_sibling();
    }
    if lines.is_empty() {
        // `// Doc` above `type X struct` belongs to the declaration, not the spec inside it
        // (ungrouped form only: the spec starts on the declaration's own line).
        let parent = node.parent()?;
        if parent.kind().ends_with("_declaration") && parent.start_position().row == node.start_position().row {
            return doc_comment(parent, src);
        }
        return None;
    }
    lines.reverse();
    Some(lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"package store

import (
	"context"
	db "database/sql"
	"example.com/shop/internal/models"
)

// MaxRows caps query results.
const MaxRows, minRows = 100, 1

var cache = map[string]int{}

// Store reads and writes orders.
type Store struct {
	conn *db.DB
}

type Reader interface {
	Get(ctx context.Context, id int) (models.Order, error)
}

type ID = int

// New returns a Store.
func New(conn *db.DB) *Store { return &Store{conn: conn} }

func (s *Store) Get(ctx context.Context, id int, opts ...string) (models.Order, error) {
	return models.Order{}, nil
}

func helper() {}
"#;

    fn parse(src: &str) -> FileParseResult {
        GoAdapter::new().parse("internal/store/store.go", src, &ParserLimits::default()).unwrap()
    }

    #[test]
    fn extracts_symbols_imports_and_exports() {
        let r = parse(SAMPLE);
        assert_eq!(r.status, ParseStatus::Full);

        let imports: Vec<(&str, Option<&str>)> =
            r.imports.iter().map(|i| (i.source_module.as_str(), i.alias.as_deref())).collect();
        assert_eq!(
            imports,
            vec![("context", None), ("database/sql", Some("db")), ("example.com/shop/internal/models", None)]
        );
        assert!(r.imports.iter().all(|i| i.imported_name == "*"));

        let find = |n: &str| r.symbols.iter().find(|s| s.name == n).unwrap_or_else(|| panic!("missing {}", n));
        assert_eq!(find("Store").kind, SymbolKind::Class);
        assert_eq!(find("Reader").kind, SymbolKind::Interface);
        assert_eq!(find("ID").kind, SymbolKind::TypeAlias);
        assert_eq!(find("MaxRows").kind, SymbolKind::Constant);
        assert_eq!(find("minRows").kind, SymbolKind::Constant);
        assert_eq!(find("cache").kind, SymbolKind::Variable);
        assert_eq!(find("New").kind, SymbolKind::Function);
        assert_eq!(find("New").docstring.as_deref(), Some("New returns a Store."));
        assert_eq!(find("Store").docstring.as_deref(), Some("Store reads and writes orders."));

        let get = find("Get");
        assert_eq!(get.kind, SymbolKind::Method);
        assert_eq!(get.parent_name.as_deref(), Some("Store"));
        assert_eq!(get.qualified_name, "store.Store.Get");
        let params: Vec<(&str, Option<&str>)> =
            get.parameters.iter().map(|p| (p.name.as_str(), p.type_annotation.as_deref())).collect();
        assert_eq!(params, vec![("ctx", Some("context.Context")), ("id", Some("int")), ("opts", Some("...string"))]);

        assert!(find("New").is_exported);
        assert!(!find("helper").is_exported);
        assert!(!find("minRows").is_exported);

        let exported: Vec<&str> = r.exports.iter().map(|e| e.exported_name.as_str()).collect();
        assert_eq!(exported, vec!["MaxRows", "Store", "Reader", "ID", "New"]);
    }

    #[test]
    fn marks_syntax_errors_as_partial() {
        let r = parse("package main\nfunc broken( {\n");
        assert_eq!(r.status, ParseStatus::Partial);
    }
}
