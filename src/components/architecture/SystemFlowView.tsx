import React, { useState, useEffect, useMemo } from "react";
import { countLabel } from "@/lib/utils";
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
    const lines: string[] = [`flowchart ${direction}`];
    const nodeRefs: MermaidNodeRef[] = [];
    const directPkgs = packages.filter((p) => p.dep_type === "direct");
    // Tables that at least one route reads or writes; only these get an arrow from the routes box.
    const touchedTables = new Set(endpoints.flatMap((ep) => ep.affected_models ?? []));

    /** One box per tier: a count and a few names, so the diagram stays small on any project. */
    const summary = (title: string, names: string[], shown = 4) => {
      const head = names.slice(0, shown).map(sanitizeLabel);
      const more = names.length - head.length;
      return [`${title} (${names.length})`, ...head, ...(more > 0 ? [`+${more} more`] : [])].join("<br/>");
    };
    const single = <T,>(list: T[]) => (list.length === 1 ? list[0] : undefined);

    if (subTab === "layered" || subTab === "context") {
      const compact = subTab === "context";
      const routeNames = endpoints.map((ep) => `${ep.method} ${ep.route}`);
      const tableNames = tables.map((t) => t.name);
      const pkgNames = directPkgs.map((p) => p.name);

      if (endpoints.length > 0) {
        lines.push('  sf_clients(["HTTP clients"])');
        lines.push(`  sf_routes["${compact ? `HTTP routes (${endpoints.length})` : summary("HTTP routes", routeNames)}"]`);
        lines.push('  sf_clients --> sf_routes');
        const ep = single(endpoints);
        nodeRefs.push(
          { id: "sf:clients", mermaid_id: "sf_clients", label: "HTTP clients", kind: "external" },
          {
            id: "sf:routes",
            mermaid_id: "sf_routes",
            label: `HTTP routes (${endpoints.length})`,
            kind: "entry_point",
            source_ref: ep ? { file_path: ep.file_path, start_line: ep.start_line, end_line: ep.end_line } : undefined,
          }
        );
      } else {
        lines.push('  sf_routes["Application code<br/>(no HTTP routes detected)"]');
        nodeRefs.push({ id: "sf:routes", mermaid_id: "sf_routes", label: "Application code", kind: "module" });
      }

      if (tables.length > 0) {
        lines.push(`  sf_tables[("${compact ? `Tables (${tables.length})` : summary("Tables", tableNames)}")]`);
        const linked = tables.some((t) => touchedTables.has(t.name));
        lines.push(linked ? '  sf_routes -->|"reads / writes"| sf_tables' : "  sf_routes ~~~ sf_tables");
        const tbl = single(tables);
        nodeRefs.push({
          id: "sf:tables",
          mermaid_id: "sf_tables",
          label: `Tables (${tables.length})`,
          kind: "table",
          source_ref: tbl ? { file_path: tbl.file_path, start_line: tbl.start_line, end_line: tbl.end_line } : undefined,
        });
      }

      if (directPkgs.length > 0) {
        lines.push(`  sf_pkgs("${compact ? `Packages (${directPkgs.length})` : summary("Direct packages", pkgNames, 5)}")`);
        lines.push('  sf_routes -.->|"imports"| sf_pkgs');
        nodeRefs.push({ id: "sf:pkgs", mermaid_id: "sf_pkgs", label: `Direct packages (${directPkgs.length})`, kind: "external" });
      }
    } else {
      // Request flow: each detected route, the file that declares it, and the tables it touches.
      const shown = endpoints.slice(0, 6);
      if (shown.length === 0) {
        lines.push('  op_none["No HTTP routes detected"]');
      }
      const fileIds = new Map<string, string>();
      const tableIds = new Map<string, string>();
      const drawn = new Set<string>();
      shown.forEach((ep, idx) => {
        const rid = `op_r${idx}`;
        lines.push(`  ${rid}(["${sanitizeLabel(`${ep.method} ${ep.route}`)}"])`);
        nodeRefs.push({
          id: `endpoint:${ep.id}`,
          mermaid_id: rid,
          label: `${ep.method} ${ep.route}`,
          kind: "entry_point",
          source_ref: { file_path: ep.file_path, start_line: ep.start_line, end_line: ep.end_line },
        });
        let fid = fileIds.get(ep.file_path);
        if (!fid) {
          fid = `op_f${fileIds.size}`;
          fileIds.set(ep.file_path, fid);
          lines.push(`  ${fid}["${sanitizeLabel(ep.file_path.split(/[\\/]/).pop() ?? ep.file_path)}"]`);
          nodeRefs.push({ id: `file:${ep.file_path}`, mermaid_id: fid, label: ep.file_path, kind: "module", source_ref: { file_path: ep.file_path, start_line: 1, end_line: 1 } });
        }
        lines.push(`  ${rid} --> ${fid}`);
        for (const model of ep.affected_models ?? []) {
          let tid = tableIds.get(model);
          if (!tid) {
            tid = `op_t${tableIds.size}`;
            tableIds.set(model, tid);
            lines.push(`  ${tid}[("${sanitizeLabel(model)}")]`);
            nodeRefs.push({ id: `table:${model}`, mermaid_id: tid, label: model, kind: "table" });
          }
          if (!drawn.has(`${fid}>${tid}`)) {
            drawn.add(`${fid}>${tid}`);
            lines.push(`  ${fid} --> ${tid}`);
          }
        }
      });
      if (endpoints.length > shown.length) {
        lines.push(`  op_more["+${endpoints.length - shown.length} more routes in the APIs view"]`);
      }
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
      <div className="flex-1 flex items-center justify-center text-text-muted text-body gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Synthesizing system flow diagram...</span>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-canvas">
      <div className="flex items-center justify-between px-5 py-2 bg-canvas border-b border-border-subtle">
        <div className="flex items-center gap-0.5 h-7 p-0.5 rounded-md bg-elevated text-meta">
          <button
            type="button"
            onClick={() => setSubTab("layered")}
            className={`flex items-center gap-1.5 h-6 px-2.5 rounded-[6px] font-medium transition-colors ${subTab === "layered"
              ? "bg-surface dark:bg-white/[0.16] text-text-primary shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)]"
              : "text-text-secondary hover:text-text-primary"
              }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Layered Tiers</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("context")}
            className={`flex items-center gap-1.5 h-6 px-2.5 rounded-[6px] font-medium transition-colors ${subTab === "context"
              ? "bg-surface dark:bg-white/[0.16] text-text-primary shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)]"
              : "text-text-secondary hover:text-text-primary"
              }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>System Context</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("operational")}
            className={`flex items-center gap-1.5 h-6 px-2.5 rounded-[6px] font-medium transition-colors ${subTab === "operational"
              ? "bg-surface dark:bg-white/[0.16] text-text-primary shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)]"
              : "text-text-secondary hover:text-text-primary"
              }`}
          >
            <GitPullRequest className="w-3.5 h-3.5" />
            <span>Operational Flow</span>
          </button>
        </div>

        <span className="text-meta text-text-muted tabular-nums">
          {countLabel(endpoints.length, "endpoint")} · {countLabel(tables.length, "table")} · {countLabel(packages.length, "package")}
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
