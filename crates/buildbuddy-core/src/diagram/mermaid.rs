//! Builds the Mermaid diagrams (files, modules, architecture, classes, calls, tables). Large graphs
//! are trimmed to the most connected nodes so they stay readable; the note says what was left out.

use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

// Sized to stay readable on one screen; the most-connected elements are kept and the rest
// are counted in the "Simplified" note. The Dependencies and Database views list everything.
const MAX_FLOWCHART_NODES: usize = 30;
const MAX_FLOWCHART_EDGES: usize = 60;
const MAX_CLASS_NODES: usize = 20;
const MAX_CLASS_EDGES: usize = 40;
const MAX_ER_TABLES: usize = 20;
const MAX_ER_EDGES: usize = 40;
const ORPHAN_PRUNE_THRESHOLD: usize = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagramType {
    FileDependency,
    ModuleDependency,
    ArchitectureOverview,
    ClassDiagram,
    CallGraph,
    ErDiagram,
}

impl DiagramType {
    pub fn as_str(&self) -> &'static str {
        match self {
            DiagramType::FileDependency => "file_dependency",
            DiagramType::ModuleDependency => "module_dependency",
            DiagramType::ArchitectureOverview => "architecture_overview",
            DiagramType::ClassDiagram => "class_diagram",
            DiagramType::CallGraph => "call_graph",
            DiagramType::ErDiagram => "er_diagram",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "file_dependency" => Some(DiagramType::FileDependency),
            "module_dependency" => Some(DiagramType::ModuleDependency),
            "architecture_overview" => Some(DiagramType::ArchitectureOverview),
            "class_diagram" => Some(DiagramType::ClassDiagram),
            "call_graph" => Some(DiagramType::CallGraph),
            "er_diagram" => Some(DiagramType::ErDiagram),
            _ => None,
        }
    }

    pub fn title(&self) -> &'static str {
        match self {
            DiagramType::ArchitectureOverview => "Architecture Overview",
            DiagramType::ModuleDependency => "Module Dependency Graph",
            DiagramType::FileDependency => "File Dependency Graph",
            DiagramType::ClassDiagram => "Class Diagram",
            DiagramType::CallGraph => "Call Graph",
            DiagramType::ErDiagram => "Entity-Relationship Diagram",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SourceRef {
    pub file_path: String,
    pub start_line: usize,
    pub end_line: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MermaidNodeRef {
    pub id: String,
    pub mermaid_id: String,
    pub label: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_ref: Option<SourceRef>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MermaidEdgeRef {
    pub id: String,
    pub from: String,
    pub to: String,
    pub relationship: String,
    pub confidence: String,
    pub evidence_id: i64,
    pub evidence_key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DroppedEdge {
    pub from: String,
    pub to: String,
    pub relationship: String,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MermaidDiagram {
    pub diagram_type: DiagramType,
    pub title: String,
    pub direction: String,
    pub code: String,
    pub nodes: Vec<MermaidNodeRef>,
    pub edges: Vec<MermaidEdgeRef>,
    pub dropped_edges: Vec<DroppedEdge>,
}

struct MermaidIdRegistry {
    map: BTreeMap<String, String>,
    used: HashSet<String>,
}

impl MermaidIdRegistry {
    fn new() -> Self {
        Self {
            map: BTreeMap::new(),
            used: HashSet::new(),
        }
    }

    fn get_or_assign(&mut self, logical_id: &str) -> String {
        if let Some(existing) = self.map.get(logical_id) {
            return existing.clone();
        }
        let mut base = String::with_capacity(logical_id.len() + 2);
        for ch in logical_id.chars() {
            if ch.is_ascii_alphanumeric() || ch == '_' {
                base.push(ch);
            } else {
                base.push('_');
            }
        }
        if base.is_empty()
            || !base.chars().next().is_some_and(|c| c.is_ascii_alphabetic())
            || matches!(
                base.as_str(),
                "end" | "subgraph" | "graph" | "flowchart" | "direction" | "class" | "style" | "click" | "call"
            )
        {
            base = format!("n_{}", base);
        }
        let mut candidate = base.clone();
        let mut idx = 2usize;
        while !self.used.insert(candidate.clone()) {
            candidate = format!("{}_{}", base, idx);
            idx += 1;
        }
        self.map.insert(logical_id.to_string(), candidate.clone());
        candidate
    }
}

fn escape_label(s: &str) -> String {
    s.replace('"', "'")
        .replace(['\r', '\n'], " ")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn escape_edge_label(s: &str) -> String {
    s.replace('"', "'")
        .replace('|', "/")
        .replace(['\r', '\n'], " ")
}

/// Sanitizes type annotations and member names for Mermaid `classDiagram` blocks so generics,
/// inline objects, semicolons, and arrow lambdas never break Mermaid syntax.
fn sanitize_class_member_text(s: &str) -> String {
    let replaced = s
        .replace("=>", " to ")
        .replace('<', "~")
        .replace('>', "~")
        .replace(['"', '`', ';', '{', '}', '[', ']', '\r', '\n', '\t'], " ");
    let collapsed: Vec<&str> = replaced.split_whitespace().collect();
    let joined = collapsed.join(" ");
    if joined.len() > 48 {
        format!("{}...", &joined[..45])
    } else {
        joined
    }
}

fn clean_mermaid_token(s: &str, fallback: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' { c } else { '_' })
        .collect();
    let trimmed = cleaned.trim_matches('_');
    if trimmed.is_empty() {
        fallback.to_string()
    } else if !trimmed.chars().next().is_some_and(|c| c.is_ascii_alphabetic()) {
        format!("t_{}", trimmed)
    } else {
        trimmed.to_string()
    }
}

fn normalize_direction(direction: Option<&str>) -> String {
    match direction {
        Some(d) if d.eq_ignore_ascii_case("LR") => "LR".to_string(),
        _ => "TD".to_string(),
    }
}

fn normalize_confidence(raw: &str) -> &'static str {
    match raw {
        "confirmed" => "confirmed",
        "static" => "static",
        "inferred" => "inferred",
        _ => "unknown",
    }
}

fn confidence_rank(conf: &str) -> u8 {
    match conf {
        "confirmed" => 4,
        "static" => 3,
        "inferred" => 2,
        _ => 1,
    }
}

/// Normalizes external import specifiers to package roots (e.g. `@scope/pkg/sub` -> `@scope/pkg`,
/// `lodash/debounce` -> `lodash`). Keeps relative paths intact so callers can filter them.
fn normalize_external_package(target_module: &str) -> String {
    let norm = target_module.trim().replace('\\', "/");
    if norm.starts_with("./") || norm.starts_with("../") || norm.starts_with('/') {
        return norm;
    }
    if norm.starts_with('@') {
        let parts: Vec<&str> = norm.split('/').filter(|s| !s.is_empty()).collect();
        if parts.len() >= 2 {
            return format!("{}/{}", parts[0], parts[1]);
        }
    }
    norm.split('/').next().unwrap_or(&norm).to_string()
}

fn is_relative_import(target_module: &str) -> bool {
    let norm = target_module.trim().replace('\\', "/");
    norm.starts_with("./") || norm.starts_with("../") || norm.starts_with('/')
}

fn is_stdlib_or_noise_call(callee_name: &str) -> bool {
    let leaf = callee_name
        .rsplit('.')
        .next()
        .unwrap_or(callee_name)
        .rsplit("::")
        .next()
        .unwrap_or(callee_name)
        .trim();
    matches!(
        leaf,
        "log"
            | "warn"
            | "error"
            | "info"
            | "debug"
            | "trace"
            | "map"
            | "filter"
            | "reduce"
            | "forEach"
            | "find"
            | "some"
            | "every"
            | "flatMap"
            | "includes"
            | "indexOf"
            | "push"
            | "pop"
            | "shift"
            | "unshift"
            | "slice"
            | "splice"
            | "concat"
            | "join"
            | "split"
            | "trim"
            | "toLowerCase"
            | "toUpperCase"
            | "replace"
            | "match"
            | "startsWith"
            | "endsWith"
            | "toString"
            | "valueOf"
            | "keys"
            | "values"
            | "entries"
            | "assign"
            | "freeze"
            | "from"
            | "isArray"
            | "get"
            | "set"
            | "has"
            | "delete"
            | "add"
            | "clear"
            | "then"
            | "catch"
            | "finally"
            | "resolve"
            | "reject"
            | "all"
            | "stringify"
            | "parse"
            | "len"
            | "append"
            | "extend"
            | "print"
            | "str"
            | "int"
            | "float"
            | "bool"
            | "list"
            | "dict"
            | "tuple"
            | "range"
            | "enumerate"
            | "format"
            | "isinstance"
            | "unwrap"
            | "expect"
            | "clone"
            | "to_string"
    )
}

/// Deduplicates parallel edges sharing the same `(from, to, relationship)` tuple into a single
/// labeled edge, preserving the highest-confidence provenance record.
fn aggregate_edges(edges: Vec<MermaidEdgeRef>) -> Vec<MermaidEdgeRef> {
    struct Bucket {
        best: MermaidEdgeRef,
        count: usize,
    }

    let mut grouped: BTreeMap<(String, String, String), Bucket> = BTreeMap::new();
    for edge in edges {
        let key = (edge.from.clone(), edge.to.clone(), edge.relationship.clone());
        match grouped.get_mut(&key) {
            Some(bucket) => {
                bucket.count += 1;
                if confidence_rank(&edge.confidence) > confidence_rank(&bucket.best.confidence) {
                    bucket.best.confidence = edge.confidence;
                    bucket.best.evidence_id = edge.evidence_id;
                    bucket.best.evidence_key = edge.evidence_key;
                    if bucket.best.label.is_none() {
                        bucket.best.label = edge.label;
                    }
                }
            }
            None => {
                grouped.insert(key, Bucket { best: edge, count: 1 });
            }
        }
    }

    grouped
        .into_values()
        .map(|mut b| {
            if b.count > 1 {
                let base = b
                    .best
                    .label
                    .clone()
                    .unwrap_or_else(|| b.best.relationship.clone());
                b.best.label = Some(format!("{} (+{})", base, b.count - 1));
            }
            b.best
        })
        .collect()
}

/// Prunes orphan clutter on large graphs and caps nodes/edges by degree centrality so large
/// codebases stay well under Mermaid text limits and produce legible diagrams.
fn simplify_flowchart_graph(
    nodes: Vec<MermaidNodeRef>,
    edges: Vec<MermaidEdgeRef>,
    keep_isolated_structural: bool,
) -> (Vec<MermaidNodeRef>, Vec<MermaidEdgeRef>, Option<String>) {
    let orig_node_count = nodes.len();
    let orig_edge_count = edges.len();

    let mut degree: HashMap<String, usize> = HashMap::new();
    for e in &edges {
        *degree.entry(e.from.clone()).or_insert(0) += 1;
        *degree.entry(e.to.clone()).or_insert(0) += 1;
    }

    let mut kept_nodes: Vec<MermaidNodeRef> = if orig_node_count > ORPHAN_PRUNE_THRESHOLD {
        nodes
            .into_iter()
            .filter(|n| {
                degree.get(&n.id).copied().unwrap_or(0) > 0
                    || (keep_isolated_structural && matches!(n.kind.as_str(), "module" | "component"))
            })
            .collect()
    } else {
        nodes
    };

    if kept_nodes.len() > MAX_FLOWCHART_NODES {
        kept_nodes.sort_by(|a, b| {
            let da = degree.get(&a.id).copied().unwrap_or(0);
            let db = degree.get(&b.id).copied().unwrap_or(0);
            db.cmp(&da).then_with(|| a.id.cmp(&b.id))
        });
        kept_nodes.truncate(MAX_FLOWCHART_NODES);
    }

    let allowed_ids: HashSet<String> = kept_nodes.iter().map(|n| n.id.clone()).collect();
    let mut kept_edges: Vec<MermaidEdgeRef> = edges
        .into_iter()
        .filter(|e| allowed_ids.contains(&e.from) && allowed_ids.contains(&e.to))
        .collect();

    if kept_edges.len() > MAX_FLOWCHART_EDGES {
        kept_edges.sort_by(|a, b| {
            let score_a =
                degree.get(&a.from).copied().unwrap_or(0) + degree.get(&a.to).copied().unwrap_or(0);
            let score_b =
                degree.get(&b.from).copied().unwrap_or(0) + degree.get(&b.to).copied().unwrap_or(0);
            score_b.cmp(&score_a).then_with(|| a.id.cmp(&b.id))
        });
        kept_edges.truncate(MAX_FLOWCHART_EDGES);
    }

    // Drop any node that lost all edges after edge truncation when graph was trimmed
    if kept_edges.len() < orig_edge_count {
        let mut active_ids: HashSet<String> = HashSet::new();
        for e in &kept_edges {
            active_ids.insert(e.from.clone());
            active_ids.insert(e.to.clone());
        }
        kept_nodes.retain(|n| {
            active_ids.contains(&n.id)
                || (keep_isolated_structural && matches!(n.kind.as_str(), "module" | "component"))
        });
    }

    let note = if kept_nodes.len() < orig_node_count || kept_edges.len() < orig_edge_count {
        Some(format!(
            "%% Simplified: showing {} of {} nodes and {} of {} edges",
            kept_nodes.len(),
            orig_node_count,
            kept_edges.len(),
            orig_edge_count
        ))
    } else {
        None
    };

    (kept_nodes, kept_edges, note)
}

fn derive_dir_group(rel_path: &str) -> Option<(String, String)> {
    let norm = rel_path.replace('\\', "/");
    let parts: Vec<&str> = norm.split('/').collect();
    if parts.len() <= 1 {
        return None;
    }
    if parts.len() >= 2 && matches!(parts[0], "apps" | "packages" | "libs" | "services" | "modules") {
        let label = format!("{}/{}", parts[0], parts[1]);
        return Some((format!("group_dir_{}", label), label));
    }
    if parts.len() >= 3 && matches!(parts[0], "src" | "app" | "lib") {
        let label = format!("{}/{}", parts[0], parts[1]);
        return Some((format!("group_dir_{}", label), label));
    }
    let label = parts[0].to_string();
    Some((format!("group_dir_{}", label), label))
}

fn resolve_module_for_path(rel_path: &str, module_roots: &[String]) -> Option<String> {
    let norm_path = rel_path.replace('\\', "/");
    let mut root_fallback: Option<String> = None;

    for root in module_roots {
        let norm_root = root.replace('\\', "/");
        if norm_root == "." || norm_root.is_empty() {
            root_fallback = Some(format!("module:{}", root));
            continue;
        }
        if norm_path == norm_root || norm_path.starts_with(&format!("{}/", norm_root)) {
            return Some(format!("module:{}", root));
        }
    }
    root_fallback
}

fn sort_module_roots(module_roots: &mut [String]) {
    module_roots.sort_by(|a, b| {
        let a_norm = a.replace('\\', "/");
        let b_norm = b.replace('\\', "/");
        let a_is_root = a_norm == "." || a_norm.is_empty();
        let b_is_root = b_norm == "." || b_norm.is_empty();
        match (a_is_root, b_is_root) {
            (true, false) => std::cmp::Ordering::Greater,
            (false, true) => std::cmp::Ordering::Less,
            _ => b_norm.len().cmp(&a_norm.len()).then_with(|| a_norm.cmp(&b_norm)),
        }
    });
}

fn load_valid_evidence(conn: &Connection, project_id: i64) -> Result<BTreeMap<i64, String>> {
    let mut stmt = conn.prepare(
        "SELECT id, file_path, start_line, end_line, evidence_type
         FROM source_evidence WHERE project_id = ?1",
    )?;
    let mut map = BTreeMap::new();
    let rows = stmt.query_map(params![project_id], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)? as usize,
            row.get::<_, i64>(3)? as usize,
            row.get::<_, String>(4)?,
        ))
    })?;
    for r in rows {
        let (eid, fp, sl, el, et) = r?;
        let norm = fp.replace('\\', "/");
        map.insert(eid, format!("{}:{}-{}:{}", norm, sl, el, et));
    }
    Ok(map)
}

fn format_flowchart_node(mermaid_id: &str, node: &MermaidNodeRef) -> String {
    let label = escape_label(&node.label);
    match node.kind.as_str() {
        "module" => format!("{}([\"{}\"])", mermaid_id, label),
        "component" => format!("{}[[\"{}\"]]", mermaid_id, label),
        "external" => format!("{}{{{{\"{}\"}}}}", mermaid_id, label),
        "class" => format!("{}[\"[class] {}\"]", mermaid_id, label),
        _ => format!("{}[\"{}\"]", mermaid_id, label),
    }
}

fn format_flowchart_edge(ids: &mut MermaidIdRegistry, edge: &MermaidEdgeRef) -> String {
    let from = ids.get_or_assign(&edge.from);
    let to = ids.get_or_assign(&edge.to);
    let mut label = escape_edge_label(edge.label.as_deref().unwrap_or(&edge.relationship));
    if edge.confidence == "inferred" {
        label = format!("{} [inferred]", label);
    } else if edge.confidence == "unknown" {
        label = format!("{} [unknown]", label);
    }

    match edge.relationship.as_str() {
        "entry" => format!("{} ==>|\"{}\"| {}", from, label, to),
        "declared_dependency" | "instantiation" => format!("{} -.->|\"{}\"| {}", from, label, to),
        "inheritance" => format!("{} --|>|\"{}\"| {}", from, label, to),
        _ if edge.confidence == "inferred" => format!("{} -.->|\"{}\"| {}", from, label, to),
        _ => format!("{} -->|\"{}\"| {}", from, label, to),
    }
}

fn render_flowchart(
    diagram_type: DiagramType,
    direction: &str,
    mut nodes: Vec<MermaidNodeRef>,
    mut edges: Vec<MermaidEdgeRef>,
    dropped_edges: Vec<DroppedEdge>,
    simplification_note: Option<String>,
) -> MermaidDiagram {
    let mut ids = MermaidIdRegistry::new();
    nodes.sort_by(|a, b| a.id.cmp(&b.id));
    edges.sort_by(|a, b| a.id.cmp(&b.id));

    for n in &mut nodes {
        n.mermaid_id = ids.get_or_assign(&n.id);
    }

    let mut lines = vec![format!("flowchart {}", direction)];
    if let Some(note) = simplification_note {
        lines.push(format!("    {}", note));
    }

    if nodes.is_empty() && edges.is_empty() {
        lines.push("    empty[\"No indexed entities detected for this diagram\"]".to_string());
    } else {
        let mut grouped: BTreeMap<String, Vec<&MermaidNodeRef>> = BTreeMap::new();
        let mut ungrouped: Vec<&MermaidNodeRef> = Vec::new();
        for n in &nodes {
            if let Some(ref g) = n.group {
                grouped.entry(g.clone()).or_default().push(n);
            } else {
                ungrouped.push(n);
            }
        }

        for (group_label, group_nodes) in grouped {
            if group_nodes.is_empty() {
                continue;
            }
            let gid = ids.get_or_assign(&format!("subgraph:{}", group_label));
            lines.push(format!("    subgraph {} [\"{}\"]", gid, escape_label(&group_label)));
            for node in group_nodes {
                lines.push(format!("        {}", format_flowchart_node(&node.mermaid_id, node)));
            }
            lines.push("    end".to_string());
        }

        for node in ungrouped {
            lines.push(format!("    {}", format_flowchart_node(&node.mermaid_id, node)));
        }

        for edge in &edges {
            lines.push(format!("    {}", format_flowchart_edge(&mut ids, edge)));
        }
    }

    MermaidDiagram {
        diagram_type,
        title: diagram_type.title().to_string(),
        direction: direction.to_string(),
        code: lines.join("\n"),
        nodes,
        edges,
        dropped_edges,
    }
}

pub fn build_mermaid_diagram(
    conn: &Connection,
    diagram_type: DiagramType,
    project_id: i64,
    direction: Option<&str>,
) -> Result<MermaidDiagram> {
    let dir = normalize_direction(direction);
    let valid_evidence = load_valid_evidence(conn, project_id)?;

    match diagram_type {
        DiagramType::ArchitectureOverview => build_architecture_overview(conn, project_id, &dir, &valid_evidence),
        DiagramType::ModuleDependency => build_module_dependency(conn, project_id, &dir, &valid_evidence),
        DiagramType::FileDependency => build_file_dependency(conn, project_id, &dir, &valid_evidence),
        DiagramType::CallGraph => build_call_graph(conn, project_id, &dir, &valid_evidence),
        DiagramType::ClassDiagram => build_class_diagram(conn, project_id, &dir, &valid_evidence),
        DiagramType::ErDiagram => build_er_diagram(conn, project_id, &dir, &valid_evidence),
    }
}

fn build_architecture_overview(
    conn: &Connection,
    project_id: i64,
    direction: &str,
    valid_evidence: &BTreeMap<i64, String>,
) -> Result<MermaidDiagram> {
    let mut nodes: Vec<MermaidNodeRef> = Vec::new();
    let mut edges: Vec<MermaidEdgeRef> = Vec::new();
    let mut dropped_edges: Vec<DroppedEdge> = Vec::new();
    let mut module_roots: Vec<String> = Vec::new();

    let mut mod_stmt = conn.prepare(
        "SELECT name, root_directory, layer, file_count
         FROM modules WHERE project_id = ?1 ORDER BY root_directory ASC",
    )?;
    for row in mod_stmt.query_map(params![project_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, i64>(3)? as usize,
        ))
    })? {
        let (name, root_dir, layer, file_count) = row?;
        module_roots.push(root_dir.clone());
        nodes.push(MermaidNodeRef {
            id: format!("module:{}", root_dir),
            mermaid_id: String::new(),
            label: format!("{} ({} files)", name, file_count),
            kind: "module".to_string(),
            group: Some(format!("{} Layer", layer)),
            source_ref: None,
        });
    }
    sort_module_roots(&mut module_roots);

    let default_root_module_id = module_roots
        .iter()
        .find(|r| {
            let nr = r.replace('\\', "/");
            nr == "." || nr.is_empty()
        })
        .or_else(|| module_roots.first())
        .map(|r| format!("module:{}", r))
        .unwrap_or_else(|| "module:root".to_string());

    let mut known_node_ids: HashSet<String> = nodes.iter().map(|n| n.id.clone()).collect();
    let mut needs_root_module = false;

    // Entry points
    let mut ep_stmt = conn.prepare(
        "SELECT name, entry_type, file_path, start_line, end_line, confidence, source_evidence_id
         FROM entry_points WHERE project_id = ?1 ORDER BY file_path ASC, start_line ASC",
    )?;
    for row in ep_stmt.query_map(params![project_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, i64>(3)? as usize,
            r.get::<_, i64>(4)? as usize,
            r.get::<_, String>(5)?,
            r.get::<_, Option<i64>>(6)?,
        ))
    })? {
        let (name, entry_type, file_path, start_line, end_line, conf_str, ev_id_opt) = row?;
        let norm_path = file_path.replace('\\', "/");
        let slug = clean_mermaid_token(&name, "entry");
        let ep_node_id = format!("entry_point:{}:{}:{}", norm_path, start_line, slug);
        if known_node_ids.insert(ep_node_id.clone()) {
            nodes.push(MermaidNodeRef {
                id: ep_node_id.clone(),
                mermaid_id: String::new(),
                label: format!("{}: {}", entry_type, name),
                kind: "component".to_string(),
                group: None,
                source_ref: Some(SourceRef {
                    file_path: norm_path.clone(),
                    start_line,
                    end_line,
                }),
            });
        }

        if let Some(mod_id) = resolve_module_for_path(&norm_path, &module_roots) {
            if let Some(ev_id) = ev_id_opt {
                if let Some(ev_key) = valid_evidence.get(&ev_id) {
                    edges.push(MermaidEdgeRef {
                        id: format!("edge:entry:{}:{}", ep_node_id, mod_id),
                        from: ep_node_id,
                        to: mod_id,
                        relationship: "entry".to_string(),
                        confidence: normalize_confidence(&conf_str).to_string(),
                        evidence_id: ev_id,
                        evidence_key: ev_key.clone(),
                        label: Some(format!("starts {}", name)),
                    });
                } else {
                    dropped_edges.push(DroppedEdge {
                        from: ep_node_id,
                        to: mod_id,
                        relationship: "entry".to_string(),
                        reason: "evidence_id not in source_evidence".to_string(),
                    });
                }
            }
        }
    }

    // Runtime ("direct") manifest dependencies only (skip dev/peer/optional tooling noise)
    let mut dep_stmt = conn.prepare(
        "SELECT md.package_name, md.version_spec, md.dependency_type, md.source_evidence_id,
                COALESCE(f.relative_path, '')
         FROM manifest_dependencies md
         LEFT JOIN files f ON md.manifest_file_id = f.id
         WHERE md.project_id = ?1 AND md.dependency_type = 'direct'
         ORDER BY md.package_name ASC",
    )?;
    for row in dep_stmt.query_map(params![project_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, Option<String>>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, Option<i64>>(3)?,
            r.get::<_, String>(4)?,
        ))
    })? {
        let (pkg_name, ver_spec, dep_type, ev_id_opt, manifest_path) = row?;
        let ext_id = format!("external:{}", pkg_name);
        if known_node_ids.insert(ext_id.clone()) {
            nodes.push(MermaidNodeRef {
                id: ext_id.clone(),
                mermaid_id: String::new(),
                label: format!("{} ({})", pkg_name, ver_spec.as_deref().unwrap_or("*")),
                kind: "external".to_string(),
                group: Some("External Packages".to_string()),
                source_ref: None,
            });
        }
        let from_mod = if !manifest_path.is_empty() {
            resolve_module_for_path(&manifest_path, &module_roots)
                .unwrap_or_else(|| default_root_module_id.clone())
        } else {
            default_root_module_id.clone()
        };
        if from_mod == "module:root" {
            needs_root_module = true;
        }
        if let Some(ev_id) = ev_id_opt {
            if let Some(ev_key) = valid_evidence.get(&ev_id) {
                edges.push(MermaidEdgeRef {
                    id: format!("edge:declared:{}:{}", from_mod, pkg_name),
                    from: from_mod,
                    to: ext_id,
                    relationship: "declared_dependency".to_string(),
                    confidence: "confirmed".to_string(),
                    evidence_id: ev_id,
                    evidence_key: ev_key.clone(),
                    label: Some(format!("declared ({})", dep_type)),
                });
            } else {
                dropped_edges.push(DroppedEdge {
                    from: from_mod,
                    to: ext_id,
                    relationship: "declared_dependency".to_string(),
                    reason: "evidence_id not in source_evidence".to_string(),
                });
            }
        }
    }

    // Module-level interactions from calls (resolves internal callees to target module; skips stdlib noise)
    let mut call_stmt = conn.prepare(
        "SELECT f.relative_path, tf.relative_path, cr.callee_name, cr.resolution_status, cr.source_evidence_id
         FROM call_relationships cr
         JOIN files f ON cr.file_id = f.id
         LEFT JOIN symbols target_s ON cr.callee_symbol_id = target_s.id
         LEFT JOIN files tf ON target_s.file_id = tf.id
         WHERE cr.project_id = ?1
         ORDER BY f.relative_path ASC, cr.id ASC",
    )?;
    for row in call_stmt.query_map(params![project_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, Option<String>>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, i64>(4)?,
        ))
    })? {
        let (src_path, tgt_path_opt, callee_name, res_status, ev_id) = row?;
        let src_norm = src_path.replace('\\', "/");
        let from_mod = resolve_module_for_path(&src_norm, &module_roots)
            .unwrap_or_else(|| default_root_module_id.clone());

        let (to_target, label) = if let Some(tgt_path) = tgt_path_opt {
            let to_mod = resolve_module_for_path(&tgt_path, &module_roots)
                .unwrap_or_else(|| default_root_module_id.clone());
            if to_mod == from_mod {
                continue;
            }
            (to_mod, format!("calls {}", callee_name))
        } else {
            if is_stdlib_or_noise_call(&callee_name) {
                continue;
            }
            (format!("external:{}", callee_name), format!("calls {}", callee_name))
        };

        if from_mod == "module:root" || to_target == "module:root" {
            needs_root_module = true;
        }

        if let Some(ev_key) = valid_evidence.get(&ev_id) {
            if to_target.starts_with("external:") && known_node_ids.insert(to_target.clone()) {
                nodes.push(MermaidNodeRef {
                    id: to_target.clone(),
                    mermaid_id: String::new(),
                    label: callee_name.clone(),
                    kind: "external".to_string(),
                    group: None,
                    source_ref: None,
                });
            }
            edges.push(MermaidEdgeRef {
                id: format!("edge:call:{}:{}", from_mod, to_target),
                from: from_mod,
                to: to_target,
                relationship: "call".to_string(),
                confidence: normalize_confidence(&res_status).to_string(),
                evidence_id: ev_id,
                evidence_key: ev_key.clone(),
                label: Some(label),
            });
        } else {
            dropped_edges.push(DroppedEdge {
                from: from_mod,
                to: to_target,
                relationship: "call".to_string(),
                reason: "evidence_id not in source_evidence".to_string(),
            });
        }
    }

    if needs_root_module && known_node_ids.insert("module:root".to_string()) {
        nodes.push(MermaidNodeRef {
            id: "module:root".to_string(),
            mermaid_id: String::new(),
            label: "root".to_string(),
            kind: "module".to_string(),
            group: None,
            source_ref: None,
        });
    }

    let aggregated_edges = aggregate_edges(edges);
    let (kept_nodes, kept_edges, note) = simplify_flowchart_graph(nodes, aggregated_edges, true);

    Ok(render_flowchart(
        DiagramType::ArchitectureOverview,
        direction,
        kept_nodes,
        kept_edges,
        dropped_edges,
        note,
    ))
}

