//! High-level design document. Diagrams and tables here come only from detected routes, tables,
//! packages and modules; protocols, ports and request flows are never assumed.

use rusqlite::{params, Connection, Result};

use crate::docs::model::{drop_secret_sentences, DocumentSection, DocumentType, GeneratedDocument};

pub struct HighLevelDesignGenerator;

impl HighLevelDesignGenerator {
    pub fn generate(conn: &Connection, project_id: i64) -> Result<GeneratedDocument> {
        let project_name: String = conn.query_row(
            "SELECT name FROM projects WHERE id = ?1",
            params![project_id],
            |r| r.get(0),
        )?;

        let mut sections = Vec::new();
        let mut sort_order = 10;

        // 1. System Context
        let (context_content, context_ev) = Self::generate_system_context(conn, project_id)?;
        sections.push(DocumentSection::new(
            "system_context",
            "System Context",
            sort_order,
            drop_secret_sentences(&context_content),
            context_ev,
        ));
        sort_order += 10;

        // 2. Architecture Overview
        let (arch_content, arch_ev) = Self::generate_architecture_overview(conn, project_id)?;
        sections.push(DocumentSection::new(
            "architecture_overview",
            "Architecture Overview",
            sort_order,
            drop_secret_sentences(&arch_content),
            arch_ev,
        ));
        sort_order += 10;

        // 3. Major Components
        let (comp_content, comp_ev) = Self::generate_major_components(conn, project_id)?;
        sections.push(DocumentSection::new(
            "major_components",
            "Major Components & Responsibilities",
            sort_order,
            drop_secret_sentences(&comp_content),
            comp_ev,
        ));
        sort_order += 10;

        // 4. Data Flow and Storage
        let (data_content, data_ev) = Self::generate_data_flow(conn, project_id)?;
        sections.push(DocumentSection::new(
            "data_flow",
            "Data Flow & Storage",
            sort_order,
            drop_secret_sentences(&data_content),
            data_ev,
        ));
        sort_order += 10;

        // 5. HTTP entry routes (detected routes only; request lifecycles are not inferred)
        let (workflow_content, workflow_ev) = Self::generate_key_workflows(conn, project_id)?;
        sections.push(DocumentSection::new(
            "key_workflows",
            "HTTP Entry Routes",
            sort_order,
            drop_secret_sentences(&workflow_content),
            workflow_ev,
        ));
        sort_order += 10;

        // 6. Deployment Overview
        let (dep_content, dep_ev) = Self::generate_deployment(conn, project_id)?;
        sections.push(DocumentSection::new(
            "deployment",
            "Deployment & Runtime Infrastructure",
            sort_order,
            drop_secret_sentences(&dep_content),
            dep_ev,
        ));

        Ok(GeneratedDocument {
            doc_type: DocumentType::HighLevelDesign,
            title: format!("High-Level Design: {}", project_name),
            sections,
        })
    }

