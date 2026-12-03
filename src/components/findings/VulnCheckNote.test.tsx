import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { VulnCheckNote } from "./VulnCheckNote";
import type { VulnScanStatus } from "@/types/ipc";

const base: VulnScanStatus = {
  configured: true,
  database_path: "D:/osv",
  lockfiles: ["package-lock.json", "Cargo.lock"],
  packages_checked: 412,
  advisories_loaded: 9,
  database_files_read: 20000,
  vulnerable_packages: 2,
  error: null,
};

describe("VulnCheckNote", () => {
  it("says the check is off instead of implying the dependencies are safe", () => {
    render(<VulnCheckNote initialStatus={{ ...base, configured: false, advisories_loaded: 0, vulnerable_packages: 0 }} />);
    expect(screen.getByTestId("vuln-check-note")).toHaveTextContent(/check is off\. 412 locked package versions/);
  });

  it("reports what was checked, and errors plainly", () => {
    const { rerender } = render(<VulnCheckNote initialStatus={base} />);
    expect(screen.getByTestId("vuln-check-note")).toHaveTextContent(
      "Checked 412 package versions from 2 lockfiles against 9 matching advisories: 2 vulnerable."
    );
    rerender(<VulnCheckNote initialStatus={{ ...base, error: "Vulnerability database folder not found: D:/osv" }} />);
    expect(screen.getByTestId("vuln-check-note")).toHaveTextContent(/failed: Vulnerability database folder not found/);
    rerender(<VulnCheckNote initialStatus={null} />);
    expect(screen.getByTestId("vuln-check-note")).toHaveTextContent(/has not run yet/);
  });
});