fn build_module_dependency(
    conn: &Connection,
    project_id: i64,
    direction: &str,
    valid_evidence: &BTreeMap<i64, String>,
) -> Result<MermaidDiagram> {
    let mut mod_stmt = conn.prepare(
        "SELECT name, root_directory, layer FROM modules WHERE project_id = ?1 ORDER BY root_directory ASC",
    )?;
    let module_list: Vec<(String, String, String)> = mod_stmt
        .query_map(params![project_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<Vec<_>>>()?;

    let mut module_roots: Vec<String> = module_list.iter().map(|(_, rd, _)| rd.clone()).collect();
    sort_module_roots(&mut module_roots);

    let mut file_stmt = conn.prepare(
        "SELECT id, relative_path FROM files WHERE project_id = ?1 AND status != 'ignored'",
    )?;
    let files: Vec<(i64, String)> = file_stmt
        .query_map(params![project_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<Vec<_>>>()?;

    let mut file_to_mod: BTreeMap<i64, String> = BTreeMap::new();
    let mut nodes: Vec<MermaidNodeRef> = Vec::new();
    let mut known_nodes: HashSet<String> = HashSet::new();

    if module_list.is_empty() {
        for (fid, path) in &files {
            let norm = path.replace('\\', "/");
            let mod_name = norm
                .find('/')
                .map(|idx| norm[..idx].to_string())
                .unwrap_or_else(|| "root".to_string());
            let mod_id = format!("module:{}", mod_name);
            file_to_mod.insert(*fid, mod_id.clone());
            if known_nodes.insert(mod_id.clone()) {
                nodes.push(MermaidNodeRef {
                    id: mod_id,
                    mermaid_id: String::new(),
                    label: mod_name,
                    kind: "module".to_string(),
                    group: None,
                    source_ref: None,
                });
            }
        }
    } else {
        for (name, root_dir, layer) in &module_list {
            let mod_id = format!("module:{}", root_dir);
            if known_nodes.insert(mod_id.clone()) {
                nodes.push(MermaidNodeRef {
                    id: mod_id,
                    mermaid_id: String::new(),
                    label: format!("{} ({})", name, layer),
                    kind: "module".to_string(),
                    group: Some(format!("{} Layer", layer)),
                    source_ref: None,
                });
            }
        }
        for (fid, path) in &files {
            let mod_id = resolve_module_for_path(path, &module_roots)
                .unwrap_or_else(|| "module:root".to_string());
            file_to_mod.insert(*fid, mod_id);
        }
    }

    let mut edge_stmt = conn.prepare(
        "SELECT e.source_file_id, e.target_file_id, e.target_module, e.imported_name,
                e.line_number, e.resolution_status, e.source_evidence_id
         FROM import_edges e
         JOIN files sf ON e.source_file_id = sf.id
         WHERE e.project_id = ?1 AND e.is_type_only = 0
         ORDER BY sf.relative_path ASC, e.line_number ASC",
    )?;
    let mut raw_edges = Vec::new();
    let mut dropped_edges = Vec::new();

    for row in edge_stmt.query_map(params![project_id], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, Option<i64>>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, i64>(4)? as usize,
            r.get::<_, String>(5)?,
            r.get::<_, Option<i64>>(6)?,
        ))
    })? {
        let (src_fid, tgt_fid_opt, target_module, imported_name, _line_num, res_status, ev_id_opt) = row?;
        let from_id = file_to_mod
            .get(&src_fid)
            .cloned()
            .unwrap_or_else(|| "module:root".to_string());

        let (to_id, confidence, ext_label) = if res_status == "internal" {
            if let Some(tgt_fid) = tgt_fid_opt {
                let target_mod = file_to_mod
                    .get(&tgt_fid)
                    .cloned()
                    .unwrap_or_else(|| "module:root".to_string());
                if target_mod == from_id {
                    // Intra-module imports are internal to the module box
                    continue;
                }
                (target_mod, "static", None)
            } else {
                continue;
            }
        } else if res_status == "external" && !is_relative_import(&target_module) {
            let pkg_root = normalize_external_package(&target_module);
            (format!("external:{}", pkg_root), "static", Some(pkg_root))
        } else {
            // Skip unresolved relative asset/module specifiers from cluttering module diagrams
            continue;
        };

        if let Some(ev_id) = ev_id_opt.filter(|id| valid_evidence.contains_key(id)) {
            if let Some(pkg_label) = ext_label {
                if known_nodes.insert(to_id.clone()) {
                    nodes.push(MermaidNodeRef {
                        id: to_id.clone(),
                        mermaid_id: String::new(),
                        label: pkg_label,
                        kind: "external".to_string(),
                        group: Some("External Packages".to_string()),
                        source_ref: None,
                    });
                }
            }
            raw_edges.push(MermaidEdgeRef {
                id: format!("edge:module_import:{}:{}", from_id, to_id),
                from: from_id,
                to: to_id,
                relationship: "import".to_string(),
                confidence: confidence.to_string(),
                evidence_id: ev_id,
                evidence_key: valid_evidence[&ev_id].clone(),
                label: (!imported_name.is_empty()).then(|| format!("import {}", imported_name)),
            });
        } else {
            dropped_edges.push(DroppedEdge {
                from: from_id,
                to: to_id,
                relationship: "import".to_string(),
                reason: "Missing or invalid source_evidence_id".to_string(),
            });
        }
    }

    let aggregated = aggregate_edges(raw_edges);
    let (kept_nodes, kept_edges, note) = simplify_flowchart_graph(nodes, aggregated, true);

    Ok(render_flowchart(
        DiagramType::ModuleDependency,
        direction,
        kept_nodes,
        kept_edges,
        dropped_edges,
        note,
    ))
}

fn build_file_dependency(
    conn: &Connection,
    project_id: i64,
    direction: &str,
    valid_evidence: &BTreeMap<i64, String>,
) -> Result<MermaidDiagram> {
    let mut file_stmt = conn.prepare(
        "SELECT relative_path, file_name, line_count
         FROM files WHERE project_id = ?1 AND status != 'ignored'
         ORDER BY relative_path ASC",
    )?;
    let mut nodes: Vec<MermaidNodeRef> = Vec::new();
    let mut known_nodes: HashSet<String> = HashSet::new();

    for row in file_stmt.query_map(params![project_id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)? as usize))
    })? {
        let (rel_path, file_name, line_count) = row?;
        let norm_path = rel_path.replace('\\', "/");
        let nid = format!("file:{}", norm_path);
        known_nodes.insert(nid.clone());
        let group = derive_dir_group(&norm_path).map(|(_, label)| label);
        nodes.push(MermaidNodeRef {
            id: nid,
            mermaid_id: String::new(),
            label: file_name,
            kind: "file".to_string(),
            group,
            source_ref: Some(SourceRef {
                file_path: norm_path,
                start_line: 1,
                end_line: line_count.max(1),
            }),
        });
    }

    let mut edge_stmt = conn.prepare(
        "SELECT sf.relative_path, tf.relative_path, e.target_module, e.imported_name,
                e.resolution_status, e.source_evidence_id
         FROM import_edges e
         JOIN files sf ON e.source_file_id = sf.id
         LEFT JOIN files tf ON e.target_file_id = tf.id
         WHERE e.project_id = ?1 AND e.is_type_only = 0
         ORDER BY sf.relative_path ASC, e.line_number ASC, e.imported_name ASC",
    )?;
    let mut raw_internal_edges = Vec::new();
    let mut raw_external_edges = Vec::new();
    let mut dropped_edges = Vec::new();

    for row in edge_stmt.query_map(params![project_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, Option<String>>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, Option<i64>>(5)?,
        ))
    })? {
        let (src_path, tgt_path_opt, target_module, imported_name, res_status, ev_id_opt) = row?;
        let from_id = format!("file:{}", src_path.replace('\\', "/"));

        if res_status == "internal" {
            let Some(tp) = tgt_path_opt else {
                continue;
            };
            let to_id = format!("file:{}", tp.replace('\\', "/"));
            if from_id == to_id {
                continue;
            }
            if let Some(ev_id) = ev_id_opt.filter(|id| valid_evidence.contains_key(id)) {
                raw_internal_edges.push(MermaidEdgeRef {
                    id: format!("edge:import:{}:{}", from_id, to_id),
                    from: from_id,
                    to: to_id,
                    relationship: "import".to_string(),
                    confidence: "static".to_string(),
                    evidence_id: ev_id,
                    evidence_key: valid_evidence[&ev_id].clone(),
                    label: (!imported_name.is_empty()).then(|| format!("import {}", imported_name)),
                });
            } else {
                dropped_edges.push(DroppedEdge {
                    from: from_id,
                    to: to_id,
                    relationship: "import".to_string(),
                    reason: "Missing or invalid source_evidence_id".to_string(),
                });
            }
        } else if res_status == "external" && !is_relative_import(&target_module) {
            let pkg_root = normalize_external_package(&target_module);
            let to_id = format!("external:{}", pkg_root);
            if let Some(ev_id) = ev_id_opt.filter(|id| valid_evidence.contains_key(id)) {
                raw_external_edges.push((
                    MermaidEdgeRef {
                        id: format!("edge:import:{}:{}", from_id, to_id),
                        from: from_id,
                        to: to_id.clone(),
                        relationship: "import".to_string(),
                        confidence: "static".to_string(),
                        evidence_id: ev_id,
                        evidence_key: valid_evidence[&ev_id].clone(),
                        label: (!imported_name.is_empty()).then(|| format!("import {}", imported_name)),
                    },
                    pkg_root,
                ));
            }
        }
    }

    // Keep File Dependency focused on internal file-to-file imports whenever internal edges exist
    let chosen_edges = if !raw_internal_edges.is_empty() {
        raw_internal_edges
    } else {
        let mut only_edges = Vec::with_capacity(raw_external_edges.len());
        for (edge, pkg_root) in raw_external_edges {
            if known_nodes.insert(edge.to.clone()) {
                nodes.push(MermaidNodeRef {
                    id: edge.to.clone(),
                    mermaid_id: String::new(),
                    label: pkg_root,
                    kind: "external".to_string(),
                    group: None,
                    source_ref: None,
                });
            }
            only_edges.push(edge);
        }
        only_edges
    };

    let aggregated = aggregate_edges(chosen_edges);
    let (kept_nodes, kept_edges, note) = simplify_flowchart_graph(nodes, aggregated, false);

    Ok(render_flowchart(
        DiagramType::FileDependency,
        direction,
        kept_nodes,
        kept_edges,
        dropped_edges,
        note,
    ))
}

