import { getHttpMethodBadgeClass } from "@/lib/httpMethod";
import React from "react";
import { MermaidViewer } from "./MermaidViewer";

export interface MarkdownRendererProps {
  content: string;
  theme?: "dark" | "light";
}

function isSafeHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("#") || trimmed.startsWith("/")) return true;
  // Relative paths without explicit URI scheme are safe
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return true;
  const lower = trimmed.toLowerCase();
  return (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("mailto:")
  );
}

// Inline formatting parser: handles **bold**, *italic*, `code`, and [links](url)
function renderInlineFormatting(text: string): React.ReactNode {
  // Split by inline code: `...`
  const codeParts = text.split(/(`[^`]+`)/g);

  return codeParts.map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return (
        <code
          key={i}
          className="px-1 py-px rounded-[4px] bg-elevated font-mono text-[0.9em] text-text-primary"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    // Split by bold: **...**
    const boldParts = part.split(/(\*\*[^*]+\*\*)/g);
    return (
      <React.Fragment key={i}>
        {boldParts.map((bPart, j) => {
          if (bPart.startsWith("**") && bPart.endsWith("**") && bPart.length >= 4) {
            return (
              <strong key={j} className="font-semibold text-text-primary">
                {bPart.slice(2, -2)}
              </strong>
            );
          }

          // Split by links: [text](url)
          const linkParts = bPart.split(/(\[[^\]]+\]\([^)]+\))/g);
          return (
            <React.Fragment key={j}>
              {linkParts.map((lPart, k) => {
                const linkMatch = lPart.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
                if (linkMatch) {
                  if (!isSafeHref(linkMatch[2])) {
                    return (
                      <span key={k} className="text-text-muted underline decoration-dotted">
                        {linkMatch[1]}
                      </span>
                    );
                  }
                  return (
                    <a
                      key={k}
                      href={linkMatch[2]}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent-text underline decoration-accent-text/40 underline-offset-2 hover:decoration-accent-text font-medium"
                    >
                      {linkMatch[1]}
                    </a>
                  );
                }
                return lPart;
              })}
            </React.Fragment>
          );
        })}
      </React.Fragment>
    );
  });
}

// Block parser: parses text into paragraphs, headings, tables, code blocks, and lists
function renderMarkdownBlocks(markdown: string, theme: "dark" | "light" = "dark"): React.ReactNode {
  const lines = markdown.split("\n");
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Skip empty lines
    if (!trimmed) {
      i++;
      continue;
    }

    // 1. Headings (#, ##, ###, ####)
    if (trimmed.startsWith("#")) {
      const match = trimmed.match(/^(#{1,6})\s+(.*)$/);
      if (match) {
        const level = match[1].length;
        const text = match[2];
        const key = `heading-${i}`;
        if (level === 1) {
          elements.push(
            <h1 key={key} className="text-heading font-semibold text-text-primary mt-7 mb-2">
              {renderInlineFormatting(text)}
            </h1>
          );
        } else if (level === 2) {
          elements.push(
            <h2 key={key} className="text-subheading font-semibold text-text-primary mt-6 mb-1.5">
              {renderInlineFormatting(text)}
            </h2>
          );
        } else if (level === 3) {
          elements.push(
            <h3 key={key} className="text-[14px] font-semibold text-text-primary mt-5 mb-1">
              {renderInlineFormatting(text)}
            </h3>
          );
        } else {
          elements.push(
            <h4 key={key} className="text-body font-semibold text-text-secondary mt-4 mb-1">
              {renderInlineFormatting(text)}
            </h4>
          );
        }
        i++;
        continue;
      }
    }

    // 2. Horizontal Rule (---, ***, ___)
    if (/^(\*\*\*|---|___)$/.test(trimmed)) {
      elements.push(<hr key={`hr-${i}`} className="border-border-subtle my-6" />);
      i++;
      continue;
    }

    // 3. Fenced Code Block (``` ... ```)
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing ```
      const codeContent = codeLines.join("\n");

      if (lang === "mermaid") {
        elements.push(
          <div key={`mermaid-${i}`} className="my-5 overflow-hidden">
            <MermaidViewer code={codeContent} theme={theme} />
          </div>
        );
        continue;
      }

      elements.push(
        <div key={`code-${i}`} className="my-4 rounded-lg bg-canvas overflow-hidden">
          {lang && (
            <div className="px-3.5 pt-2.5 text-meta text-text-muted">
              {lang}
            </div>
          )}
          <pre className="px-3.5 py-3 text-meta font-mono overflow-x-auto text-text-primary leading-relaxed">
            <code>{codeContent}</code>
          </pre>
        </div>
      );
      continue;
    }

    // 4. Markdown Table (lines starting and ending with | or containing multiple |)
    if (trimmed.startsWith("|") && trimmed.includes("|", 1)) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableLines.push(lines[i].trim());
        i++;
      }

      if (tableLines.length >= 2) {
        const splitRow = (rowStr: string) => {
          let s = rowStr.trim();
          if (s.startsWith("|")) s = s.slice(1);
          if (s.endsWith("|")) s = s.slice(0, -1);
          return s.split("|").map((c) => c.trim());
        };

        // Extract headers
        const headerCells = splitRow(tableLines[0]);

        // Check if line 1 is separator (e.g. |---|---| or |:---|---:|)
        const isSeparator = /^\|?(\s*:?-+:?\s*\|?)+$/.test(tableLines[1]);
        const startDataIdx = isSeparator ? 2 : 1;

        const bodyRows = tableLines.slice(startDataIdx).map((rowLine) => splitRow(rowLine));

        elements.push(
          <div key={`table-${i}`} className="my-5 overflow-x-auto rounded-lg border border-border-subtle">
            <table className="w-full text-body border-collapse font-sans">
              <thead>
                <tr className="bg-canvas border-b border-border-subtle">
                  {headerCells.map((h, hIdx) => (
                    <th
                      key={hIdx}
                      className="px-3.5 py-2 text-left text-meta font-semibold text-text-secondary whitespace-nowrap"
                    >
                      {renderInlineFormatting(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle bg-surface">
                {bodyRows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => {
                      const trimmedCell = cell.trim();
                      const upper = trimmedCell.toUpperCase();
                      const isHttpMethod = ["GET", "POST", "PUT", "DELETE", "PATCH"].includes(upper);
                      const isNumeric = /^-?\d+(\.\d+)?%?$/.test(trimmedCell);

                      if (isHttpMethod) {
                        return (
                          <td key={cIdx} className="px-3.5 py-2 whitespace-nowrap">
                            <span className={`font-mono text-meta font-semibold ${getHttpMethodBadgeClass(upper)}`}>
                              {upper}
                            </span>
                          </td>
                        );
                      }

                      return (
                        <td
                          key={cIdx}
                          className={`px-3.5 py-2 text-text-secondary whitespace-nowrap ${
                            isNumeric ? "tabular-nums text-right text-text-primary" : "font-sans"
                          }`}
                        >
                          {renderInlineFormatting(cell)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }
    }

    // 5. Blockquote (> ...)
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      elements.push(
        <blockquote
          key={`quote-${i}`}
          className="my-4 border-l-[3px] border-border-default pl-4 text-text-secondary text-[14px] leading-6"
        >
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx}>{renderInlineFormatting(ql)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // 6. Bullet or Numbered Lists (- , * , 1. )
    if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const isOrdered = /^\d+\.\s+/.test(trimmed);
      const listItems: string[] = [];

      while (
        i < lines.length &&
        ((isOrdered && /^\d+\.\s+/.test(lines[i].trim())) ||
          (!isOrdered && /^[-*]\s+/.test(lines[i].trim())))
      ) {
        const itemText = isOrdered
          ? lines[i].trim().replace(/^\d+\.\s+/, "")
          : lines[i].trim().replace(/^[-*]\s+/, "");
        listItems.push(itemText);
        i++;
      }

      if (isOrdered) {
        elements.push(
          <ol key={`ol-${i}`} className="my-3 list-decimal pl-6 space-y-1 text-text-primary text-[14px] leading-6 marker:text-text-muted">
            {listItems.map((item, idx) => (
              <li key={idx}>{renderInlineFormatting(item)}</li>
            ))}
          </ol>
        );
      } else {
        elements.push(
          <ul key={`ul-${i}`} className="my-3 list-disc pl-6 space-y-1 text-text-primary text-[14px] leading-6 marker:text-text-muted">
            {listItems.map((item, idx) => (
              <li key={idx}>{renderInlineFormatting(item)}</li>
            ))}
          </ul>
        );
      }
      continue;
    }

    // 7. Regular Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("#") &&
      !lines[i].trim().startsWith("```") &&
      !lines[i].trim().startsWith("|") &&
      !lines[i].trim().startsWith(">") &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(\*\*\*|---|___)$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i++;
    }

    if (paraLines.length > 0) {
      elements.push(
        <p key={`p-${i}`} className="text-text-primary text-[14px] leading-6 my-3 font-sans">
          {renderInlineFormatting(paraLines.join(" "))}
        </p>
      );
    }
  }

  return <div className="space-y-1">{elements}</div>;
}

/**
 * Renders Markdown content while intercepting and rendering ```mermaid ... ``` code blocks
 * with our interactive MermaidViewer (supporting zoom, copy, fullscreen, and custom shapes),
 * and renders formatted tables, headings, lists, code, and inline elements.
 */
export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, theme = "dark" }) => {
  const parts = React.useMemo(() => {
    const segments: Array<{ type: "text" | "mermaid"; content: string; title?: string }> = [];
    const regex = /```mermaid\s*([\s\S]*?)```/g;

    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(content)) !== null) {
      if (match.index > lastIndex) {
        segments.push({
          type: "text",
          content: content.slice(lastIndex, match.index),
        });
      }

      // Check if preceding lines had a header
      const preText = content.slice(Math.max(0, match.index - 80), match.index);
      const headerMatch = preText.match(/###+\s*([^\n]+)\s*$/);

      segments.push({
        type: "mermaid",
        content: match[1].trim(),
        title: headerMatch ? headerMatch[1].trim() : undefined,
      });

      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < content.length) {
      segments.push({
        type: "text",
        content: content.slice(lastIndex),
      });
    }

    return segments;
  }, [content]);

  return (
    <div className="space-y-4">
      {parts.map((part, idx) => {
        if (part.type === "mermaid") {
          return <MermaidViewer key={idx} code={part.content} title={part.title} theme={theme} />;
        }

        return <div key={idx}>{renderMarkdownBlocks(part.content, theme)}</div>;
      })}
    </div>
  );
};
