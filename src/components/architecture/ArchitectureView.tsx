import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Filter,
  FolderOpen,
  ListTree,
  Loader2,
  Play,
  RefreshCw,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { SearchInput } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Checkbox } from "@/components/ui/Checkbox";
import { MermaidViewer } from "@/components/docs/MermaidViewer";
import { SystemFlowView } from "./SystemFlowView";
import { exportDiagramFile, getDiagram, isTauri } from "@/lib/tauri";
import { downloadFile, serializeToPng, serializeToSvg } from "@/diagram/export/image";
import { validateExportPath } from "@/types/export";
import type {
  ArchitectureTabType,
  DiagramConfidence,
  DiagramDirection,
  DiagramType,
  MermaidDiagram,
  MermaidEdgeRef,
  MermaidNodeRef,
  SelectedDiagramElement,
} from "@/types/diagram";

export interface ArchitectureViewProps {
  defaultDiagramType?: ArchitectureTabType;
  projectId?: number;
  projectRootPath?: string | null;
  theme?: "dark" | "light";
  onSelectDiagramElement?: (element: SelectedDiagramElement | null) => void;
  onRunPipeline?: () => void;
  onTriggerScan?: () => void;
  lastAnalysisRunId?: number | null;
  onNavigateToSource?: (filePath: string, line: number) => void;
  initialDiagram?: MermaidDiagram;
}

const DIAGRAM_TYPE_LABELS: { value: ArchitectureTabType; label: string }[] = [
  { value: "system_flow", label: "System Flow & Layers" },
  { value: "architecture_overview", label: "Architecture Overview" },
  { value: "module_dependency", label: "Module Dependency" },
  { value: "file_dependency", label: "File Dependency" },
  { value: "call_graph", label: "Call Graph" },
  { value: "class_diagram", label: "UML Class Diagram" },
  { value: "er_diagram", label: "Database ER Diagram" },
];

const ALL_CONFIDENCES: DiagramConfidence[] = [
  "confirmed",
  "static",
  "inferred",
  "unknown",
];

function isBackedDiagramType(t: ArchitectureTabType): t is DiagramType {
  return t !== "system_flow";
}

