/**
 * Every call from the UI to the Rust side goes through here. One typed wrapper per command in
 * src-tauri/src/commands; ipcContract.test.ts fails if the two drift apart. Outside the desktop app
 * reads return empty results instead of throwing, so tests and the browser preview still render.
 */
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen, UnlistenFn } from "@tauri-apps/api/event";
import type {
  ApiEndpoint,
  DatabaseTable,
  Finding,
  VulnScanStatus,
  ClassDetailResponse,
  FileContentDto,
  FileRecord,
  ListSymbolsFilter,
  OverviewDataDto,
  Project,
  ScanCompletePayload,
  ScanProgressPayload,
  SymbolDetail,
  SymbolDto,
  SymbolRecord,
  DocumentType,
  GeneratedDocument,
  DocumentRevision,
  DocumentExportResult,
  PackageInventoryItem,
  FileIntelligenceDto,
  ScanChanges,
  CircularDependencyCycle,
  DependencyOverview,
  GitRepoStatus,
  ImportEdge,
} from "@/types/ipc";
import type {
  DiagramDirection,
  DiagramType,
  MermaidDiagram,
} from "@/types/diagram";

// Safely detect if running inside Tauri webview
export const isTauri = () => {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
};

const DESKTOP_ONLY = "BuildBuddy must run inside the desktop app.";

export async function selectAndOpenProject(): Promise<Project | null> {
  if (!isTauri()) throw new Error(DESKTOP_ONLY);
  return await tauriInvoke<Project | null>("select_and_open_project");
}

export async function openProjectByPath(path: string): Promise<Project> {
  if (!isTauri()) throw new Error(DESKTOP_ONLY);
  return await tauriInvoke<Project>("open_project_by_path", { path });
}

export async function getRecentProjects(): Promise<Project[]> {
  if (!isTauri()) return [];
  return await tauriInvoke<Project[]>("get_recent_projects");
}

export async function removeProject(projectId: number): Promise<void> {
  if (!isTauri()) return;
  return await tauriInvoke<void>("remove_project", { projectId });
}

export async function setProjectSettings(projectId: number, settingsJson: string): Promise<void> {
  if (!isTauri()) return;
  return await tauriInvoke<void>("set_project_settings", { projectId, settingsJson });
}

export async function startScan(projectId: number): Promise<number> {
  if (!isTauri()) return 1;
  return await tauriInvoke<number>("start_scan", { projectId });
}

export async function cancelScan(): Promise<boolean> {
  if (!isTauri()) return true;
  return await tauriInvoke<boolean>("cancel_scan");
}

export async function getFiles(
  projectId: number,
  search?: string,
  extension?: string,
  status?: string,
): Promise<FileRecord[]> {
  if (!isTauri()) return [];
  return await tauriInvoke<FileRecord[]>("get_files", {
    projectId,
    search: search || null,
    extension: extension || null,
    status: status && status !== "all" ? status : null,
  });
}

export async function readFileContent(
  projectId: number,
  relativePath: string,
): Promise<FileContentDto> {
  if (!isTauri()) throw new Error(DESKTOP_ONLY);
  return await tauriInvoke<FileContentDto>("read_file_content", {
    projectId,
    relativePath,
  });
}

export async function watchProject(projectId: number): Promise<void> {
  if (!isTauri()) return;
  return await tauriInvoke<void>("watch_project", { projectId });
}

export async function unwatchProject(): Promise<void> {
  if (!isTauri()) return;
  return await tauriInvoke<void>("unwatch_project");
}

export async function onProjectChanged(
  callback: (payload: { project_id: number }) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return await tauriListen<{ project_id: number }>("project:changed", (event) => {
    callback(event.payload);
  });
}

