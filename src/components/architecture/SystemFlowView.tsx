import React, { useState, useEffect, useMemo } from "react";
import { Loader2, Layers, Network, GitPullRequest } from "lucide-react";
import {
  getApiEndpoints,
  getDatabaseTables,
  getPackageInventory,
} from "@/lib/tauri";
import { MermaidViewer } from "@/components/docs/MermaidViewer";
import type {
  ApiEndpoint,
  DatabaseTable,
  PackageInventoryItem,
} from "@/types/ipc";
import type {
  DiagramDirection,
  MermaidNodeRef,
  SelectedDiagramElement,
} from "@/types/diagram";

export interface SystemFlowViewProps {
  projectId?: number;
  theme?: "dark" | "light";
  direction?: DiagramDirection;
  onSelectDiagramElement?: (element: SelectedDiagramElement | null) => void;
  canvasContainerRef?: React.RefObject<HTMLDivElement | null>;
  onGeneratedCodeChange?: (code: string) => void;
}

type FlowSubTab = "layered" | "context" | "operational";

function sanitizeLabel(input: string): string {
  return input.replace(/"/g, "'").replace(/\r?\n/g, " ").trim();
}

export const SystemFlowView: React.FC<SystemFlowViewProps> = ({
  projectId,
  theme = "dark",
  direction = "TD",
  onSelectDiagramElement,
  canvasContainerRef,
  onGeneratedCodeChange,
}) => {
  const [subTab, setSubTab] = useState<FlowSubTab>("layered");
  const [loading, setLoading] = useState(false);
  const [endpoints, setEndpoints] = useState<ApiEndpoint[]>([]);
  const [tables, setTables] = useState<DatabaseTable[]>([]);
  const [packages, setPackages] = useState<PackageInventoryItem[]>([]);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      getApiEndpoints(projectId).catch(() => []),
      getDatabaseTables(projectId).catch(() => []),
      getPackageInventory(projectId).catch(() => []),
    ])
      .then(([ep, tbl, pkg]) => {
        if (cancelled) return;
        setEndpoints(ep);
        setTables(tbl);
        setPackages(pkg);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const { code, nodes } = useMemo(() => {
    const dir = direction;
    const nodeRefs: MermaidNodeRef[] = [];
    const lines: string[] = [`flowchart ${dir}`];

    if (subTab === "layered") {
      lines.push('  subgraph tier_ui["1. Presentation & Client"]');
      lines.push('    sf_client["Client / UI Surface"]');
      lines.push("  end");
      nodeRefs.push({
        id: "sf:client",
        mermaid_id: "sf_client",
        label: "Client / UI Surface",
        kind: "component",
        group: "Presentation",
      });

      lines.push('  subgraph tier_api["2. API & Application Handlers"]');
      const epList = endpoints.slice(0, 6);
      if (epList.length === 0) {
        lines.push('    sf_app["Application Core"]');
        nodeRefs.push({
          id: "sf:app",
          mermaid_id: "sf_app",
          label: "Application Core",
          kind: "module",
          group: "Application",
        });
      } else {
        epList.forEach((ep, idx) => {
          const mid = `sf_ep_${idx}`;
          const lbl = sanitizeLabel(`${ep.method} ${ep.route}`);
          lines.push(`    ${mid}["${lbl}"]`);
          nodeRefs.push({
            id: `endpoint:${ep.id}`,
            mermaid_id: mid,
            label: lbl,
            kind: "entry_point",
            group: "API Handlers",
            source_ref: {
              file_path: ep.file_path,
              start_line: ep.start_line,
              end_line: ep.end_line,
            },
          });
        });
      }
      lines.push("  end");

      lines.push('  subgraph tier_data["3. Persistence & Storage"]');
      const tblList = tables.slice(0, 6);
      if (tblList.length === 0) {
        lines.push('    sf_store[("Local State / Store")]');
        nodeRefs.push({
          id: "sf:store",
          mermaid_id: "sf_store",
          label: "Local State / Store",
          kind: "table",
          group: "Persistence",
        });
      } else {
        tblList.forEach((tbl, idx) => {
          const mid = `sf_tbl_${idx}`;
          const lbl = sanitizeLabel(tbl.name);
          lines.push(`    ${mid}[("${lbl}")]`);
          nodeRefs.push({
            id: `table:${tbl.name}:${idx}`,
            mermaid_id: mid,
            label: tbl.name,
            kind: "table",
            group: "Persistence",
            source_ref: {
              file_path: tbl.file_path,
              start_line: tbl.start_line,
              end_line: tbl.end_line,
            },
          });
        });
      }
      lines.push("  end");

      const directPkgs = packages.filter((p) => p.dep_type === "direct").slice(0, 5);
      if (directPkgs.length > 0) {
        lines.push('  subgraph tier_ext["4. External Packages"]');
        directPkgs.forEach((pkg, idx) => {
          const mid = `sf_pkg_${idx}`;
          const lbl = sanitizeLabel(`${pkg.name}${pkg.version ? ` (${pkg.version})` : ""}`);
          lines.push(`    ${mid}(["${lbl}"])`);
          nodeRefs.push({
            id: `pkg:${pkg.name}`,
            mermaid_id: mid,
            label: lbl,
            kind: "external",
            group: "External Packages",
            source_ref: {
              file_path: pkg.manifest_file,
              start_line: 1,
              end_line: 1,
            },
          });
        });
        lines.push("  end");
      }

      // Connect tiers through an explicit application bridge so tables/packages are not falsely wired to endpoints[0]
      const appTargets = nodeRefs.filter((n) => n.group === "API Handlers" || n.group === "Application");
      appTargets.forEach((target) => {
        lines.push(`  sf_client --> ${target.mermaid_id}`);
      });

      const storeTargets = nodeRefs.filter((n) => n.group === "Persistence");
      const extTargets = nodeRefs.filter((n) => n.group === "External Packages");
      let downstreamHub = "sf_app";
      if (endpoints.length > 0 && (storeTargets.length > 0 || extTargets.length > 0)) {
        downstreamHub = "sf_service_hub";
        lines.push('  sf_service_hub["Service & Domain Layer"]');
        appTargets.forEach((ep) => {
          lines.push(`  ${ep.mermaid_id} --> sf_service_hub`);
        });
      } else if (appTargets.length > 0) {
        downstreamHub = appTargets[0].mermaid_id;
      }

      storeTargets.forEach((st) => {
        lines.push(`  ${downstreamHub} --> ${st.mermaid_id}`);
      });
      extTargets.forEach((ext) => {
        lines.push(`  ${downstreamHub} -.-> ${ext.mermaid_id}`);
      });
    } else if (subTab === "context") {
      lines.push('  ctx_actor(["User / Client"])');
      lines.push('  ctx_system["Analyzed System Core"]');
      lines.push(`  ctx_api["HTTP Endpoints (${endpoints.length})"]`);
      lines.push(`  ctx_db[("Database Tables (${tables.length})")]`);
      lines.push(`  ctx_ext(["Declared Packages (${packages.length})"])`);

      lines.push('  ctx_actor -->|"Invokes"| ctx_api');
      lines.push('  ctx_api -->|"Routes to"| ctx_system');
      lines.push('  ctx_system -->|"Reads / Writes"| ctx_db');
      lines.push('  ctx_system -.->|"Depends on"| ctx_ext');

      nodeRefs.push(
        { id: "ctx:actor", mermaid_id: "ctx_actor", label: "User / Client", kind: "external" },
        { id: "ctx:api", mermaid_id: "ctx_api", label: `HTTP Endpoints (${endpoints.length})`, kind: "entry_point" },
        { id: "ctx:system", mermaid_id: "ctx_system", label: "Analyzed System Core", kind: "module" },
        { id: "ctx:db", mermaid_id: "ctx_db", label: `Database Tables (${tables.length})`, kind: "table" },
        { id: "ctx:ext", mermaid_id: "ctx_ext", label: `Declared Packages (${packages.length})`, kind: "external" }
      );
    } else {
      lines.push('  op_req(["1. Inbound Request"])');
      lines.push(`  op_route["2. Match Route (${endpoints[0] ? sanitizeLabel(endpoints[0].route) : "Entry Handler"})"]`);
      lines.push('  op_validate{"3. Validate & Authorize"}');
      lines.push(`  op_persist[("4. Query / Mutate (${tables[0] ? sanitizeLabel(tables[0].name) : "Database"})")]`);
      lines.push('  op_ok(["5. Structured Response"])');
      lines.push('  op_err["4xx / 5xx Error Handler"]');

      lines.push("  op_req --> op_route");
      lines.push("  op_route --> op_validate");
      lines.push('  op_validate -->|"Valid"| op_persist');
      lines.push("  op_persist --> op_ok");
      lines.push('  op_validate -->|"Invalid"| op_err');

      nodeRefs.push(
        { id: "op:req", mermaid_id: "op_req", label: "1. Inbound Request", kind: "external" },
        {
          id: "op:route",
          mermaid_id: "op_route",
          label: endpoints[0] ? `${endpoints[0].method} ${endpoints[0].route}` : "Entry Handler",
          kind: "entry_point",
          source_ref: endpoints[0]
            ? {
              file_path: endpoints[0].file_path,
              start_line: endpoints[0].start_line,
              end_line: endpoints[0].end_line,
            }
            : undefined,
        },
        {
          id: "op:persist",
          mermaid_id: "op_persist",
          label: tables[0] ? tables[0].name : "Database",
          kind: "table",
          source_ref: tables[0]
            ? {
              file_path: tables[0].file_path,
              start_line: tables[0].start_line,
              end_line: tables[0].end_line,
            }
            : undefined,
        }
      );
    }

    return { code: lines.join("\n"), nodes: nodeRefs };
  }, [subTab, direction, endpoints, tables, packages]);

  useEffect(() => {
    onGeneratedCodeChange?.(code);
  }, [code, onGeneratedCodeChange]);

  const handleNodeClick = (mermaidId: string) => {
    if (!onSelectDiagramElement) return;
    const match = nodes.find((n) => n.mermaid_id === mermaidId);
    if (match) {
      onSelectDiagramElement({ type: "node", node: match, connectedEdges: [] });
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-text-muted font-mono text-xs gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Synthesizing system flow diagram...</span>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-canvas">
      <div className="flex items-center justify-between px-3 py-1.5 bg-surface border-b border-border-default">
        <div className="flex items-center gap-1 font-mono text-xs">
          <button
            type="button"
            onClick={() => setSubTab("layered")}
            className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-[11px] transition-colors ${subTab === "layered"
              ? "bg-elevated border-border-strong text-text-primary font-semibold"
              : "border-transparent text-text-muted hover:text-text-primary"
              }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Layered Tiers</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("context")}
            className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-[11px] transition-colors ${subTab === "context"
              ? "bg-elevated border-border-strong text-text-primary font-semibold"
              : "border-transparent text-text-muted hover:text-text-primary"
              }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>System Context</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("operational")}
            className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-[11px] transition-colors ${subTab === "operational"
              ? "bg-elevated border-border-strong text-text-primary font-semibold"
              : "border-transparent text-text-muted hover:text-text-primary"
              }`}
          >
            <GitPullRequest className="w-3.5 h-3.5" />
            <span>Operational Flow</span>
          </button>
        </div>

        <span className="font-mono text-[11px] text-text-muted tabular-nums">
          {endpoints.length} endpoints · {tables.length} tables · {packages.length} packages
        </span>
      </div>

      <div className="flex-1 min-h-0 flex flex-col">
        <MermaidViewer
          code={code}
          title={
            subTab === "layered"
              ? "System Architecture: Layered Tiers"
              : subTab === "context"
                ? "System Context Diagram"
                : "Operational Request Flow"
          }
          theme={theme}
          heightClassName="flex-1 min-h-0"
          className="flex-1 min-h-0"
          knownNodeIds={nodes.map((n) => n.mermaid_id)}
          onNodeClick={handleNodeClick}
          canvasContainerRef={canvasContainerRef}
          enableWheelZoom
          chrome="studio"
          telemetryText={`${nodes.length} nodes`}
        />
      </div>
    </div>
  );
};