export const ArchitectureView: React.FC<ArchitectureViewProps> = ({
  defaultDiagramType = "system_flow",
  projectId,
  projectRootPath,
  theme = "dark",
  onSelectDiagramElement,
  onRunPipeline,
  onTriggerScan,
  lastAnalysisRunId,
  onNavigateToSource,
  initialDiagram,
}) => {
  const [diagramType, setDiagramType] = useState<ArchitectureTabType>(defaultDiagramType);
  const [direction, setDirection] = useState<DiagramDirection>("TD");
  const [diagram, setDiagram] = useState<MermaidDiagram | null>(initialDiagram ?? null);
  const [systemFlowCode, setSystemFlowCode] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState<boolean>(false);
  const [showProvenancePanel, setShowProvenancePanel] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [confidenceFilters, setConfidenceFilters] = useState<Set<DiagramConfidence>>(
    () => new Set(ALL_CONFIDENCES)
  );

  const canvasContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDiagramType(defaultDiagramType);
  }, [defaultDiagramType]);

  const fetchDiagram = useCallback(async () => {
    if (!projectId || !isBackedDiagramType(diagramType)) {
      return;
    }
    setLoading(true);
    setError(null);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    onSelectDiagramElement?.(null);

    try {
      const result = await getDiagram(diagramType, projectId, direction);
      setDiagram(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, diagramType, direction, onSelectDiagramElement]);

  useEffect(() => {
    if (initialDiagram && isBackedDiagramType(diagramType) && initialDiagram.diagram_type === diagramType) {
      setDiagram(initialDiagram);
      return;
    }
    if (isBackedDiagramType(diagramType)) {
      fetchDiagram();
    } else {
      setError(null);
      setLoading(false);
    }
  }, [diagramType, direction, projectId, lastAnalysisRunId, fetchDiagram, initialDiagram]);

  const filteredNodes = useMemo(() => {
    const nodes = diagram?.nodes ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter(
      (n) =>
        n.label.toLowerCase().includes(q) ||
        n.id.toLowerCase().includes(q) ||
        n.kind.toLowerCase().includes(q)
    );
  }, [diagram, searchQuery]);

  const filteredEdges = useMemo(() => {
    const edges = diagram?.edges ?? [];
    const q = searchQuery.trim().toLowerCase();
    return edges.filter((e) => {
      if (!confidenceFilters.has(e.confidence)) return false;
      if (!q) return true;
      return (
        e.from.toLowerCase().includes(q) ||
        e.to.toLowerCase().includes(q) ||
        e.relationship.toLowerCase().includes(q) ||
        (e.label?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [diagram, confidenceFilters, searchQuery]);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId || !diagram) return null;
    return diagram.nodes.find((n) => n.id === selectedNodeId) ?? null;
  }, [selectedNodeId, diagram]);

  const selectedEdge = useMemo(() => {
    if (!selectedEdgeId || !diagram) return null;
    return diagram.edges.find((e) => e.id === selectedEdgeId) ?? null;
  }, [selectedEdgeId, diagram]);

  const selectedNodeMermaidId = selectedNode?.mermaid_id ?? null;

  const selectNode = useCallback(
    (node: MermaidNodeRef) => {
      setSelectedNodeId(node.id);
      setSelectedEdgeId(null);
      const connectedEdges = (diagram?.edges ?? []).filter(
        (e) => e.from === node.id || e.to === node.id
      );
      onSelectDiagramElement?.({
        type: "node",
        node,
        connectedEdges,
      });
    },
    [diagram, onSelectDiagramElement]
  );

  const selectEdge = useCallback(
    (edge: MermaidEdgeRef) => {
      setSelectedEdgeId(edge.id);
      setSelectedNodeId(null);
      const fromNode = diagram?.nodes.find((n) => n.id === edge.from);
      const toNode = diagram?.nodes.find((n) => n.id === edge.to);
      onSelectDiagramElement?.({
        type: "edge",
        edge,
        fromNode,
        toNode,
      });
    },
    [diagram, onSelectDiagramElement]
  );

  const handleMermaidNodeClick = useCallback(
    (mermaidId: string) => {
      if (!diagram) return;
      const match = diagram.nodes.find((n) => n.mermaid_id === mermaidId);
      if (match) {
        selectNode(match);
      }
    },
    [diagram, selectNode]
  );

  const toggleConfidence = (conf: DiagramConfidence) => {
    setConfidenceFilters((prev) => {
      const next = new Set(prev);
      if (next.has(conf)) {
        next.delete(conf);
      } else {
        next.add(conf);
      }
      return next;
    });
  };

  const saveDiagramText = async (
    format: "mmd" | "svg",
    filterName: string,
    mimeType: string,
    content: string
  ) => {
    const filenameBase = `buildbuddy-${diagramType}`;
    if (isTauri() && projectId) {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const targetPath = await save({
        defaultPath: `${filenameBase}.${format}`,
        filters: [{ name: filterName, extensions: [format] }],
      });
      if (!targetPath) return;
      const dialogCheck = validateExportPath(targetPath, projectRootPath);
      if (!dialogCheck.valid) {
        setExportNotice(dialogCheck.error || "Invalid export path");
        return;
      }
      const savedPath = await exportDiagramFile(targetPath, projectId, content);
      setExportNotice(`Exported ${savedPath}`);
      return;
    }
    downloadFile(content, `${filenameBase}.${format}`, mimeType);
    setExportNotice(`Exported ${filenameBase}.${format}`);
  };

  const handleExport = async (format: "mmd" | "svg" | "png") => {
    setExportNotice(null);
    const activeCode = isBackedDiagramType(diagramType)
      ? diagram?.code ?? ""
      : systemFlowCode;
    const filenameBase = `buildbuddy-${diagramType}`;

    try {
      const candidatePath = `${filenameBase}.${format}`;
      const pathValidation = validateExportPath(candidatePath, projectRootPath);
      if (!pathValidation.valid) {
        setExportNotice(pathValidation.error || "Invalid export path");
        return;
      }

      if (format === "mmd") {
        await saveDiagramText("mmd", "Mermaid Diagram", "text/plain", activeCode);
        return;
      }

      const container = canvasContainerRef.current;
      if (!container) {
        setExportNotice("Diagram canvas is not ready to export");
        return;
      }

      if (format === "svg") {
        const svgContent = serializeToSvg(container, { theme, projectRootPath });
        await saveDiagramText("svg", "SVG Vector Image", "image/svg+xml", svgContent);
      } else {
        const pngDataUrl = await serializeToPng(container, { theme, scale: 2, projectRootPath });
        downloadFile(pngDataUrl, `${filenameBase}.png`, "image/png");
        setExportNotice(`Exported ${filenameBase}.png`);
      }
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : "Export failed");
    }
  };

  if (!projectId) {
    return (
      <div
        data-testid="architecture-screen"
        className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-canvas"
      >
        <FolderOpen className="w-8 h-8 text-text-muted mb-3" />
        <h2 className="text-subheading font-semibold text-text-primary mb-1">
          No project open
        </h2>
        <p className="text-body text-text-secondary max-w-sm">
          Open a project folder to inspect static architecture, dependencies, call graphs, classes, and database ER diagrams.
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="architecture-screen"
      className="flex-1 flex flex-col min-w-0 min-h-0 bg-canvas overflow-hidden"
    >
      {/* Workbench Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 bg-canvas border-b border-border-subtle">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="w-52">
            <Select
              size="sm"
              aria-label="Diagram Type"
              value={diagramType}
              onChange={(e) => setDiagramType(e.target.value as ArchitectureTabType)}
              className=""
            >
              {DIAGRAM_TYPE_LABELS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          </div>

          <div
            className="flex items-center h-7 bg-elevated rounded-md p-0.5 text-meta"
            role="group"
            aria-label="Diagram Direction"
          >
            {(["TD", "LR"] as DiagramDirection[]).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setDirection(dir)}
                className={`h-6 px-2.5 rounded-[6px] font-medium transition-colors ${direction === dir
                  ? "bg-surface dark:bg-white/[0.16] text-text-primary shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)]"
                  : "text-text-secondary hover:text-text-primary"
                  }`}
                title={dir === "TD" ? "Top to Bottom layout" : "Left to Right layout"}
              >
                {dir}
              </button>
            ))}
          </div>

          {isBackedDiagramType(diagramType) && (
            <>
              <button
                type="button"
                aria-label="Toggle diagram filters"
                onClick={() => setShowFilters((s) => !s)}
                className={`flex items-center gap-1.5 h-7 px-2.5 rounded-md text-meta font-medium transition-colors ${showFilters
                  ? "bg-accent-subtle text-accent-text"
                  : "text-text-secondary hover:text-text-primary hover:bg-hover"
                  }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>Filter</span>
              </button>

              <button
                type="button"
                aria-label="Toggle provenance panel"
                onClick={() => setShowProvenancePanel((s) => !s)}
                className={`flex items-center gap-1.5 h-7 px-2.5 rounded-md text-meta font-medium transition-colors ${showProvenancePanel
                  ? "bg-accent-subtle text-accent-text"
                  : "text-text-secondary hover:text-text-primary hover:bg-hover"
                  }`}
              >
                <ListTree className="w-3.5 h-3.5" />
                <span>
                  Sources ({diagram?.nodes.length ?? 0} / {filteredEdges.length})
                </span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap text-meta">
          {diagram && diagram.dropped_edges.length > 0 && (
            <span
              className="inline-flex items-center gap-1 text-text-muted"
              title="Edges excluded because no verified source_evidence record exists"
            >
              <AlertTriangle className="w-3 h-3 text-status-warning-text" />
              <span>{diagram.dropped_edges.length} dropped</span>
            </span>
          )}

          <div className="flex items-center gap-0.5 h-7 rounded-md bg-elevated px-1">
            <Download className="w-3.5 h-3.5 text-text-muted mx-1" aria-hidden="true" />
            {(["mmd", "svg", "png"] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => handleExport(fmt)}
                className="h-6 px-2 rounded-[6px] font-medium uppercase text-text-secondary hover:text-text-primary hover:bg-surface dark:hover:bg-white/10"
                title={`Export diagram as .${fmt}`}
              >
                {fmt}
              </button>
            ))}
          </div>

          {isBackedDiagramType(diagramType) && (
            <button
              type="button"
              onClick={fetchDiagram}
              className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-text-secondary hover:text-text-primary hover:bg-hover font-medium"
              title="Refresh diagram from SQLite"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Filter Bar */}
      {showFilters && isBackedDiagramType(diagramType) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2 bg-canvas border-b border-border-subtle text-meta">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-text-muted">
              Show evidence
            </span>
            {ALL_CONFIDENCES.map((conf) => (
              <label key={conf} className="inline-flex items-center gap-1.5 cursor-pointer">
                <Checkbox
                  checked={confidenceFilters.has(conf)}
                  onChange={() => toggleConfidence(conf)}
                />
                <Badge variant={conf} size="sm">
                  {conf}
                </Badge>
              </label>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="w-56">
              <SearchInput
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onClear={() => setSearchQuery("")}
                placeholder="Filter nodes and edges"
              />
            </div>
            <button
              type="button"
              aria-label="Close filter panel"
              onClick={() => setShowFilters(false)}
              className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-hover"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {exportNotice && (
        <div className="px-5 py-2 bg-accent-subtle text-meta text-text-primary flex items-center justify-between">
          <span>{exportNotice}</span>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="text-text-muted hover:text-text-primary"
          >
            Dismiss
          </button>
        </div>
      )}

      {isBackedDiagramType(diagramType) && (selectedNode || selectedEdge) && (
        <div
          data-testid="selected-diagram-bar"
          className="px-5 py-2 bg-canvas border-b border-border-subtle flex flex-wrap items-center justify-between gap-2 text-meta"
        >
          {selectedNode ? (
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="text-text-muted">Selected:</span>
              <span className="font-semibold text-text-primary truncate">{selectedNode.label}</span>
              <Badge variant="neutral" size="sm">
                {selectedNode.kind}
              </Badge>
              <span className="text-text-muted tabular-nums">
                {
                  (diagram?.edges ?? []).filter(
                    (e) => e.from === selectedNode.id || e.to === selectedNode.id
                  ).length
                }{" "}
                edges
              </span>
              {selectedNode.source_ref && (
                <span className="text-text-muted truncate max-w-xs">
                  {selectedNode.source_ref.file_path}:{selectedNode.source_ref.start_line}
                </span>
              )}
            </div>
          ) : selectedEdge ? (
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="text-text-muted">Edge:</span>
              <span className="font-semibold text-text-primary truncate">
                {selectedEdge.from} → {selectedEdge.to}
              </span>
              <Badge variant={selectedEdge.confidence} size="sm" dot>
                {selectedEdge.confidence}
              </Badge>
              <span className="text-text-muted truncate">{selectedEdge.evidence_key}</span>
            </div>
          ) : null}

          <div className="flex items-center gap-2 shrink-0">
            {selectedNode?.source_ref && onNavigateToSource && (
              <button
                type="button"
                aria-label="Open selected node source"
                onClick={() =>
                  onNavigateToSource(
                    selectedNode.source_ref!.file_path,
                    selectedNode.source_ref!.start_line
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-elevated border border-border-default text-text-primary hover:bg-hover transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open source</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Clear diagram selection"
              onClick={() => {
                setSelectedNodeId(null);
                setSelectedEdgeId(null);
                onSelectDiagramElement?.(null);
              }}
              className="p-1 rounded text-text-muted hover:text-text-primary hover:bg-hover"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      {diagramType === "system_flow" ? (
        <SystemFlowView
          projectId={projectId}
          theme={theme}
          direction={direction}
          onSelectDiagramElement={onSelectDiagramElement}
          canvasContainerRef={canvasContainerRef}
          onGeneratedCodeChange={setSystemFlowCode}
        />
      ) : loading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-text-muted text-body">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>Building the diagram…</span>
        </div>
      ) : error ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
          <AlertTriangle className="w-6 h-6 text-status-danger-text" />
          <div className="text-body text-status-danger-text max-w-md">{error}</div>
          <Button variant="secondary" size="sm" onClick={fetchDiagram}>
            Retry
          </Button>
        </div>
      ) : !diagram || diagram.nodes.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-3">
          <p className="text-body text-text-secondary max-w-md">
            No analyzed data available for {diagramType.replace(/_/g, " ")}. Run analysis to populate the workspace index.
          </p>
          {(onRunPipeline || onTriggerScan) && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onRunPipeline ?? onTriggerScan}
            >
              <Play className="w-3.5 h-3.5 mr-1.5" />
              Run analysis
            </Button>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="flex-1 min-w-0 flex flex-col">
            <MermaidViewer
              code={diagram.code}
              title={diagram.title}
              theme={theme}
              heightClassName="flex-1 min-h-0"
              className="flex-1 min-h-0"
              knownNodeIds={diagram.nodes.map((n) => n.mermaid_id)}
              selectedNodeMermaidId={selectedNodeMermaidId}
              onNodeClick={handleMermaidNodeClick}
              canvasContainerRef={canvasContainerRef}
              enableWheelZoom
              chrome="studio"
              telemetryText={`${diagram.nodes.length} nodes · ${filteredEdges.length} edges`}
            />
          </div>

          {showProvenancePanel && (
            <aside
              data-testid="diagram-provenance-panel"
              className="w-80 border-l border-border-subtle bg-canvas flex flex-col overflow-hidden text-meta"
            >
              <div className="px-4 py-3 flex items-center justify-between">
                <span className="text-subheading font-semibold text-text-primary">
                  Sources
                </span>
                <button
                  type="button"
                  onClick={() => setShowProvenancePanel(false)}
                  className="text-text-muted hover:text-text-primary"
                  aria-label="Close provenance panel"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-5">
                <div>
                  <div className="px-1 font-semibold text-text-secondary mb-1.5">
                    Nodes ({filteredNodes.length})
                  </div>
                  <div className="space-y-1">
                    {filteredNodes.map((node) => (
                      <div
                        key={node.id}
                        className={`px-2.5 py-2 rounded-md transition-colors ${selectedNodeId === node.id
                          ? "bg-accent-subtle"
                          : "bg-surface hover:bg-hover"
                          }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => selectNode(node)}
                            className="text-left font-medium text-text-primary truncate hover:text-accent-text"
                          >
                            {node.label}
                          </button>
                          <Badge variant="neutral" size="sm">
                            {node.kind}
                          </Badge>
                        </div>
                        {node.source_ref && (
                          <div className="flex items-center justify-between mt-1 font-mono text-text-muted">
                            <span className="truncate">
                              {node.source_ref.file_path}:{node.source_ref.start_line}
                            </span>
                            {onNavigateToSource && (
                              <button
                                type="button"
                                aria-label="Open node source location"
                                onClick={() =>
                                  onNavigateToSource(
                                    node.source_ref!.file_path,
                                    node.source_ref!.start_line
                                  )
                                }
                                className="text-text-secondary hover:text-text-primary flex items-center gap-0.5 shrink-0 ml-1 transition-colors"
                              >
                                <ExternalLink className="w-2.5 h-2.5" />
                                <span>Source</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="px-1 font-semibold text-text-secondary mb-1.5">
                    Edges ({filteredEdges.length})
                  </div>
                  <div className="space-y-1">
                    {filteredEdges.map((edge) => (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => selectEdge(edge)}
                        className={`w-full text-left px-2.5 py-2 rounded-md transition-colors ${selectedEdgeId === edge.id
                          ? "bg-accent-subtle"
                          : "bg-surface hover:bg-hover"
                          }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-medium text-text-primary truncate">
                            {edge.relationship}
                          </span>
                          <Badge variant={edge.confidence} size="sm">
                            {edge.confidence}
                          </Badge>
                        </div>
                        <div className="font-mono text-text-muted truncate mt-0.5">
                          {edge.from} → {edge.to}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
};