fn build_call_graph(
    conn: &Connection,
    project_id: i64,
    direction: &str,
    valid_evidence: &BTreeMap<i64, String>,
) -> Result<MermaidDiagram> {
    let mut func_stmt = conn.prepare(
        "SELECT files.relative_path, f.symbol_id, s.name, s.qualified_name,
                COALESCE(e.start_line, 1), COALESCE(e.end_line, 1)
         FROM functions f
         JOIN symbols s ON f.symbol_id = s.id
         JOIN files ON f.file_id = files.id
         LEFT JOIN source_evidence e ON s.source_evidence_id = e.id
         WHERE f.project_id = ?1
         ORDER BY files.relative_path ASC, COALESCE(e.start_line, 1) ASC",
    )?;
    let func_rows: Vec<(String, i64, String, String, usize, usize)> = func_stmt
        .query_map(params![project_id], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get::<_, i64>(4)? as usize,
                r.get::<_, i64>(5)? as usize,
            ))
        })?
        .collect::<Result<Vec<_>>>()?;

    let mut qual_counts: BTreeMap<String, usize> = BTreeMap::new();
    for (_, _, _, qual_name, _, _) in &func_rows {
        if !qual_name.is_empty() {
            *qual_counts.entry(qual_name.clone()).or_insert(0) += 1;
        }
    }

    let mut nodes: Vec<MermaidNodeRef> = Vec::new();
    let mut known_nodes: HashSet<String> = HashSet::new();
    let mut sym_node_ids: BTreeMap<i64, String> = BTreeMap::new();

    for (rel_path, sym_id, name, qual_name, start_line, end_line) in func_rows {
        let norm_path = rel_path.replace('\\', "/");
        let node_id = if qual_name.is_empty() {
            format!("fn:{}:{}", norm_path, name)
        } else if qual_counts.get(&qual_name).copied().unwrap_or(0) > 1 {
            format!("fn:{}:{}:L{}", norm_path, qual_name, start_line)
        } else {
            format!("fn:{}", qual_name)
        };
        sym_node_ids.insert(sym_id, node_id.clone());
        if known_nodes.insert(node_id.clone()) {
            nodes.push(MermaidNodeRef {
                id: node_id,
                mermaid_id: String::new(),
                label: name,
                kind: "component".to_string(),
                group: Some(norm_path.clone()),
                source_ref: Some(SourceRef {
                    file_path: norm_path,
                    start_line,
                    end_line,
                }),
            });
        }
    }

    let mut call_stmt = conn.prepare(
        "SELECT f.relative_path, c.caller_symbol_id, cs.name, cs.qualified_name,
                c.callee_symbol_id, target_s.qualified_name, c.callee_name,
                c.resolution_status, c.is_dynamic, COALESCE(c.source_evidence_id, 0)
         FROM call_relationships c
         JOIN files f ON c.file_id = f.id
         LEFT JOIN symbols cs ON c.caller_symbol_id = cs.id
         LEFT JOIN symbols target_s ON c.callee_symbol_id = target_s.id
         WHERE c.project_id = ?1
         ORDER BY c.id ASC",
    )?;
    let mut raw_edges = Vec::new();
    let mut dropped_edges = Vec::new();

    for row in call_stmt.query_map(params![project_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, Option<i64>>(1)?,
            r.get::<_, Option<String>>(2)?,
            r.get::<_, Option<String>>(3)?,
            r.get::<_, Option<i64>>(4)?,
            r.get::<_, Option<String>>(5)?,
            r.get::<_, String>(6)?,
            r.get::<_, String>(7)?,
            r.get::<_, i64>(8)? != 0,
            r.get::<_, i64>(9)?,
        ))
    })? {
        let (
            caller_path,
            caller_sym_id,
            caller_name,
            caller_qual,
            callee_sym_id,
            target_qual,
            callee_name,
            res_status,
            is_dynamic,
            ev_id,
        ) = row?;

        // Drop noisy unresolved stdlib/collection calls (e.g. .map(), console.log(), .push())
        if callee_sym_id.is_none() && is_stdlib_or_noise_call(&callee_name) {
            continue;
        }

        let norm_caller = caller_path.replace('\\', "/");
        let from_id = caller_sym_id
            .and_then(|id| sym_node_ids.get(&id).cloned())
            .unwrap_or_else(|| match (caller_qual, caller_name) {
                (Some(q), _) if !q.is_empty() => format!("fn:{}", q),
                (_, Some(n)) if !n.is_empty() => format!("fn:{}:{}", norm_caller, n),
                _ => format!("file:{}", norm_caller),
            });

        if known_nodes.insert(from_id.clone()) {
            nodes.push(MermaidNodeRef {
                id: from_id.clone(),
                mermaid_id: String::new(),
                label: norm_caller.clone(),
                kind: "file".to_string(),
                group: None,
                source_ref: Some(SourceRef {
                    file_path: norm_caller,
                    start_line: 1,
                    end_line: 1,
                }),
            });
        }

        let to_id = callee_sym_id
            .and_then(|id| sym_node_ids.get(&id).cloned())
            .unwrap_or_else(|| match target_qual {
                Some(tq) if !tq.is_empty() => format!("fn:{}", tq),
                _ => format!("fn:unresolved:{}", callee_name),
            });

        if from_id == to_id {
            continue;
        }

        if let Some(ev_key) = valid_evidence.get(&ev_id) {
            if known_nodes.insert(to_id.clone()) {
                nodes.push(MermaidNodeRef {
                    id: to_id.clone(),
                    mermaid_id: String::new(),
                    label: callee_name.clone(),
                    kind: if to_id.starts_with("fn:unresolved:") {
                        "external".to_string()
                    } else {
                        "component".to_string()
                    },
                    group: None,
                    source_ref: None,
                });
            }
            raw_edges.push(MermaidEdgeRef {
                id: format!("edge:call:{}:{}", from_id, to_id),
                from: from_id,
                to: to_id,
                relationship: "call".to_string(),
                confidence: normalize_confidence(&res_status).to_string(),
                evidence_id: ev_id,
                evidence_key: ev_key.clone(),
                label: Some(if is_dynamic {
                    "calls [dynamic]".to_string()
                } else {
                    "calls".to_string()
                }),
            });
        } else {
            dropped_edges.push(DroppedEdge {
                from: from_id,
                to: to_id,
                relationship: "call".to_string(),
                reason: format!("evidence_id {} not in source_evidence", ev_id),
            });
        }
    }

    let aggregated = aggregate_edges(raw_edges);
    let (kept_nodes, kept_edges, note) = simplify_flowchart_graph(nodes, aggregated, false);

    Ok(render_flowchart(
        DiagramType::CallGraph,
        direction,
        kept_nodes,
        kept_edges,
        dropped_edges,
        note,
    ))
}

