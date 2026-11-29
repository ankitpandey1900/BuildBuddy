export type DiagramType =
  | "file_dependency"
  | "module_dependency"
  | "architecture_overview"
  | "class_diagram"
  | "call_graph"
  | "er_diagram";

export type ArchitectureTabType = "system_flow" | DiagramType;

export type DiagramDirection = "TD" | "LR";

export type DiagramConfidence = "confirmed" | "static" | "inferred" | "unknown";

export interface SourceRef {
  file_path: string;
  start_line: number;
  end_line: number;
}

export interface MermaidNodeRef {
  id: string;
  mermaid_id: string;
  label: string;
  kind: string;
  group?: string;
  source_ref?: SourceRef;
}

export interface MermaidEdgeRef {
  id: string;
  from: string;
  to: string;
  relationship: string;
  confidence: DiagramConfidence;
  evidence_id: number;
  evidence_key: string;
  label?: string;
}

export interface DroppedEdge {
  from: string;
  to: string;
  relationship: string;
  reason: string;
}

export interface MermaidDiagram {
  diagram_type: DiagramType;
  title: string;
  direction: DiagramDirection;
  code: string;
  nodes: MermaidNodeRef[];
  edges: MermaidEdgeRef[];
  dropped_edges: DroppedEdge[];
}

export type SelectedDiagramElement =
  | {
      type: "node";
      node: MermaidNodeRef;
      connectedEdges?: MermaidEdgeRef[];
    }
  | {
      type: "edge";
      edge: MermaidEdgeRef;
      fromNode?: MermaidNodeRef;
      toNode?: MermaidNodeRef;
    };
