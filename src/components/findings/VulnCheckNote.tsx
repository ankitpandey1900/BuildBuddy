import React, { useEffect, useState } from "react";
import { getVulnerabilityScanStatus } from "@/lib/tauri";
import type { VulnScanStatus } from "@/types/ipc";

interface Props {
  projectId?: number | null;
  lastAnalysisRunId?: number;
  /** Test hook: render this status instead of loading it. `null` means no run recorded one yet. */
  initialStatus?: VulnScanStatus | null;
}

/** One line under the Security header saying whether dependencies were checked, and against what. */
export const VulnCheckNote: React.FC<Props> = ({ projectId, lastAnalysisRunId, initialStatus }) => {
  const [loaded, setLoaded] = useState<VulnScanStatus | null>(null);
  const status = initialStatus !== undefined ? initialStatus : loaded;

  useEffect(() => {
    if (initialStatus !== undefined || !projectId) return;
    let alive = true;
    getVulnerabilityScanStatus(projectId)
      .then((s) => alive && setLoaded(s))
      .catch(() => alive && setLoaded(null));
    return () => {
      alive = false;
    };
  }, [projectId, lastAnalysisRunId, initialStatus]);

  let text: string;
  let tone = "text-text-muted";
  if (!status) {
    text = "Dependency vulnerability check has not run yet. Run analysis to check lockfiles.";
  } else if (!status.configured) {
    text = `Dependency vulnerability check is off. ${status.packages_checked} locked package versions were found; choose an OSV database folder in Project settings to check them.`;
  } else if (status.error) {
    text = `Dependency vulnerability check failed: ${status.error}`;
    tone = "text-status-warning-text";
  } else if (status.lockfiles.length === 0) {
    text = "Dependency vulnerability check ran, but no supported lockfile was found.";
  } else {
    text = `Checked ${status.packages_checked} package versions from ${status.lockfiles.length} lockfile${
      status.lockfiles.length === 1 ? "" : "s"
    } against ${status.advisories_loaded} matching advisories: ${status.vulnerable_packages} vulnerable.`;
  }
  return (
    <p className={`px-6 sm:px-8 -mt-2 pb-2 text-meta ${tone}`} data-testid="vuln-check-note">
      {text}
    </p>
  );
};
