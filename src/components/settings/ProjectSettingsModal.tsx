import React, { useEffect, useState } from "react";
import { RotateCcw, Settings } from "lucide-react";
import type { Project } from "@/types/ipc";
import {
  parseProjectSettings,
  serializeProjectSettings,
  type DismissedFindingRecord,
} from "@/lib/projectSettings";
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Textarea,
} from "@/components/ui";

export interface ProjectSettingsModalProps {
  isOpen: boolean;
  project: Project | null;
  onClose: () => void;
  onSaveSettings: (settingsJson: string) => Promise<void>;
  onSaveAndRescan?: (settingsJson: string) => Promise<void>;
}

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({
  isOpen,
  project,
  onClose,
  onSaveSettings,
  onSaveAndRescan,
}) => {
  const [ignoreText, setIgnoreText] = useState("");
  const [threshold, setThreshold] = useState("10");
  const [autoRescan, setAutoRescan] = useState(true);
  const [vulnDbPath, setVulnDbPath] = useState("");
  const [dismissed, setDismissed] = useState<DismissedFindingRecord[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !project) return;
    const parsed = parseProjectSettings(project.settings_json);
    setIgnoreText(parsed.ignore_patterns.join("\n"));
    setThreshold(String(parsed.complexity_threshold));
    setAutoRescan(parsed.auto_rescan);
    setVulnDbPath(typeof parsed.vulnerability_db_path === "string" ? parsed.vulnerability_db_path : "");
    setDismissed(parsed.dismissed_findings);
    setSaving(false);
  }, [isOpen, project]);

  if (!isOpen || !project) return null;

  const buildNextJson = () => {
    const existing = parseProjectSettings(project.settings_json);
    const ignore_patterns = ignoreText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const parsedNum = Number(threshold);
    const complexity_threshold = Number.isFinite(parsedNum)
      ? Math.min(50, Math.max(3, Math.round(parsedNum)))
      : 10;

    return serializeProjectSettings({
      ...existing,
      ignore_patterns,
      complexity_threshold,
      dismissed_findings: dismissed,
      auto_rescan: autoRescan,
      vulnerability_db_path: vulnDbPath.trim() || undefined,
    });
  };

  const handleSave = async (rescan: boolean) => {
    setSaving(true);
    try {
      const json = buildNextJson();
      if (rescan && onSaveAndRescan) {
        await onSaveAndRescan(json);
      } else {
        await onSaveSettings(json);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl max-h-[85vh] flex flex-col p-0 overflow-hidden gap-0">
        <DialogHeader className="px-5 py-3.5 border-b border-border-default bg-surface text-left">
          <div className="flex items-center gap-2 pr-6">
            <Settings className="w-4 h-4 text-text-muted" />
            <DialogTitle className="text-subheading font-semibold text-text-primary">
              Workspace Settings
            </DialogTitle>
            <Badge variant="neutral" size="sm" className="font-mono">
              {project.name}
            </Badge>
          </div>
          <DialogDescription className="text-meta text-text-muted">
            Configure custom scanner exclusions, complexity threshold, and triaged findings. Changes are saved locally in SQLite.
          </DialogDescription>
        </DialogHeader>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* Custom Ignore Patterns */}
          <div>
            <label
              htmlFor="settings-ignore-patterns"
              className="block text-caption font-semibold text-text-primary mb-1"
            >
              Custom Ignore Patterns
            </label>
            <p className="text-caption text-text-muted mb-2">
              One gitignore-style path or glob per line (applied in addition to <code className="font-mono">.gitignore</code> and <code className="font-mono">.buildbuddyignore</code>).
            </p>
            <Textarea
              id="settings-ignore-patterns"
              rows={4}
              placeholder={"legacy/\n*.generated.ts\nvendor/"}
              value={ignoreText}
              onChange={(e) => setIgnoreText(e.target.value)}
              className="font-mono text-xs bg-canvas resize-y"
            />
          </div>

          {/* Complexity Threshold */}
          <div>
            <label
              htmlFor="settings-complexity-threshold"
              className="block text-caption font-semibold text-text-primary mb-1"
            >
              Complexity Hotspot Threshold (Cyclomatic Complexity)
            </label>
            <p className="text-caption text-text-muted mb-2">
              Functions with cyclomatic complexity at or above this threshold are flagged (High severity starts at threshold + 5; valid range 3–50).
            </p>
            <div className="w-32">
              <Input
                id="settings-complexity-threshold"
                type="number"
                min={3}
                max={50}
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                className="font-mono bg-canvas"
              />
            </div>
          </div>

          {/* Auto re-scan */}
          <div className="flex items-start gap-2">
            <Checkbox
              id="settings-auto-rescan"
              checked={autoRescan}
              onChange={(e) => setAutoRescan(e.target.checked)}
              className="mt-0.5"
            />
            <label htmlFor="settings-auto-rescan" className="cursor-pointer">
              <span className="block text-caption font-semibold text-text-primary">
                Re-analyze automatically when files change
              </span>
              <span className="block text-caption text-text-muted">
                Waits until edits stop for a moment, then updates only what changed. Ignored folders are not watched.
              </span>
            </label>
          </div>

          {/* Offline vulnerability database */}
          <div>
            <label htmlFor="settings-vuln-db" className="block text-caption font-semibold text-text-primary mb-1">
              Vulnerability database folder
            </label>
            <p className="text-caption text-text-muted mb-2">
              Lockfile versions (npm, Yarn, Cargo, Poetry, uv, Pipfile, Go, pinned requirements) are checked against OSV advisories in
              this folder. Download an ecosystem archive from osv.dev (for example npm/all.zip) and extract it here. Nothing is sent
              over the network. Leave empty to turn the check off.
            </p>
            <div className="flex items-center gap-2">
              <Input
                id="settings-vuln-db"
                placeholder="Not set: dependency check is off"
                value={vulnDbPath}
                onChange={(e) => setVulnDbPath(e.target.value)}
                className="font-mono bg-canvas"
              />
              <Button
                variant="secondary"
                size="md"
                onClick={async () => {
                  try {
                    const { open } = await import("@tauri-apps/plugin-dialog");
                    const picked = await open({ directory: true, multiple: false, title: "Choose OSV database folder" });
                    if (typeof picked === "string") setVulnDbPath(picked);
                  } catch {
                    // Folder picker is unavailable outside the desktop app; the path can still be typed.
                  }
                }}
              >
                Choose…
              </Button>
            </div>
          </div>

          {/* Dismissed Findings */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-caption font-semibold text-text-primary">
                Dismissed Findings ({dismissed.length})
              </span>
              {dismissed.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDismissed([])}
                  className="text-caption text-text-muted hover:text-text-primary underline cursor-pointer"
                >
                  Restore all
                </button>
              )}
            </div>
            {dismissed.length === 0 ? (
              <div className="p-3 rounded-md border border-border-subtle bg-canvas text-xs text-text-muted">
                No dismissed findings. You can dismiss reviewed false positives or accepted risks from the Security view.
              </div>
            ) : (
              <div className="rounded-md border border-border-default bg-canvas divide-y divide-border-subtle max-h-40 overflow-y-auto">
                {dismissed.map((item) => (
                  <div
                    key={item.key}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-text-primary truncate">{item.title}</div>
                      <div className="text-caption text-text-muted font-mono truncate">
                        {item.file_path || "Repository"} • {item.reason}
                      </div>
                    </div>
                    <Button
                      variant="plain"
                      size="sm"
                      onClick={() =>
                        setDismissed((prev) => prev.filter((x) => x.key !== item.key))
                      }
                      icon={<RotateCcw className="w-3 h-3" />}
                    >
                      Restore
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="px-5 py-3 border-t border-border-default bg-surface flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleSave(false)}
            disabled={saving}
          >
            Save
          </Button>
          {onSaveAndRescan && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleSave(true)}
              disabled={saving}
            >
              Save & Re-scan
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
