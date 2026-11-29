import { useState, useEffect, useCallback, useRef } from "react";
import type { FileContentDto, FileRecord, Project, ScanCompletePayload, ScanProgressPayload, SymbolRecord } from "@/types/ipc";
import {
  cancelScan,
  getFiles,
  getRecentProjects,
  onScanComplete,
  onScanProgress,
  openProjectByPath,
  readFileContent,
  removeProject,
  selectAndOpenProject,
  setProjectSettings,
  startScan,
} from "@/lib/tauri";

export function useProjectState() {
  const [currentProject, setCurrentProject] = useState<Project | null>(null);
  const [recentProjects, setRecentProjects] = useState<Project[]>([]);
  const [recentError, setRecentError] = useState<string | null>(null);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [selectedFile, setSelectedFile] = useState<FileRecord | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState<SymbolRecord | null>(null);
  const [targetLine, setTargetLine] = useState<number | null>(null);
  const [fileContent, setFileContent] = useState<FileContentDto | null>(null);
  const [isLoadingContent, setIsLoadingContent] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgressPayload | null>(null);
  const [scanSummary, setScanSummary] = useState<ScanCompletePayload | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [languageFilter, setLanguageFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const latestRef = useRef({ currentProject, searchQuery, languageFilter, statusFilter });
  latestRef.current = { currentProject, searchQuery, languageFilter, statusFilter };

  const refreshRecent = useCallback(async () => {
    try {
      const recents = await getRecentProjects();
      setRecentProjects(recents);
    } catch (e) {
      console.error("Failed to load recent projects", e);
    }
  }, []);

  const refreshFiles = useCallback(async (projectId: number, search?: string, ext?: string, status?: string) => {
    try {
      const records = await getFiles(projectId, search, ext, status);
      setFiles(records);
    } catch (e) {
      console.error("Failed to fetch files", e);
    }
  }, []);

  const openFolder = useCallback(async () => {
    try {
      const proj = await selectAndOpenProject();
      if (proj) {
        setCurrentProject(proj);
        setSelectedFile(null);
        setSelectedSymbol(null);
        setTargetLine(null);
        setFileContent(null);
        setFiles([]);
        setSearchQuery("");
        setLanguageFilter("all");
        setStatusFilter("all");
        setScanProgress(null);
        setScanSummary(null);
        await refreshRecent();
        // Automatically start initial scan
        setIsScanning(true);
        try {
          await startScan(proj.id);
        } catch (scanErr) {
          console.error("Failed to start scan", scanErr);
          setIsScanning(false);
        }
      }
    } catch (e) {
      console.error("Failed to open project folder", e);
      setIsScanning(false);
    }
  }, [refreshRecent]);

  const reopenProject = useCallback(async (path: string) => {
    try {
      const proj = await openProjectByPath(path);
      setCurrentProject(proj);
      setSelectedFile(null);
      setSelectedSymbol(null);
      setTargetLine(null);
      setFileContent(null);
      setSearchQuery("");
      setLanguageFilter("all");
      setStatusFilter("all");
      setScanProgress(null);
      setScanSummary(null);
      await refreshRecent();
      await refreshFiles(proj.id);
      setIsScanning(true);
      try {
        await startScan(proj.id);
      } catch (scanErr) {
        console.error("Failed to start scan", scanErr);
        setIsScanning(false);
      }
    } catch (e) {
      console.error("Failed to reopen project", e);
      setIsScanning(false);
    }
  }, [refreshRecent, refreshFiles]);

  const removeRecentProject = useCallback(async (projectId: number) => {
    setRecentError(null);
    try {
      await removeProject(projectId);
      setRecentProjects((prev) => prev.filter((p) => p.id !== projectId));
      if (latestRef.current.currentProject?.id === projectId) {
        setCurrentProject(null);
        setFiles([]);
        setSelectedFile(null);
        setSelectedSymbol(null);
        setTargetLine(null);
        setFileContent(null);
        setIsScanning(false);
        setScanProgress(null);
        setScanSummary(null);
        setSearchQuery("");
        setLanguageFilter("all");
        setStatusFilter("all");
      }
    } catch (e) {
      console.error("Failed to remove recent project", e);
      setRecentError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const triggerScan = useCallback(async () => {
    if (!currentProject) return;
    setIsScanning(true);
    setScanProgress(null);
    setScanSummary(null);
    try {
      await startScan(currentProject.id);
    } catch (e) {
      console.error("Failed to start scan", e);
      setIsScanning(false);
    }
  }, [currentProject]);

  const abortScan = useCallback(async () => {
    try {
      await cancelScan();
    } catch (e) {
      console.error("Failed to cancel scan", e);
    }
  }, []);

  const updateSettings = useCallback(async (settingsJson: string) => {
    if (!currentProject) return;
    await setProjectSettings(currentProject.id, settingsJson);
    setCurrentProject((prev) =>
      prev && prev.id === currentProject.id
        ? { ...prev, settings_json: settingsJson }
        : prev
    );
    setRecentProjects((prev) =>
      prev.map((p) =>
        p.id === currentProject.id ? { ...p, settings_json: settingsJson } : p
      )
    );
  }, [currentProject]);

  const loadFileContent = useCallback(async (file: FileRecord, lineOverride?: number | null) => {
    if (lineOverride !== undefined) {
      setTargetLine(lineOverride);
    } else {
      setTargetLine(null);
    }
    setSelectedFile(file);
    const proj = latestRef.current.currentProject;
    if (!proj) return;
    setIsLoadingContent(true);
    try {
      const content = await readFileContent(proj.id, file.relative_path);
      setFileContent(content);
    } catch (e) {
      console.error("Failed to read file content", e);
      setFileContent({
        file_name: file.file_name,
        relative_path: file.relative_path,
        extension: file.extension,
        size_bytes: file.size_bytes,
        content: `Error loading file: ${e}`,
        is_truncated: false,
      });
    } finally {
      setIsLoadingContent(false);
    }
  }, []);

  const selectFile = useCallback(async (file: FileRecord) => {
    await loadFileContent(file, null);
  }, [loadFileContent]);

  // Initial load of recent projects
  useEffect(() => {
    refreshRecent();
  }, [refreshRecent]);

  // Setup event listeners for background scanning (subscribed once to avoid listener churn/leaks)
  useEffect(() => {
    let isCancelled = false;
    let unlistenProgress: (() => void) | undefined;
    let unlistenComplete: (() => void) | undefined;

    onScanProgress((payload) => {
      if (isCancelled) return;
      if (latestRef.current.currentProject?.id === payload.project_id) {
        setScanProgress(payload);
      }
    }).then((unlisten) => {
      if (isCancelled) {
        unlisten();
      } else {
        unlistenProgress = unlisten;
      }
    });

    onScanComplete((payload) => {
      if (isCancelled) return;
      const { currentProject: proj, searchQuery: sq, languageFilter: lf, statusFilter: sf } = latestRef.current;
      if (!proj || payload.project_id !== proj.id) return;
      setIsScanning(false);
      setScanSummary(payload);
      refreshFiles(proj.id, sq, lf, sf);
    }).then((unlisten) => {
      if (isCancelled) {
        unlisten();
      } else {
        unlistenComplete = unlisten;
      }
    });

    return () => {
      isCancelled = true;
      if (unlistenProgress) unlistenProgress();
      if (unlistenComplete) unlistenComplete();
    };
  }, [refreshFiles]);

  // Filter re-query
  useEffect(() => {
    if (currentProject) {
      refreshFiles(currentProject.id, searchQuery, languageFilter, statusFilter);
    }
  }, [currentProject, searchQuery, languageFilter, statusFilter, refreshFiles]);

  const openFileAtLine = useCallback(async (filePath: string, line: number) => {
    const normalizedTarget = filePath.replace(/\\/g, "/");
    let match = files.find((f) => f.relative_path.replace(/\\/g, "/") === normalizedTarget);
    if (!match && currentProject) {
      try {
        const unfiltered = await getFiles(currentProject.id);
        match = unfiltered.find((f) => f.relative_path.replace(/\\/g, "/") === normalizedTarget);
        if (match) {
          setFiles(unfiltered);
          setSearchQuery("");
          setLanguageFilter("all");
          setStatusFilter("all");
        }
      } catch (e) {
        console.error("Failed to resolve file for navigation", e);
      }
    }
    if (match) {
      await loadFileContent(match, line);
    }
  }, [files, currentProject, loadFileContent]);

  return {
    currentProject,
    recentProjects,
    recentError,
    files,
    selectedFile,
    selectedSymbol,
    setSelectedSymbol,
    targetLine,
    setTargetLine,
    openFileAtLine,
    fileContent,
    isLoadingContent,
    isScanning,
    scanProgress,
    scanSummary,
    lastAnalysisRunId: scanSummary?.analysis_run_id,
    searchQuery,
    setSearchQuery,
    languageFilter,
    setLanguageFilter,
    statusFilter,
    setStatusFilter,
    openFolder,
    reopenProject,
    removeRecentProject,
    triggerScan,
    abortScan,
    updateSettings,
    selectFile,
    refreshFiles,
  };
}

