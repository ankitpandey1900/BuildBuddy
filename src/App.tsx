/**
 * Top-level screen routing. Holds the project and UI state hooks and picks which screen to show;
 * screens are lazy-loaded so the first paint stays fast.
 */
import React, { useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { CommandPalette } from "@/components/palette/CommandPalette";
import { ProjectSettingsModal } from "@/components/settings/ProjectSettingsModal";
import { WelcomeView } from "@/components/welcome/WelcomeView";
import { useProjectState } from "@/stores/projectStore";
import { useUIState } from "@/stores/uiStore";
import type { SelectedDiagramElement } from "@/types/diagram";
import type { DocumentType } from "@/types/ipc";
import { parseProjectSettings } from "@/lib/projectSettings";
import { WorkbenchMotionConfig } from "@/components/ui/motion";
import { WorkbenchTooltipProvider } from "@/components/ui/Tooltip";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toaster } from "@/components/ui/Toast";
import { UpdatePrompt } from "@/components/update/UpdatePrompt";

const ExplorerView = React.lazy(() =>
  import("@/components/explorer/ExplorerView").then((m) => ({ default: m.ExplorerView }))
);
const DependenciesView = React.lazy(() =>
  import("@/components/dependencies/DependenciesView").then((m) => ({
    default: m.DependenciesView,
  }))
);
const CodeIntelligenceView = React.lazy(() =>
  import("@/components/intelligence/CodeIntelligenceView").then((m) => ({
    default: m.CodeIntelligenceView,
  }))
);
const OverviewView = React.lazy(() =>
  import("@/components/overview/OverviewView").then((m) => ({ default: m.OverviewView }))
);
const ArchitectureView = React.lazy(() =>
  import("@/components/architecture/ArchitectureView").then((m) => ({
    default: m.ArchitectureView,
  }))
);
const ApiView = React.lazy(() =>
  import("@/components/api/ApiView").then((m) => ({ default: m.ApiView }))
);
const DatabaseView = React.lazy(() =>
  import("@/components/database/DatabaseView").then((m) => ({ default: m.DatabaseView }))
);
const FindingsView = React.lazy(() =>
  import("@/components/findings/FindingsView").then((m) => ({ default: m.FindingsView }))
);
const DocumentationView = React.lazy(() =>
  import("@/components/docs/DocumentationView").then((m) => ({
    default: m.DocumentationView,
  }))
);
const ReportsView = React.lazy(() =>
  import("@/components/reports/ReportsView").then((m) => ({ default: m.ReportsView }))
);

const ViewLoadingFallback: React.FC = () => (
  <div className="flex-1 flex flex-col p-6 gap-4 bg-canvas" aria-label="Loading view">
    <Skeleton className="h-8 w-56" />
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <Skeleton className="h-24 border border-border-default" />
      <Skeleton className="h-24 border border-border-default" />
      <Skeleton className="h-24 border border-border-default" />
      <Skeleton className="h-24 border border-border-default" />
    </div>
    <Skeleton className="flex-1 border border-border-default" />
  </div>
);