    fn generate_system_context(conn: &Connection, project_id: i64) -> Result<(String, Vec<String>)> {
        let mut evidence = Vec::new();
        let project_name: String = conn
            .query_row("SELECT name FROM projects WHERE id = ?1", params![project_id], |r| r.get(0))
            .unwrap_or_else(|_| "Application".to_string());

        let mut text = String::from("### System Boundaries & External Actors\n\n");

        let entry_points: Vec<(String, String, i64, i64, String)> = {
            let mut stmt = conn.prepare(
                "SELECT e.name, e.entry_type, e.start_line, e.end_line, se.file_path
                 FROM entry_points e
                 JOIN source_evidence se ON e.source_evidence_id = se.id
                 WHERE e.project_id = ?1
                 ORDER BY se.file_path ASC, e.start_line ASC",
            )?;
            let rows = stmt.query_map(params![project_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?;
            rows.collect::<Result<Vec<_>>>()?
        };

        let primary_fw: String = conn
            .query_row(
                "SELECT name FROM frameworks WHERE project_id = ?1 ORDER BY CASE confidence WHEN 'confirmed' THEN 0 WHEN 'static' THEN 1 WHEN 'inferred' THEN 2 ELSE 3 END, name ASC LIMIT 1",
                params![project_id],
                |r| r.get(0),
            )
            .unwrap_or_default();

        let external_deps: Vec<String> = {
            let mut stmt = conn.prepare(
                "SELECT package_name FROM manifest_dependencies WHERE project_id = ?1 AND dependency_type = 'direct' ORDER BY package_name ASC LIMIT 10",
            )?;
            let rows = stmt.query_map(params![project_id], |r| r.get(0))?;
            rows.collect::<Result<Vec<_>>>()?
        };

        let db_table_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM database_tables WHERE project_id = ?1",
                params![project_id],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let endpoint_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM api_endpoints WHERE project_id = ?1", params![project_id], |r| r.get(0))
            .unwrap_or(0);

        // Nodes and edges appear only for what the index contains. Protocols, ports and hosting are not inferred.
        text.push_str("#### 1.1 System Context\n\n");
        text.push_str("```mermaid\n");
        text.push_str("flowchart LR\n");
        let app_label = if primary_fw.is_empty() {
            mermaid_label(&project_name)
        } else {
            format!("{}\\n({})", mermaid_label(&project_name), mermaid_label(&primary_fw))
        };
        text.push_str(&format!("    App[\"{}\"]\n", app_label));
        if endpoint_count > 0 {
            text.push_str(&format!(
                "    Clients[\"HTTP clients\"] -->|\"{} route{}\"| App\n",
                endpoint_count,
                if endpoint_count == 1 { "" } else { "s" }
            ));
        }
        if db_table_count > 0 {
            text.push_str(&format!(
                "    App --- DB[(\"Declared schema\\n{} table{}\")]\n",
                db_table_count,
                if db_table_count == 1 { "" } else { "s" }
            ));
        }
        if !external_deps.is_empty() {
            let sample = external_deps.iter().take(3).map(|d| mermaid_label(d)).collect::<Vec<_>>().join(", ");
            text.push_str(&format!("    App -->|\"imports\"| Ext[\"Direct dependencies\\n{}\"]\n", sample));
        }
        text.push_str("```\n\n");
        text.push_str("The diagram shows only elements found in the index: HTTP routes, declared tables and direct dependencies. Transport protocols, ports and hosting are not inferred.\n\n");

        if entry_points.is_empty() {
            text.push_str("No explicit application entry points were detected.\n");
        } else {
            text.push_str("The application exposes the following execution entry points:\n\n");
            text.push_str("| Entry Point | Type | Source File |\n");
            text.push_str("|---|---|---|\n");
            for (name, etype, sl, _el, fp) in &entry_points {
                let norm = fp.replace('\\', "/");
                text.push_str(&format!("| `{}` | {} | `{}:{}` |\n", name, etype, norm, sl));
                evidence.push(format!("{}:{}-entry_point", norm, sl));
            }
            text.push('\n');
        }

        if !external_deps.is_empty() {
            text.push_str(&format!("Primary external runtime dependencies: {}.\n", external_deps.join(", ")));
        }

        Ok((text, evidence))
    }

    fn generate_architecture_overview(conn: &Connection, project_id: i64) -> Result<(String, Vec<String>)> {
        let mut evidence = Vec::new();

        let mut text = String::from("### Architecture Style & Frameworks\n\n");

        let frameworks: Vec<(String, String, String, i64)> = {
            let mut stmt = conn.prepare(
                "SELECT f.name, f.confidence, COALESCE(se.file_path, ''), COALESCE(se.start_line, 0)
                 FROM frameworks f
                 LEFT JOIN source_evidence se ON f.source_evidence_id = se.id
                 WHERE f.project_id = ?1
                 ORDER BY CASE f.confidence WHEN 'confirmed' THEN 0 WHEN 'static' THEN 1 WHEN 'inferred' THEN 2 ELSE 3 END, f.name ASC",
            )?;
            let rows = stmt.query_map(params![project_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
            rows.collect::<Result<Vec<_>>>()?
        };

        let modules: Vec<(String, String, i64)> = {
            let mut stmt = conn.prepare(
                "SELECT layer, name, file_count FROM modules WHERE project_id = ?1 ORDER BY layer ASC, file_count DESC, name ASC",
            )?;
            let rows = stmt.query_map(params![project_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
            rows.collect::<Result<Vec<_>>>().unwrap_or_default()
        };

        text.push_str("#### 2.1 Modules by Layer\n\n");
        if modules.is_empty() {
            text.push_str("No modules were grouped for this project.\n\n");
        } else {
            text.push_str("```mermaid\n");
            text.push_str("flowchart TD\n");
            let mut current_layer: Option<&str> = None;
            let mut shown_in_layer = 0;
            let mut hidden_in_layer = 0;
            let mut node = 0;
            for (layer, name, files) in &modules {
                if current_layer != Some(layer.as_str()) {
                    if current_layer.is_some() {
                        if hidden_in_layer > 0 {
                            node += 1;
                            text.push_str(&format!("        M{}[\"+{} more\"]\n", node, hidden_in_layer));
                        }
                        text.push_str("    end\n");
                    }
                    text.push_str(&format!("    subgraph L_{} [\"{}\"]\n", layer, layer_title(layer)));
                    current_layer = Some(layer.as_str());
                    shown_in_layer = 0;
                    hidden_in_layer = 0;
                }
                if shown_in_layer < 6 {
                    node += 1;
                    text.push_str(&format!("        M{}[\"{}\\n{} files\"]\n", node, mermaid_label(name), files));
                    shown_in_layer += 1;
                } else {
                    hidden_in_layer += 1;
                }
            }
            if hidden_in_layer > 0 {
                node += 1;
                text.push_str(&format!("        M{}[\"+{} more\"]\n", node, hidden_in_layer));
            }
            text.push_str("    end\n");
            text.push_str("```\n\n");
            text.push_str("Layers come from directory and import grouping. The diagram does not draw calls between layers; see the Dependencies view for import edges.\n\n");
        }

        if frameworks.is_empty() {
            text.push_str("No framework was detected from manifests or imports.\n");
        } else {
            text.push_str("Identified frameworks and application engines:\n\n");
            text.push_str("| Framework | Confidence | Evidence |\n");
            text.push_str("|---|---|---|\n");
            for (name, conf, fp, sl) in &frameworks {
                if fp.is_empty() {
                    text.push_str(&format!("| **{}** | {} | — |\n", name, conf));
                    continue;
                }
                let norm = fp.replace('\\', "/");
                text.push_str(&format!("| **{}** | {} | `{}:{}` |\n", name, conf, norm, sl));
                evidence.push(format!("{}:{}-framework", norm, sl));
            }
            text.push('\n');
        }

        Ok((text, evidence))
    }

    fn generate_key_workflows(conn: &Connection, project_id: i64) -> Result<(String, Vec<String>)> {
        let mut evidence = Vec::new();
        let mut text = String::from("### HTTP Entry Routes\n\n");

        let routes: Vec<(String, String, Option<String>, String, i64)> = {
            let mut stmt = conn.prepare(
                "SELECT method, route, controller_name, file_path, start_line
                 FROM api_endpoints WHERE project_id = ?1
                 ORDER BY route ASC, method ASC",
            )?;
            let rows = stmt.query_map(params![project_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?;
            rows.collect::<Result<Vec<_>>>()?
        };

        if routes.is_empty() {
            text.push_str("No HTTP routes were detected, so no request flows are documented.\n");
            return Ok((text, evidence));
        }

        text.push_str(&format!(
            "{} route{} declared in source. Request handling beyond the handler (validation, authentication, persistence) is not inferred; open each handler to trace it.\n\n",
            routes.len(),
            if routes.len() == 1 { " is" } else { "s are" }
        ));
        text.push_str("| Method | Route | Handler | Declared at |\n");
        text.push_str("|---|---|---|---|\n");
        const MAX_ROUTES: usize = 40;
        for (method, route, controller, fp, line) in routes.iter().take(MAX_ROUTES) {
            let norm = fp.replace('\\', "/");
            text.push_str(&format!(
                "| {} | `{}` | {} | `{}:{}` |\n",
                method,
                route,
                controller.as_deref().map(|c| format!("`{}`", c)).unwrap_or_else(|| "—".to_string()),
                norm,
                line
            ));
            evidence.push(format!("{}:{}-route", norm, line));
        }
        if routes.len() > MAX_ROUTES {
            text.push_str(&format!("\n{} more routes are listed in the API Documentation.\n", routes.len() - MAX_ROUTES));
        }

        Ok((text, evidence))
    }

    fn generate_major_components(conn: &Connection, project_id: i64) -> Result<(String, Vec<String>)> {
        let mut evidence = Vec::new();
        let mut text = String::from("### Component Breakdown\n\n");

        let components: Vec<(String, String, String, i64)> = {
            let mut stmt = conn.prepare(
                "SELECT name, layer, root_directory, file_count
                 FROM modules
                 WHERE project_id = ?1
                 ORDER BY layer ASC, name ASC",
            )?;
            let rows = stmt.query_map(params![project_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
            rows.collect::<Result<Vec<_>>>()?
        };

        if components.is_empty() {
            text.push_str("No higher-level architectural modules configured.\n");
        } else {
            text.push_str("| Module | Layer | Root Directory | File Count |\n");
            text.push_str("|---|---|---|---|\n");
            for (name, layer, dir, count) in &components {
                let norm = dir.replace('\\', "/");
                text.push_str(&format!("| **{}** | {} | `{}` | {} |\n", name, layer, norm, count));
                evidence.push(format!("{}-module", norm));
            }
            text.push('\n');
        }

        Ok((text, evidence))
    }

    fn generate_data_flow(conn: &Connection, project_id: i64) -> Result<(String, Vec<String>)> {
        let mut evidence = Vec::new();
        let mut text = String::from("### Persistent Storage & Endpoints\n\n");

        let tables: Vec<(String, String, i64)> = {
            let mut stmt = conn.prepare(
                "SELECT name, file_path, start_line FROM database_tables WHERE project_id = ?1 ORDER BY name ASC",
            )?;
            let rows = stmt.query_map(params![project_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
            rows.collect::<Result<Vec<_>>>()?
        };

        let endpoint_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM api_endpoints WHERE project_id = ?1",
            params![project_id],
            |r| r.get(0),
        ).unwrap_or(0);

        text.push_str(&format!("- **Declared API Endpoints**: {} HTTP endpoint routes.\n", endpoint_count));
        text.push_str(&format!("- **Database Schemas**: {} tables declared.\n\n", tables.len()));

        if !tables.is_empty() {
            text.push_str("| Table | Source Location |\n");
            text.push_str("|---|---|\n");
            for (name, fp, sl) in &tables {
                let norm = fp.replace('\\', "/");
                text.push_str(&format!("| `{}` | `{}:{}` |\n", name, norm, sl));
                evidence.push(format!("{}:{}-table", norm, sl));
            }
            text.push('\n');
        }

        Ok((text, evidence))
    }

    fn generate_deployment(conn: &Connection, project_id: i64) -> Result<(String, Vec<String>)> {
        let mut evidence = Vec::new();
        let mut text = String::from("### Build & Runtime Artifacts\n\n");

        let config_files: Vec<(String, i64)> = {
            let mut stmt = conn.prepare(
                "SELECT relative_path, size_bytes FROM files WHERE project_id = ?1 AND (file_name LIKE '%config%' OR file_name LIKE 'docker%' OR file_name LIKE 'package.json' OR file_name LIKE 'Cargo.toml') ORDER BY relative_path ASC",
            )?;
            let rows = stmt.query_map(params![project_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
            rows.collect::<Result<Vec<_>>>()?
        };

        if config_files.is_empty() {
            text.push_str("No standard container or manifest configurations identified.\n");
        } else {
            text.push_str("| File | Size (bytes) |\n");
            text.push_str("|---|---|\n");
            for (fp, size) in &config_files {
                let norm = fp.replace('\\', "/");
                text.push_str(&format!("| `{}` | {} |\n", norm, size));
                evidence.push(format!("{}-config", norm));
            }
            text.push('\n');
        }

        Ok((text, evidence))
    }
}

/// Strips characters that break a quoted Mermaid label.
fn mermaid_label(text: &str) -> String {
    text.replace('"', "'").replace(['[', ']', '{', '}', '|'], " ")
}

fn layer_title(layer: &str) -> &'static str {
    match layer {
        "frontend" => "Frontend",
        "backend" => "Backend",
        "data" => "Data",
        "shared" => "Shared",
        "config" => "Configuration",
        _ => "Unclassified",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::connection::open_in_memory;
    use crate::store::migrations::run_migrations;

    #[test]
    fn design_doc_contains_only_detected_facts() {
        let conn = open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO projects (id, name, root_path) VALUES (1, 'Demo', '/demo');
             INSERT INTO frameworks (project_id, name, confidence) VALUES (1, 'Zeta', 'unknown'), (1, 'React', 'confirmed');
             INSERT INTO modules (project_id, name, root_directory, layer, file_count) VALUES
                 (1, 'src::ui', 'src/ui', 'frontend', 12), (1, 'src::core', 'src/core', 'backend', 7);",
        )
        .unwrap();

        let doc = HighLevelDesignGenerator::generate(&conn, 1).unwrap();
        let all: String = doc.sections.iter().map(|s| s.content.as_str()).collect::<Vec<_>>().join("\n");

        for invented in ["5432", "OAuth", "TLS 1.3", "401", "409", "Connection Pooler", "ORM", "SSR", "Webhook"] {
            assert!(!all.contains(invented), "invented detail '{invented}' in:\n{all}");
        }
        // Certainty, not alphabetical order of the confidence string, picks the primary framework.
        assert!(all.contains(r"Demo\n(React)"), "{all}");
        assert!(all.contains("| **React** | confirmed | — |"), "{all}");
        assert!(all.contains(r"src::ui\n12 files") && all.contains("Backend"), "{all}");
        assert!(all.contains("No HTTP routes were detected"), "{all}");
    }
}
