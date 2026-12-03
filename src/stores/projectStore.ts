/**
 * State for the open project: files, the selected file and symbol, running scans and recent projects.
 * It also listens for scan progress and file-change events from the shell.
 */
import { useState, useEffect, useCallback, useRef } from "react";
import type { FileContentDto, FileRecord, Project, ScanCompletePayload, ScanProgressPayload, SymbolRecord } from "@/types/ipc";
import {
  cancelScan,
  getFiles,
  getRecentProjects,
  onProjectChanged,
  onScanComplete,
  onScanProgress,
  openProjectByPath,
  readFileContent,
  removeProject,
  selectAndOpenProject,
  setProjectSettings,
  startScan,
  unwatchProject,
  watchProject,
} from "@/lib/tauri";
import { parseProjectSettings } from "@/lib/projectSettings";
import { toast } from "@/components/ui/Toast";
import { projectPrefKey, usePersistentState } from "@/lib/usePersistentState";

const LAST_PROJECT_KEY = "buildbuddy-last-project";

/** Remembers which project to reopen on next launch. Storage may be unavailable; that only skips the reopen. */
function rememberLastProject(rootPath: string | null) {
  try {
    if (rootPath) localStorage.setItem(LAST_PROJECT_KEY, rootPath);
    else localStorage.removeItem(LAST_PROJECT_KEY);
  } catch {
    /* storage blocked */
  }
}

