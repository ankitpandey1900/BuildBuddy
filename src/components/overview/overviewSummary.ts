import type { ModuleGroup, OverviewDataDto } from "@/types/ipc";

export interface LayerTokenStyle {
  dotColor: string;
  badgeBg: string;
  badgeBorder: string;
}

const LAYER_STYLES: Record<string, LayerTokenStyle> = {
  frontend: {
    dotColor: "var(--domain-frontend-border)",
    badgeBg: "var(--domain-frontend-bg)",
    badgeBorder: "var(--domain-frontend-border)",
  },
  backend: {
    dotColor: "var(--domain-backend-border)",
    badgeBg: "var(--domain-backend-bg)",
    badgeBorder: "var(--domain-backend-border)",
  },
  data: {
    dotColor: "var(--domain-database-border)",
    badgeBg: "var(--domain-database-bg)",
    badgeBorder: "var(--domain-database-border)",
  },
  shared: {
    dotColor: "var(--domain-shared-border)",
    badgeBg: "var(--domain-shared-bg)",
    badgeBorder: "var(--domain-shared-border)",
  },
  config: {
    dotColor: "var(--domain-config-border)",
    badgeBg: "var(--domain-config-bg)",
    badgeBorder: "var(--domain-config-border)",
  },
};

export function getLayerTokenStyle(layer: ModuleGroup["layer"] | string): LayerTokenStyle {
  return (
    LAYER_STYLES[layer] ?? {
      dotColor: "var(--domain-external-border)",
      badgeBg: "var(--domain-external-bg)",
      badgeBorder: "var(--domain-external-border)",
    }
  );
}

/** Formats indexed repository overview metrics into a deterministic Markdown brief. */
export function buildOverviewMarkdown(data: OverviewDataDto): string {
  const cleanRoot = data.root_path.replace(/^(\\{2}\?\\|\/\/\?\/)/u, "");
  const lines: string[] = [
    `# ${data.project_name}`,
    "",
    `- **Path:** \`${cleanRoot}\``,
    `- **Scale:** ${data.metrics.total_files.toLocaleString()} files · ${data.metrics.total_modules} modules · ${data.metrics.total_symbols.toLocaleString()} symbols · ${data.metrics.total_dependencies} dependencies`,
  ];

  if (data.languages.length > 0) {
    lines.push("", "## Languages");
    for (const lang of data.languages.slice(0, 8)) {
      lines.push(
        `- **${lang.name}**: ${lang.file_count} files (${lang.line_count.toLocaleString()} lines, ${lang.percentage}%)`
      );
    }
  }

  if (data.frameworks.length > 0) {
    lines.push("", "## Detected Frameworks");
    for (const fw of data.frameworks) {
      const ver = fw.version ? ` \`${fw.version}\`` : "";
      lines.push(`- **${fw.name}**${ver} — ${fw.confidence} (${fw.evidence.length} evidence)`);
    }
  }

  if (data.entry_points.length > 0) {
    lines.push("", "## Entry Points");
    for (const ep of data.entry_points.slice(0, 10)) {
      lines.push(`- **${ep.name}** (\`${ep.entry_type}\`) — \`${ep.file_path}:${ep.start_line}\``);
    }
  }

  if (data.modules.length > 0) {
    lines.push("", "## Architecture Layers");
    for (const mod of data.modules.slice(0, 12)) {
      lines.push(`- \`${mod.name}\` (${mod.layer}) — ${mod.file_count} files`);
    }
  }

  return lines.join("\n");
}