export const App: React.FC = () => {
  const project = useProjectState();
  const ui = useUIState(project.currentProject?.id);
  const [selectedDiagramElement, setSelectedDiagramElement] = useState<SelectedDiagramElement | null>(null);
  const [requestedDocType, setRequestedDocType] = useState<DocumentType | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleSelectDiagramElement = (el: SelectedDiagramElement | null) => {
    setSelectedDiagramElement(el);
    if (el && !ui.inspectorOpen) {
      ui.setInspectorOpen(true);
    }
  };

  const renderActiveView = () => {
    switch (ui.activeView) {
      case "explorer":
        return (
          <ExplorerView
            files={project.files}
            selectedFile={project.selectedFile}
            fileContent={project.fileContent}
            isLoadingContent={project.isLoadingContent}
            searchQuery={project.searchQuery}
            onSearchChange={project.setSearchQuery}
            languageFilter={project.languageFilter}
            onLanguageFilterChange={project.setLanguageFilter}
            statusFilter={project.statusFilter}
            onStatusFilterChange={project.setStatusFilter}
            onSelectFile={project.selectFile}
            onOpenFolder={project.openFolder}
            theme={ui.theme}
            targetLine={project.targetLine}
          />
        );
      case "overview":
        return (
          <OverviewView
            projectId={project.currentProject?.id}
            currentProject={project.currentProject}
            lastAnalysisRunId={project.lastAnalysisRunId}
            isScanning={project.isScanning}
            scanProgress={project.scanProgress}
            onNavigateToView={(view) => ui.setActiveView(view)}
            onNavigateToFileLine={(filePath, line) => {
              project.openFileAtLine(filePath, line);
              ui.setActiveView("explorer");
            }}
            onFilterFilesByLanguage={(lang) => {
              project.setStatusFilter("all");
              project.setLanguageFilter(lang);
              ui.setActiveView("explorer");
            }}
            onFilterFilesByStatus={(status) => {
              project.setLanguageFilter("all");
              project.setStatusFilter(status);
              ui.setActiveView("explorer");
            }}
            onOpenFolder={project.openFolder}
            onReanalyze={project.triggerScan}
          />
        );
      case "architecture":
        return (
          <ArchitectureView
            defaultDiagramType="system_flow"
            projectId={project.currentProject?.id}
            projectRootPath={project.currentProject?.root_path}
            theme={ui.theme}
            onSelectDiagramElement={handleSelectDiagramElement}
            onRunPipeline={project.triggerScan}
            onTriggerScan={project.triggerScan}
            lastAnalysisRunId={project.lastAnalysisRunId}
            onNavigateToSource={(filePath, line) => {
              project.openFileAtLine(filePath, line);
              ui.setActiveView("explorer");
            }}
          />
        );
      case "dependencies":
        return (
          <DependenciesView
            currentProject={project.currentProject}
            lastAnalysisRunId={project.lastAnalysisRunId}
            onSelectFile={(filePath) => {
              project.openFileAtLine(filePath, 1);
              ui.setActiveView("explorer");
            }}
          />
        );
      case "apis":
        return (
          <ApiView
            projectId={project.currentProject?.id}
            lastAnalysisRunId={project.lastAnalysisRunId}
            onNavigateToFileLine={(filePath, line) => {
              project.openFileAtLine(filePath, line);
              ui.setActiveView("explorer");
            }}
            onNavigateToDatabase={() => ui.setActiveView("database")}
          />
        );
      case "database":
        return (
          <DatabaseView
            projectId={project.currentProject?.id}
            lastAnalysisRunId={project.lastAnalysisRunId}
            onNavigateToFileLine={(filePath, line) => {
              project.openFileAtLine(filePath, line);
              ui.setActiveView("explorer");
            }}
          />
        );
      case "intelligence":
        return (
          <CodeIntelligenceView
            projectId={project.currentProject?.id}
            lastAnalysisRunId={project.lastAnalysisRunId}
            selectedSymbol={project.selectedSymbol}
            onSelectSymbol={project.setSelectedSymbol}
            complexityThreshold={parseProjectSettings(project.currentProject?.settings_json).complexity_threshold}
            onNavigateToFileLine={(filePath, line) => {
              project.openFileAtLine(filePath, line);
              ui.setActiveView("explorer");
            }}
          />
        );
      case "security":
        return (
          <FindingsView
            projectId={project.currentProject?.id}
            projectName={project.currentProject?.name}
            projectSettingsJson={project.currentProject?.settings_json}
            onUpdateProjectSettings={project.updateSettings}
            lastAnalysisRunId={project.lastAnalysisRunId}
            onNavigateToFileLine={(filePath, line) => {
              project.openFileAtLine(filePath, line);
              ui.setActiveView("explorer");
            }}
          />
        );
      case "reports":
        return (
          <ReportsView
            projectId={project.currentProject?.id}
            projectName={project.currentProject?.name}
            projectSettingsJson={project.currentProject?.settings_json}
            lastAnalysisRunId={project.lastAnalysisRunId}
            onNavigateToFileLine={(filePath, line) => {
              project.openFileAtLine(filePath, line);
              ui.setActiveView("explorer");
            }}
            onNavigateToDocs={(docType) => {
              setRequestedDocType(docType as DocumentType);
              ui.setActiveView("documentation");
            }}
          />
        );
      case "documentation":
        return (
          <DocumentationView
            projectId={project.currentProject?.id}
            lastAnalysisRunId={project.lastAnalysisRunId}
            requestedDocType={requestedDocType}
            theme={ui.theme}
            onNavigateToFileLine={(filePath, line) => {
              project.openFileAtLine(filePath, line);
              ui.setActiveView("explorer");
            }}
          />
        );
      default:
        return null;
    }
  };

  return (
    <WorkbenchMotionConfig>
      <WorkbenchTooltipProvider>
        <AppShell
        currentProject={project.currentProject}
        recentProjects={project.recentProjects}
        files={project.files}
        selectedFile={project.selectedFile}
        selectedSymbol={project.selectedSymbol}
        selectedDiagramElement={selectedDiagramElement}
        onClearDiagramElement={() => setSelectedDiagramElement(null)}
        isScanning={project.isScanning}
        scanProgress={project.scanProgress}
        activeView={ui.activeView}
        theme={ui.theme}
        inspectorOpen={ui.inspectorOpen}
        inspectorWidth={ui.inspectorWidth}
        onResizeInspector={ui.setInspectorWidth}
        onSelectView={ui.setActiveView}
        onOpenFolder={project.openFolder}
        onReopenProject={project.reopenProject}
        onRemoveProject={project.removeRecentProject}
        onCloseProject={project.closeProject}
        onTriggerScan={project.triggerScan}
        onCancelScan={project.abortScan}
        onToggleTheme={ui.toggleTheme}
        onToggleInspector={ui.toggleInspector}
        onOpenCommandPalette={() => ui.setCommandPaletteOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onSelectSymbol={project.setSelectedSymbol}
        onNavigateToSource={(filePath, line) => {
          project.openFileAtLine(filePath, line);
          ui.setActiveView("explorer");
        }}
      >
        {!project.currentProject ? (
          <WelcomeView
            onOpenFolder={project.openFolder}
            onReopenProject={project.reopenProject}
            onRemoveProject={project.removeRecentProject}
            removeError={project.recentError}
            recentProjects={project.recentProjects}
          />
        ) : (
          <React.Suspense fallback={<ViewLoadingFallback />}>
            {renderActiveView()}
          </React.Suspense>
        )}
      </AppShell>

      <CommandPalette
        isOpen={ui.commandPaletteOpen}
        onClose={() => ui.setCommandPaletteOpen(false)}
        files={project.files}
        activeView={ui.activeView}
        onSelectView={ui.setActiveView}
        onOpenFolder={project.openFolder}
        onTriggerScan={project.triggerScan}
        onToggleTheme={ui.toggleTheme}
        onSelectFile={(file) => {
          project.selectFile(file);
          ui.setActiveView("explorer");
        }}
        projectId={project.currentProject?.id}
        onNavigateToFileLine={(filePath, line) => {
          project.openFileAtLine(filePath, line);
          ui.setActiveView("explorer");
        }}
      />

      <ProjectSettingsModal
        isOpen={settingsOpen}
        project={project.currentProject}
        onClose={() => setSettingsOpen(false)}
        onSaveSettings={project.updateSettings}
        onSaveAndRescan={async (settingsJson) => {
          await project.updateSettings(settingsJson);
          await project.triggerScan();
        }}
      />
      <Toaster />
      <UpdatePrompt />
      </WorkbenchTooltipProvider>
    </WorkbenchMotionConfig>
  );
};

export default App;