fn build_class_diagram(
    conn: &Connection,
    project_id: i64,
    direction: &str,
    valid_evidence: &BTreeMap<i64, String>,
) -> Result<MermaidDiagram> {
    let mut class_stmt = conn.prepare(
        "SELECT f.relative_path, s.id, s.name, s.qualified_name, c.superclass_name,
                c.properties_json, c.methods_json,
                COALESCE(c.source_evidence_id, s.source_evidence_id),
                COALESCE(e.start_line, 1), COALESCE(e.end_line, 1)
         FROM classes c
         JOIN symbols s ON c.symbol_id = s.id
         JOIN files f ON c.file_id = f.id
         LEFT JOIN source_evidence e ON s.source_evidence_id = e.id
         WHERE c.project_id = ?1
         ORDER BY s.qualified_name ASC",
    )?;

    let mut nodes = Vec::new();
    let mut known_classes: HashSet<String> = HashSet::new();
    let mut sym_id_to_class_node: HashMap<i64, String> = HashMap::new();
    let mut name_to_class_node: HashMap<String, String> = HashMap::new();
    let mut class_members: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut inheritances: Vec<(String, String, Option<i64>)> = Vec::new();

    for row in class_stmt.query_map(params![project_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, Option<String>>(4)?,
            r.get::<_, String>(5)?,
            r.get::<_, String>(6)?,
            r.get::<_, Option<i64>>(7)?,
            r.get::<_, i64>(8)? as usize,
            r.get::<_, i64>(9)? as usize,
        ))
    })? {
        let (rel_path, sym_id, name, qual_name, superclass_opt, props_json, methods_json, ev_id_opt, start_line, end_line) = row?;
        let norm_path = rel_path.replace('\\', "/");
        let node_id = format!("class:{}", qual_name);
        known_classes.insert(node_id.clone());
        sym_id_to_class_node.insert(sym_id, node_id.clone());
        name_to_class_node.insert(qual_name.clone(), node_id.clone());
        name_to_class_node.entry(name.clone()).or_insert_with(|| node_id.clone());

        let mut members = Vec::new();
        if let Ok(arr) = serde_json::from_str::<Vec<serde_json::Value>>(&props_json) {
            for p in arr.iter().take(6) {
                if let Some(s) = p.as_str() {
                    let clean = sanitize_class_member_text(s);
                    if !clean.is_empty() {
                        members.push(format!("-{}", clean));
                    }
                } else if let Some(pname) = p.get("name").and_then(|v| v.as_str()) {
                    let clean_name = sanitize_class_member_text(pname);
                    if clean_name.is_empty() {
                        continue;
                    }
                    let ty = p
                        .get("type_annotation")
                        .and_then(|v| v.as_str())
                        .map(sanitize_class_member_text)
                        .filter(|s| !s.is_empty());
                    members.push(match ty {
                        Some(t) => format!("-{}: {}", clean_name, t),
                        None => format!("-{}", clean_name),
                    });
                }
            }
        }
        if let Ok(arr) = serde_json::from_str::<Vec<serde_json::Value>>(&methods_json) {
            for m in arr.iter().take(6) {
                if let Some(s) = m.as_str() {
                    let clean = sanitize_class_member_text(s);
                    if !clean.is_empty() {
                        members.push(format!("+{}()", clean));
                    }
                } else if let Some(mname) = m.get("name").and_then(|v| v.as_str()) {
                    let clean = sanitize_class_member_text(mname);
                    if !clean.is_empty() {
                        members.push(format!("+{}()", clean));
                    }
                }
            }
        }
        class_members.insert(node_id.clone(), members);
        nodes.push(MermaidNodeRef {
            id: node_id.clone(),
            mermaid_id: String::new(),
            label: name,
            kind: "class".to_string(),
            group: derive_dir_group(&norm_path).map(|(_, l)| l),
            source_ref: Some(SourceRef {
                file_path: norm_path,
                start_line,
                end_line,
            }),
        });

        if let Some(sup) = superclass_opt.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            inheritances.push((node_id, sup, ev_id_opt));
        }
    }

    let mut edges = Vec::new();
    let mut dropped_edges = Vec::new();

    for (from_id, sup_name, ev_id_opt) in inheritances {
        // Resolve superclass against indexed classes first so cross-module inheritance doesn't orphan
        let to_id = name_to_class_node
            .get(&sup_name)
            .cloned()
            .unwrap_or_else(|| format!("class:{}", sup_name));
        if known_classes.insert(to_id.clone()) {
            nodes.push(MermaidNodeRef {
                id: to_id.clone(),
                mermaid_id: String::new(),
                label: sup_name,
                kind: "class".to_string(),
                group: None,
                source_ref: None,
            });
        }
        match ev_id_opt {
            Some(ev_id) if valid_evidence.contains_key(&ev_id) => {
                edges.push(MermaidEdgeRef {
                    id: format!("edge:inheritance:{}:{}", from_id, to_id),
                    from: from_id,
                    to: to_id,
                    relationship: "inheritance".to_string(),
                    confidence: "confirmed".to_string(),
                    evidence_id: ev_id,
                    evidence_key: valid_evidence[&ev_id].clone(),
                    label: Some("extends".to_string()),
                });
            }
            _ => dropped_edges.push(DroppedEdge {
                from: from_id,
                to: to_id,
                relationship: "inheritance".to_string(),
                reason: "Missing or invalid source_evidence_id".to_string(),
            }),
        }
    }

    // Class-to-class instantiations only (skip function->class noise in OOP diagrams)
    let mut inst_stmt = conn.prepare(
        "SELECT ci.caller_symbol_id, ci.class_symbol_id, ci.class_name,
                ci.resolution_status, COALESCE(ci.source_evidence_id, 0)
         FROM class_instantiations ci
         WHERE ci.project_id = ?1
         ORDER BY ci.id ASC",
    )?;
    for row in inst_stmt.query_map(params![project_id], |r| {
        Ok((
            r.get::<_, Option<i64>>(0)?,
            r.get::<_, Option<i64>>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, i64>(4)?,
        ))
    })? {
        let (caller_sym_id, target_sym_id, class_name, res_status, ev_id) = row?;
        let Some(from_id) = caller_sym_id.and_then(|id| sym_id_to_class_node.get(&id).cloned()) else {
            continue;
        };
        let to_id = target_sym_id
            .and_then(|id| sym_id_to_class_node.get(&id).cloned())
            .or_else(|| name_to_class_node.get(&class_name).cloned())
            .unwrap_or_else(|| format!("class:{}", class_name));

        if from_id == to_id {
            continue;
        }
        if known_classes.insert(to_id.clone()) {
            nodes.push(MermaidNodeRef {
                id: to_id.clone(),
                mermaid_id: String::new(),
                label: class_name.clone(),
                kind: "class".to_string(),
                group: None,
                source_ref: None,
            });
        }
        if let Some(ev_key) = valid_evidence.get(&ev_id) {
            edges.push(MermaidEdgeRef {
                id: format!("edge:instantiation:{}:{}", from_id, to_id),
                from: from_id,
                to: to_id,
                relationship: "instantiation".to_string(),
                confidence: normalize_confidence(&res_status).to_string(),
                evidence_id: ev_id,
                evidence_key: ev_key.clone(),
                label: Some(format!("new {}", class_name)),
            });
        } else {
            dropped_edges.push(DroppedEdge {
                from: from_id,
                to: to_id,
                relationship: "instantiation".to_string(),
                reason: "evidence_id not in source_evidence".to_string(),
            });
        }
    }

    edges = aggregate_edges(edges);
    let orig_nodes = nodes.len();
    let orig_edges = edges.len();

    let mut degree: HashMap<String, usize> = HashMap::new();
    for e in &edges {
        *degree.entry(e.from.clone()).or_insert(0) += 1;
        *degree.entry(e.to.clone()).or_insert(0) += 1;
    }

    if nodes.len() > MAX_CLASS_NODES {
        nodes.sort_by(|a, b| {
            let da = degree.get(&a.id).copied().unwrap_or(0);
            let db = degree.get(&b.id).copied().unwrap_or(0);
            db.cmp(&da).then_with(|| a.id.cmp(&b.id))
        });
        nodes.truncate(MAX_CLASS_NODES);
    }

    let kept_ids: HashSet<String> = nodes.iter().map(|n| n.id.clone()).collect();
    edges.retain(|e| kept_ids.contains(&e.from) && kept_ids.contains(&e.to));
    if edges.len() > MAX_CLASS_EDGES {
        edges.truncate(MAX_CLASS_EDGES);
    }

    let mut ids = MermaidIdRegistry::new();
    nodes.sort_by(|a, b| a.id.cmp(&b.id));
    edges.sort_by(|a, b| a.id.cmp(&b.id));
    for n in &mut nodes {
        n.mermaid_id = ids.get_or_assign(&n.id);
    }

    let mut lines = vec!["classDiagram".to_string()];
    if direction == "LR" {
        lines.push("    direction LR".to_string());
    }
    if nodes.len() < orig_nodes || edges.len() < orig_edges {
        lines.push(format!(
            "    %% Simplified: showing {} of {} classes and {} of {} relationships",
            nodes.len(),
            orig_nodes,
            edges.len(),
            orig_edges
        ));
    }

    if nodes.is_empty() && edges.is_empty() {
        lines.push("    class EmptyState[\"No classes indexed\"]".to_string());
    } else {
        for n in &nodes {
            let cid = &n.mermaid_id;
            let disp = escape_label(&n.label);
            if let Some(members) = class_members.get(&n.id).filter(|m| !m.is_empty()) {
                lines.push(format!("    class {}[\"{}\"] {{", cid, disp));
                for m in members {
                    lines.push(format!("        {}", m));
                }
                lines.push("    }".to_string());
            } else {
                lines.push(format!("    class {}[\"{}\"]", cid, disp));
            }
        }
        for edge in &edges {
            let from = ids.get_or_assign(&edge.from);
            let to = ids.get_or_assign(&edge.to);
            let lbl = escape_edge_label(edge.label.as_deref().unwrap_or(&edge.relationship));
            if edge.relationship == "inheritance" {
                lines.push(format!("    {} --|> {} : {}", from, to, lbl));
            } else {
                lines.push(format!("    {} ..> {} : {}", from, to, lbl));
            }
        }
    }

    Ok(MermaidDiagram {
        diagram_type: DiagramType::ClassDiagram,
        title: DiagramType::ClassDiagram.title().to_string(),
        direction: direction.to_string(),
        code: lines.join("\n"),
        nodes,
        edges,
        dropped_edges,
    })
}