export async function onScanProgress(
  callback: (payload: ScanProgressPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return await tauriListen<ScanProgressPayload>("scan:progress", (event) => {
    callback(event.payload);
  });
}

export async function onScanComplete(
  callback: (payload: ScanCompletePayload) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return await tauriListen<ScanCompletePayload>("scan:complete", (event) => {
    callback(event.payload);
  });
}

export async function getFileSymbols(fileId: number): Promise<SymbolDto[]> {
  if (!isTauri()) return [];
  return await tauriInvoke<SymbolDto[]>("get_file_symbols", { fileId });
}

export async function listSymbols(
  projectId: number,
  filter?: ListSymbolsFilter,
): Promise<SymbolRecord[]> {
  if (!isTauri()) return [];
  return await tauriInvoke<SymbolRecord[]>("list_symbols", {
    projectId,
    fileId: filter?.file_id ?? null,
    kind: filter?.kind ?? null,
    language: filter?.language ?? null,
    pathPrefix: filter?.path_prefix ?? null,
    isExported: filter?.is_exported ?? null,
    minComplexity: filter?.min_complexity ?? null,
    hasErrorHandling: filter?.has_error_handling ?? null,
    hasSideEffects: filter?.has_side_effects ?? null,
    ftsQuery: filter?.fts_query ?? null,
    sortBy: filter?.sort_by ?? null,
    sortDirection: filter?.sort_direction ?? null,
    limit: filter?.limit ?? null,
    offset: filter?.offset ?? null,
  });
}

export async function getSymbolDetail(symbolId: number): Promise<SymbolDetail | null> {
  if (!isTauri()) return null;
  return await tauriInvoke<SymbolDetail | null>("get_symbol_detail", { symbolId });
}

export async function getClassDetail(symbolId: number): Promise<ClassDetailResponse | null> {
  if (!isTauri()) return null;
  return await tauriInvoke<ClassDetailResponse | null>("get_class_detail", { symbolId });
}

export async function getOverviewData(projectId: number): Promise<OverviewDataDto> {
  if (!isTauri()) throw new Error(DESKTOP_ONLY);

  return await tauriInvoke<OverviewDataDto>("get_overview_data", { projectId });
}

export async function getApiEndpoints(projectId: number): Promise<ApiEndpoint[]> {
  if (!isTauri()) return [];
  return await tauriInvoke<ApiEndpoint[]>("get_api_endpoints", { projectId });
}
export async function getDatabaseTables(projectId: number): Promise<DatabaseTable[]> { if (!isTauri()) return []; return tauriInvoke<DatabaseTable[]>("get_database_tables", { projectId }); }
export async function getVulnerabilityScanStatus(projectId: number): Promise<VulnScanStatus | null> {
  if (!isTauri()) return null;
  return tauriInvoke<VulnScanStatus | null>("get_vulnerability_scan_status", { projectId });
}

export async function getFindings(projectId: number): Promise<Finding[]> {
  if (!isTauri()) return [];
  return tauriInvoke<Finding[]>("get_findings", { projectId });
}

/** Changes between the last two completed analyses; null until there are two. */
export async function getScanChanges(projectId: number): Promise<ScanChanges | null> {
  if (!isTauri()) return null;
  return tauriInvoke<ScanChanges | null>("get_scan_changes", { projectId });
}

export async function getDiagram(
  diagramType: DiagramType,
  projectId: number,
  direction?: DiagramDirection
): Promise<MermaidDiagram> {
  if (!isTauri()) {
    return {
      diagram_type: diagramType,
      title: `${diagramType} Diagram`,
      direction: direction ?? "TD",
      code: `${diagramType === "class_diagram" ? "classDiagram" : diagramType === "er_diagram" ? "erDiagram" : `flowchart ${direction ?? "TD"}`}`,
      nodes: [],
      edges: [],
      dropped_edges: [],
    };
  }
  return await tauriInvoke<MermaidDiagram>("get_diagram", {
    diagramType,
    projectId,
    direction,
  });
}

export async function getDocument(projectId: number, docType: DocumentType): Promise<GeneratedDocument> {
  if (!isTauri()) throw new Error(DESKTOP_ONLY);

  return await tauriInvoke<GeneratedDocument>("get_document", { projectId, docType });
}

export async function generateDocument(projectId: number, docType: DocumentType): Promise<GeneratedDocument> {
  if (!isTauri()) {
    return await getDocument(projectId, docType);
  }
  return await tauriInvoke<GeneratedDocument>("generate_document", { projectId, docType });
}

export async function saveDocumentSection(
  projectId: number,
  docType: DocumentType,
  sectionKey: string,
  content: string,
  title?: string
): Promise<void> {
  if (!isTauri()) return;
  await tauriInvoke("save_document_section", { projectId, docType, sectionKey, content, title: title ?? null });
}

export async function listDocumentRevisions(
  projectId: number,
  docType: DocumentType
): Promise<DocumentRevision[]> {
  if (!isTauri()) return [];
  return await tauriInvoke<DocumentRevision[]>("list_document_revisions", { projectId, docType });
}

export async function exportDocument(
  projectId: number,
  docType: DocumentType,
  format: "markdown" | "html",
  targetPath: string
): Promise<DocumentExportResult> {
  if (!isTauri()) return { success: true, path: targetPath };
  return await tauriInvoke<DocumentExportResult>("export_document", {
    projectId,
    docType,
    format,
    targetPath,
  });
}

export async function getDependenciesOverview(projectId: number): Promise<DependencyOverview> {
  if (!isTauri()) throw new Error(DESKTOP_ONLY);
  return await tauriInvoke<DependencyOverview>("get_dependencies_overview", { projectId });
}

export async function getImportEdges(projectId: number): Promise<ImportEdge[]> {
  if (!isTauri()) throw new Error(DESKTOP_ONLY);
  return await tauriInvoke<ImportEdge[]>("get_import_edges", { projectId });
}

export async function getCircularDependencies(projectId: number): Promise<CircularDependencyCycle[]> {
  if (!isTauri()) throw new Error(DESKTOP_ONLY);
  return await tauriInvoke<CircularDependencyCycle[]>("get_circular_dependencies", { projectId });
}

export async function getGitStatus(projectId: number): Promise<GitRepoStatus> {
  if (!isTauri()) throw new Error(DESKTOP_ONLY);
  return await tauriInvoke<GitRepoStatus>("get_git_status", { projectId });
}

export async function getPackageInventory(projectId: number): Promise<PackageInventoryItem[]> {
  if (!isTauri()) return [];
  return await tauriInvoke<PackageInventoryItem[]>("get_package_inventory", { projectId });
}

export async function exportDiagramFile(
  targetPath: string,
  projectId: number,
  content: string
): Promise<string> {
  if (!isTauri()) throw new Error(DESKTOP_ONLY);
  return await tauriInvoke<string>("export_diagram_file", {
    targetPath,
    projectId,
    content,
  });
}

export async function getFileIntelligence(projectId: number, filePath: string): Promise<FileIntelligenceDto | null> {
  if (!isTauri()) return null;
  return await tauriInvoke<FileIntelligenceDto | null>("get_file_intelligence", { projectId, filePath });
}