function readLastProject(): string | null {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}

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
  // Explorer filters are remembered per project and reload when the project changes.
  const pid = currentProject?.id;
  const [searchQuery, setSearchQuery] = usePersistentState(projectPrefKey(pid, "explorer.search"), "");
  const [languageFilter, setLanguageFilter] = usePersistentState(projectPrefKey(pid, "explorer.language"), "all");
  const [statusFilter, setStatusFilter] = usePersistentState(projectPrefKey(pid, "explorer.status"), "all");

  const latestRef = useRef({ currentProject, searchQuery, languageFilter, statusFilter, isScanning });
  latestRef.current = { currentProject, searchQuery, languageFilter, statusFilter, isScanning };
  // Files changed while a scan was running: run one more scan when it finishes.
  const rescanPending = useRef(false);
  // Tracks the latest requested open project synchronously so closing mid-open skips beginScan.
  const activeProjectIdRef = useRef<number | null>(null);

  const refreshRecent = useCallback(async () => {
    try {
      const recents = await getRecentProjects();
      setRecentProjects(recents);
    } catch (e) {
      toast.error("Could not load recent projects", e);
    }
  }, []);

  const refreshFiles = useCallback(async (projectId: number, search?: string, ext?: string, status?: string) => {
    try {
      const records = await getFiles(projectId, search, ext, status);
      setFiles(records);
    } catch (e) {
      toast.error("Could not load the file list", e);
    }
  }, []);

  /** Clears everything tied to the open project. */
  const resetWorkspace = useCallback(() => {
    rescanPending.current = false;
    setFiles([]);
    setSelectedFile(null);
    setSelectedSymbol(null);
    setTargetLine(null);
    setFileContent(null);
    setIsScanning(false);
    setScanProgress(null);
    setScanSummary(null);
  }, []);

  const beginScan = useCallback(async (projectId: number) => {
    setIsScanning(true);
    try {
      await startScan(projectId);
    } catch (e) {
      setIsScanning(false);
      toast.error("Could not start the analysis", e, {
        label: "Retry",
        onClick: () => void beginScan(projectId),
      });
    }
  }, []);

  const openFolder = useCallback(async () => {
    try {
      const proj = await selectAndOpenProject();
      if (proj) {
        resetWorkspace();
        activeProjectIdRef.current = proj.id;
        setCurrentProject(proj);
        rememberLastProject(proj.root_path);
        await refreshRecent();
        if (activeProjectIdRef.current !== proj.id) return;
        await beginScan(proj.id);
      }
    } catch (e) {
      toast.error("Could not open the folder", e);
      setIsScanning(false);
    }
  }, [refreshRecent, beginScan, resetWorkspace]);

  const reopenProject = useCallback(async (path: string) => {
    try {
      const proj = await openProjectByPath(path);
      resetWorkspace();
      activeProjectIdRef.current = proj.id;
      setCurrentProject(proj);
      rememberLastProject(proj.root_path);
      await refreshRecent();
      await refreshFiles(proj.id);
      if (activeProjectIdRef.current !== proj.id) return;
      await beginScan(proj.id);
    } catch (e) {
      rememberLastProject(null);
      toast.error("Could not open the project. The folder may have been moved or deleted.", e);
      setIsScanning(false);
    }
  }, [refreshRecent, refreshFiles, beginScan, resetWorkspace]);

  const closeProject = useCallback(() => {
    activeProjectIdRef.current = null;
    void cancelScan().catch(() => {});
    rememberLastProject(null);
    setCurrentProject(null);
    resetWorkspace();
  }, [resetWorkspace]);

  const removeRecentProject = useCallback(async (projectId: number) => {
    setRecentError(null);
    try {
      await removeProject(projectId);
      setRecentProjects((prev) => prev.filter((p) => p.id !== projectId));
      if (latestRef.current.currentProject?.id === projectId) {
        activeProjectIdRef.current = null;
        rememberLastProject(null);
        setCurrentProject(null);
        resetWorkspace();
      }
    } catch (e) {
      console.error("Failed to remove recent project", e);
      setRecentError(e instanceof Error ? e.message : String(e));
    }
  }, [resetWorkspace]);

  const triggerScan = useCallback(async () => {
    if (!currentProject) return;
    setScanProgress(null);
    setScanSummary(null);
    await beginScan(currentProject.id);
  }, [currentProject, beginScan]);

  const abortScan = useCallback(async () => {
    try {
      await cancelScan();
    } catch (e) {
      toast.error("Could not cancel the analysis", e);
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

  // Initial load: recent projects, then reopen the project that was open at last exit.
  const didAutoReopen = useRef(false);
  useEffect(() => {
    if (didAutoReopen.current) return; // StrictMode runs effects twice in development
    didAutoReopen.current = true;
    void (async () => {
      const recents = await getRecentProjects().catch((e) => {
        toast.error("Could not load recent projects", e);
        return [];
      });
      setRecentProjects(recents);
      const last = readLastProject();
      if (last && recents.some((p) => p.root_path === last)) {
        await reopenProject(last);
      }
    })();
  }, [reopenProject]);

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
      if (rescanPending.current) {
        rescanPending.current = false;
        // A user cancel means stop; otherwise pick up the edits made during this scan.
        if (payload.status !== "cancelled") {
          void beginScan(proj.id);
          return;
        }
      }
      if (payload.status === "failed") {
        toast.error("Analysis failed. Results may be incomplete.", undefined, {
          label: "Run again",
          onClick: () => void beginScan(proj.id),
        });
      } else if (payload.status === "cancelled") {
        toast.info("Analysis cancelled.");
      }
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
  }, [refreshFiles, beginScan]);

  // Watch the open project's folder when auto re-scan is on.
  const autoRescan = currentProject ? parseProjectSettings(currentProject.settings_json).auto_rescan : false;
  useEffect(() => {
    if (!pid) {
      void unwatchProject().catch(() => {});
      return;
    }
    if (!autoRescan) {
      void unwatchProject().catch(() => {});
      return;
    }
    watchProject(pid).catch((e) =>
      toast.error("Automatic re-analysis is off: the project folder could not be watched", e),
    );
  }, [pid, autoRescan, currentProject?.settings_json]);

  useEffect(() => {
    let isCancelled = false;
    let unlisten: (() => void) | undefined;
    onProjectChanged((payload) => {
      const { currentProject: proj, isScanning: scanning } = latestRef.current;
      if (isCancelled || !proj || payload.project_id !== proj.id) return;
      if (scanning) {
        rescanPending.current = true;
      } else {
        void beginScan(proj.id);
      }
    }).then((fn) => {
      if (isCancelled) fn();
      else unlisten = fn;
    });
    return () => {
      isCancelled = true;
      if (unlisten) unlisten();
    };
  }, [beginScan]);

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
        toast.error("Could not look up the file", e);
        return;
      }
    }
    if (match) {
      await loadFileContent(match, line);
    } else {
      toast.info(`${filePath} is not part of the scanned files.`);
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
    closeProject,
    removeRecentProject,
    triggerScan,
    abortScan,
    updateSettings,
    selectFile,
    refreshFiles,
  };
}