fn parse_referenced_table(line: &str) -> Option<String> {
    let upper = line.to_ascii_uppercase();
    let ref_idx = upper.find("REFERENCES")?;
    let after_ref = line[ref_idx + "REFERENCES".len()..].trim_start();
    let target_name: String = after_ref
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '"' || *c == '`')
        .collect();
    let cleaned = target_name.trim_matches(|c| c == '"' || c == '`').trim();
    (!cleaned.is_empty()).then(|| cleaned.to_string())
}

fn build_er_diagram(
    conn: &Connection,
    project_id: i64,
    direction: &str,
    valid_evidence: &BTreeMap<i64, String>,
) -> Result<MermaidDiagram> {
    let mut table_stmt = conn.prepare(
        "SELECT t.id, t.name, t.file_path, t.start_line, t.end_line, COALESCE(se.snippet, '')
         FROM database_tables t
         LEFT JOIN source_evidence se ON t.source_evidence_id = se.id
         WHERE t.project_id = ?1
         ORDER BY t.name ASC",
    )?;
    struct TableRow {
        id: i64,
        name: String,
        file_path: String,
        start_line: usize,
        end_line: usize,
        snippet: String,
    }
    let table_rows: Vec<TableRow> = table_stmt
        .query_map(params![project_id], |r| {
            Ok(TableRow {
                id: r.get(0)?,
                name: r.get(1)?,
                file_path: r.get(2)?,
                start_line: r.get::<_, i64>(3)? as usize,
                end_line: r.get::<_, i64>(4)? as usize,
                snippet: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>>>()?;

    let mut nodes = Vec::new();
    let mut lower_to_table_name: HashMap<String, String> = table_rows
        .iter()
        .map(|t| (t.name.to_ascii_lowercase(), t.name.clone()))
        .collect();
    let mut table_fields: BTreeMap<String, Vec<(String, String, bool, bool)>> = BTreeMap::new();
    let mut edges = Vec::new();
    let mut dropped_edges = Vec::new();

    for table in &table_rows {
        let norm_path = table.file_path.replace('\\', "/");
        let node_id = format!("table:{}", table.name);
        nodes.push(MermaidNodeRef {
            id: node_id.clone(),
            mermaid_id: String::new(),
            label: table.name.clone(),
            kind: "table".to_string(),
            group: Some(norm_path.clone()),
            source_ref: Some(SourceRef {
                file_path: norm_path,
                start_line: table.start_line,
                end_line: table.end_line,
            }),
        });

        let mut field_stmt = conn.prepare(
            "SELECT name, declared_type, is_primary_key, is_foreign_key, COALESCE(source_evidence_id, 0)
             FROM database_fields WHERE table_id = ?1 ORDER BY line_number ASC",
        )?;
        let fields = field_stmt
            .query_map(params![table.id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)? != 0,
                    r.get::<_, i64>(3)? != 0,
                    r.get::<_, i64>(4)?,
                ))
            })?
            .collect::<Result<Vec<_>>>()?;

        let mut formatted_fields = Vec::new();
        for (fname, dtype, is_pk, is_fk, ev_id) in &fields {
            formatted_fields.push((fname.clone(), dtype.clone(), *is_pk, *is_fk));
            if *is_fk {
                let mut raw_target: Option<String> = None;
                for line in table.snippet.lines() {
                    if line.contains(fname.as_str()) && line.to_ascii_uppercase().contains("REFERENCES") {
                        if let Some(target) = parse_referenced_table(line) {
                            raw_target = Some(target);
                            break;
                        }
                    }
                }
                if raw_target.is_none() {
                    let clean_target = dtype.trim_end_matches("[]").trim_end_matches('?').trim();
                    if !clean_target.is_empty() {
                        if let Some(matched) = lower_to_table_name.get(&clean_target.to_ascii_lowercase()) {
                            raw_target = Some(matched.clone());
                        }
                    }
                }
                if let Some(target_candidate) = raw_target {
                    let canonical_target = lower_to_table_name
                        .get(&target_candidate.to_ascii_lowercase())
                        .cloned()
                        .unwrap_or_else(|| target_candidate.clone());
                    let to_id = format!("table:{}", canonical_target);

                    if lower_to_table_name
                        .insert(canonical_target.to_ascii_lowercase(), canonical_target.clone())
                        .is_none()
                    {
                        nodes.push(MermaidNodeRef {
                            id: to_id.clone(),
                            mermaid_id: String::new(),
                            label: canonical_target,
                            kind: "table".to_string(),
                            group: None,
                            source_ref: None,
                        });
                    }
                    if let Some(ev_key) = valid_evidence.get(ev_id) {
                        edges.push(MermaidEdgeRef {
                            id: format!("edge:fk:{}:{}:{}", node_id, to_id, fname),
                            from: node_id.clone(),
                            to: to_id,
                            relationship: "declared_dependency".to_string(),
                            confidence: "static".to_string(),
                            evidence_id: *ev_id,
                            evidence_key: ev_key.clone(),
                            label: Some(format!("FK ({})", fname)),
                        });
                    } else {
                        dropped_edges.push(DroppedEdge {
                            from: node_id.clone(),
                            to: to_id,
                            relationship: "foreign_key".to_string(),
                            reason: format!("evidence_id {} not in source_evidence", ev_id),
                        });
                    }
                }
            }
        }
        table_fields.insert(node_id, formatted_fields);
    }

    edges = aggregate_edges(edges);
    let orig_tables = nodes.len();
    let orig_edges = edges.len();

    let mut degree: HashMap<String, usize> = HashMap::new();
    for e in &edges {
        *degree.entry(e.from.clone()).or_insert(0) += 1;
        *degree.entry(e.to.clone()).or_insert(0) += 1;
    }

    if nodes.len() > MAX_ER_TABLES {
        nodes.sort_by(|a, b| {
            let da = degree.get(&a.id).copied().unwrap_or(0);
            let db = degree.get(&b.id).copied().unwrap_or(0);
            db.cmp(&da).then_with(|| a.id.cmp(&b.id))
        });
        nodes.truncate(MAX_ER_TABLES);
    }
    let kept_ids: HashSet<String> = nodes.iter().map(|n| n.id.clone()).collect();
    edges.retain(|e| kept_ids.contains(&e.from) && kept_ids.contains(&e.to));
    if edges.len() > MAX_ER_EDGES {
        edges.truncate(MAX_ER_EDGES);
    }

    let mut ids = MermaidIdRegistry::new();
    nodes.sort_by(|a, b| a.id.cmp(&b.id));
    edges.sort_by(|a, b| a.id.cmp(&b.id));
    for n in &mut nodes {
        n.mermaid_id = ids.get_or_assign(&n.id);
    }

    let mut lines = vec!["erDiagram".to_string()];
    if nodes.len() < orig_tables || edges.len() < orig_edges {
        lines.push(format!(
            "    %% Simplified: showing {} of {} tables and {} of {} relationships",
            nodes.len(),
            orig_tables,
            edges.len(),
            orig_edges
        ));
    }

    if nodes.is_empty() {
        lines.push("    EMPTY_SCHEMA {\n        string status \"No tables indexed\"\n    }".to_string());
    } else {
        for n in &nodes {
            let tid = &n.mermaid_id;
            lines.push(format!("    {}[\"{}\"] {{", tid, escape_label(&n.label)));
            if let Some(fields) = table_fields.get(&n.id) {
                for (fname, dtype, is_pk, is_fk) in fields.iter().take(20) {
                    let clean_type = clean_mermaid_token(dtype, "text");
                    let clean_col = clean_mermaid_token(fname, "col");
                    let key_flag = if *is_pk && *is_fk {
                        " PK,FK"
                    } else if *is_pk {
                        " PK"
                    } else if *is_fk {
                        " FK"
                    } else {
                        ""
                    };
                    lines.push(format!("        {} {}{}", clean_type, clean_col, key_flag));
                }
            }
            lines.push("    }".to_string());
        }
        for edge in &edges {
            let from = ids.get_or_assign(&edge.from);
            let to = ids.get_or_assign(&edge.to);
            let lbl = escape_label(edge.label.as_deref().unwrap_or("references"));
            lines.push(format!("    {} }}o--|| {} : \"{}\"", from, to, lbl));
        }
    }

    Ok(MermaidDiagram {
        diagram_type: DiagramType::ErDiagram,
        title: DiagramType::ErDiagram.title().to_string(),
        direction: direction.to_string(),
        code: lines.join("\n"),
        nodes,
        edges,
        dropped_edges,
    })
}
