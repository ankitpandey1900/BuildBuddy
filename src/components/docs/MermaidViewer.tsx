import React, { useState, useRef, useEffect, useCallback, useId } from "react";
import mermaid from "mermaid";
import {
  Maximize2,
  Minimize2,
  Copy,
  Check,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Scan,
  Code2,
  Eye,
  AlertTriangle,
} from "lucide-react";

export interface MermaidViewerProps {
  code: string;
  title?: string;
  theme?: "dark" | "light";
  heightClassName?: string;
  className?: string;
  knownNodeIds?: string[];
  selectedNodeMermaidId?: string | null;
  onNodeClick?: (mermaidNodeId: string) => void;
  toolbarExtra?: React.ReactNode;
  canvasContainerRef?: React.RefObject<HTMLDivElement | null>;
  enableWheelZoom?: boolean;
  chrome?: "card" | "studio";
  telemetryText?: string;
}

let lastConfiguredTheme: "dark" | "light" | null = null;

function ensureMermaidInitialized(theme: "dark" | "light") {
  if (lastConfiguredTheme === theme) return;
  const isLight = theme === "light";
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    maxEdges: 1000,
    maxTextSize: 250000,
    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    flowchart: {
      curve: "basis",
      htmlLabels: false,
      padding: 16,
      nodeSpacing: 44,
      rankSpacing: 56,
    },
    themeVariables: isLight
      ? {
        darkMode: false,
        background: "#F3F4F6",
        primaryColor: "#FFFFFF",
        primaryTextColor: "#0F172A",
        primaryBorderColor: "#475569",
        textColor: "#0F172A",
        nodeTextColor: "#0F172A",
        lineColor: "#1E293B",
        arrowheadColor: "#1E293B",
        secondaryColor: "#F1F5F9",
        tertiaryColor: "#E2E8F0",
        clusterBkg: "#EAEEF4",
        clusterBorder: "#94A3B8",
        titleColor: "#0F172A",
        edgeLabelBackground: "#FFFFFF",
        labelTextColor: "#0F172A",
        labelBoxBkgColor: "#FFFFFF",
        labelBoxBorderColor: "#94A3B8",
        classText: "#0F172A",
        mainBkg: "#FFFFFF",
        nodeBorder: "#475569",
        attributeBackgroundColorOdd: "#FFFFFF",
        attributeBackgroundColorEven: "#F1F5F9",
        fontSize: "12.5px",
      }
      : {
        darkMode: true,
        background: "#0D1117",
        primaryColor: "#161B22",
        primaryTextColor: "#E6EDF3",
        primaryBorderColor: "#4B5563",
        textColor: "#E6EDF3",
        nodeTextColor: "#E6EDF3",
        lineColor: "#9CA3AF",
        arrowheadColor: "#9CA3AF",
        secondaryColor: "#1C2128",
        tertiaryColor: "#21262D",
        clusterBkg: "#14181F",
        clusterBorder: "#30363D",
        titleColor: "#E6EDF3",
        edgeLabelBackground: "#0D1117",
        labelTextColor: "#E6EDF3",
        labelBoxBkgColor: "#161B22",
        labelBoxBorderColor: "#3D444D",
        classText: "#E6EDF3",
        mainBkg: "#161B22",
        nodeBorder: "#4B5563",
        attributeBackgroundColorOdd: "#161B22",
        attributeBackgroundColorEven: "#1C2128",
        fontSize: "12.5px",
      },
    themeCSS: isLight
      ? `
        .node rect, .node circle, .node ellipse, .node polygon, .node path { stroke-width: 1.5px !important; }
        .cluster rect { stroke-width: 1.25px !important; }
        .cluster-label text, .cluster-label span { font-weight: 600 !important; fill: #0F172A !important; color: #0F172A !important; }
        .edgePath .path, .flowchart-link, .relation { stroke: #1E293B !important; stroke-width: 1.6px !important; }
        .marker, marker path { fill: #1E293B !important; stroke: #1E293B !important; }
        .edgeLabel rect { fill: #FFFFFF !important; stroke: #CBD5E1 !important; stroke-width: 1px !important; rx: 3px; }
        .edgeLabel text, .edgeLabel tspan { fill: #0F172A !important; font-weight: 500 !important; }
      `
      : `
        .node rect, .node circle, .node ellipse, .node polygon, .node path { stroke-width: 1.4px !important; }
        .edgePath .path, .flowchart-link, .relation { stroke-width: 1.5px !important; }
        .cluster-label text, .cluster-label span { font-weight: 600 !important; }
      `,
  });
  lastConfiguredTheme = theme;
}

function matchMermaidElementToNodeId(
  el: Element | null,
  knownNodeIds?: string[]
): string | null {
  if (!el || !knownNodeIds || knownNodeIds.length === 0) return null;
  let cur: Element | null = el;
  while (cur && cur.tagName.toLowerCase() !== "svg") {
    const dataId = cur.getAttribute("data-id");
    if (dataId && knownNodeIds.includes(dataId)) {
      return dataId;
    }
    const rawId = cur.getAttribute("id") ?? "";
    if (rawId) {
      // Mermaid formats node group IDs like:
      // - flowchart-<id>-<n>
      // - classId-<id>-<n>
      // - entity-<id>-<n>
      const sorted = [...knownNodeIds].sort((a, b) => b.length - a.length);
      for (const candidate of sorted) {
        if (
          rawId === candidate ||
          rawId.startsWith(`flowchart-${candidate}-`) ||
          rawId.startsWith(`classId-${candidate}-`) ||
          rawId.startsWith(`entity-${candidate}-`)
        ) {
          return candidate;
        }
      }
    }
    cur = cur.parentElement;
  }
  return null;
}

let renderCounter = 0;

/** Renders Mermaid code to an SVG string (used for exported reports). */
export async function renderMermaidSvg(code: string, theme: "dark" | "light" = "light"): Promise<string> {
  ensureMermaidInitialized(theme);
  renderCounter += 1;
  const { svg } = await mermaid.render(`bb-export-${renderCounter}`, code);
  return svg;
}

export const MermaidViewer: React.FC<MermaidViewerProps> = ({
  code,
  title,
  theme = "dark",
  heightClassName = "h-[460px]",
  className = "",
  knownNodeIds,
  selectedNodeMermaidId,
  onNodeClick,
  toolbarExtra,
  canvasContainerRef,
  enableWheelZoom = false,
  chrome = "card",
  telemetryText,
}) => {
  const uniqueId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [viewMode, setViewMode] = useState<"diagram" | "source">("diagram");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [renderedSvg, setRenderedSvg] = useState<string>("");
  const [renderError, setRenderError] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState<boolean>(false);

  const transformRef = useRef({ zoom: 1, pan: { x: 0, y: 0 } });
  transformRef.current = { zoom, pan };

  const dragStartRef = useRef({ x: 0, y: 0 });
  const dragMovedRef = useRef(false);
  const internalViewportRef = useRef<HTMLDivElement>(null);
  const svgHostRef = useRef<HTMLDivElement>(null);
  const renderSeqRef = useRef(0);

  const setViewportRef = useCallback(
    (node: HTMLDivElement | null) => {
      (internalViewportRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
      if (canvasContainerRef) {
        (canvasContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
      }
    },
    [canvasContainerRef]
  );

  useEffect(() => {
    const trimmed = code.trim();
    if (!trimmed) {
      setRenderedSvg("");
      setRenderError(null);
      setIsRendering(false);
      return;
    }

    let cancelled = false;
    const seq = ++renderSeqRef.current;
    setIsRendering(true);
    setRenderError(null);

    ensureMermaidInitialized(theme);

    const renderId = `bb-mmd-${uniqueId}-${seq}`;
    mermaid
      .render(renderId, trimmed)
      .then(({ svg }) => {
        if (cancelled || seq !== renderSeqRef.current) return;
        setRenderedSvg(svg);
        setRenderError(null);
      })
      .catch((err) => {
        if (cancelled || seq !== renderSeqRef.current) return;
        const message =
          err instanceof Error ? err.message : typeof err === "string" ? err : "Mermaid render failed";
        setRenderedSvg("");
        setRenderError(message);
      })
      .finally(() => {
        if (!cancelled && seq === renderSeqRef.current) {
          setIsRendering(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [code, theme, uniqueId]);

  useEffect(() => {
    const host = svgHostRef.current;
    if (!host) return;
    const svg = host.querySelector("svg");
    if (!svg) return;

    svg.setAttribute("data-mermaid-svg", "true");
    svg.style.maxWidth = "none";
    svg.style.display = "block";
    const vb = svg.getAttribute("viewBox")?.split(/[\s,]+/).map(Number);
    if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      svg.setAttribute("width", String(vb[2]));
      svg.setAttribute("height", String(vb[3]));
      svg.style.width = `${vb[2]}px`;
      svg.style.height = `${vb[3]}px`;
    }

    // Highlight selected node subtly with crisp outline
    const allNodes = svg.querySelectorAll("g.node, g.classGroup, g[id^='entity-']");
    allNodes.forEach((g) => {
      const matched = matchMermaidElementToNodeId(g, knownNodeIds);
      if (onNodeClick && matched) {
        (g as HTMLElement).style.cursor = "pointer";
      }
      if (selectedNodeMermaidId && matched === selectedNodeMermaidId) {
        g.setAttribute("data-selected", "true");
        (g as HTMLElement).style.outline = "2px solid var(--accent)";
        (g as HTMLElement).style.outlineOffset = "2px";
      } else {
        g.removeAttribute("data-selected");
        (g as HTMLElement).style.outline = "";
        (g as HTMLElement).style.outlineOffset = "";
      }
    });
  }, [renderedSvg, knownNodeIds, selectedNodeMermaidId, onNodeClick]);

  const handleCopy = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const fitToScreen = useCallback(() => {
    const container = internalViewportRef.current;
    const svg = svgHostRef.current?.querySelector("svg");
    if (!container || !svg) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const vb = svg.getAttribute("viewBox")?.split(/[\s,]+/).map(Number);
    const svgW = (vb && vb.length === 4 && vb[2] > 0 ? vb[2] : svg.getBoundingClientRect().width) || 600;
    const svgH = (vb && vb.length === 4 && vb[3] > 0 ? vb[3] : svg.getBoundingClientRect().height) || 400;
    const cw = Math.max(container.clientWidth - 48, 200);
    const ch = Math.max(container.clientHeight - 48, 160);
    const maxAutoScale = chrome === "studio" ? 2.4 : 1.6;
    const scale = Math.min(cw / svgW, ch / svgH, maxAutoScale);
    setZoom(Math.max(0.15, Number(scale.toFixed(2))));
    setPan({ x: 0, y: 0 });
  }, [chrome]);

  useEffect(() => {
    if (!renderedSvg) return;
    if (chrome === "studio") {
      // Wait one frame so rendered SVG viewBox dimensions and viewport size are measurable
      const raf = requestAnimationFrame(() => {
        fitToScreen();
      });
      return () => cancelAnimationFrame(raf);
    }
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [renderedSvg, chrome, fitToScreen]);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    dragMovedRef.current = false;
    dragStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    const nextX = e.clientX - dragStartRef.current.x;
    const nextY = e.clientY - dragStartRef.current.y;
    if (Math.abs(nextX - pan.x) > 3 || Math.abs(nextY - pan.y) > 3) {
      dragMovedRef.current = true;
    }
    setPan({ x: nextX, y: nextY });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleCanvasClick = (e: React.MouseEvent) => {
    if (dragMovedRef.current || !onNodeClick) return;
    const matched = matchMermaidElementToNodeId(e.target as Element | null, knownNodeIds);
    if (matched) {
      onNodeClick(matched);
    }
  };

  useEffect(() => {
    if (viewMode !== "diagram") return;
    const viewport = internalViewportRef.current;
    if (!viewport) return;

    const handleNativeWheel = (e: WheelEvent) => {
      const isPinchOrCtrl = e.ctrlKey || e.metaKey;
      const wheelZoomActive = enableWheelZoom || isFullscreen;
      if (!isPinchOrCtrl && !wheelZoomActive) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      const scaleUnit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 200 : 1;
      const dx = e.deltaX * scaleUnit;
      const dy = e.deltaY * scaleUnit;
      const { zoom: curZoom, pan: curPan } = transformRef.current;

      // Two-finger horizontal swipe or Shift+wheel pans without changing zoom
      if (
        !isPinchOrCtrl &&
        (e.shiftKey || (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 0))
      ) {
        const nextPan = { x: curPan.x - dx, y: curPan.y - (e.shiftKey ? dy : 0) };
        transformRef.current = { zoom: curZoom, pan: nextPan };
        setPan(nextPan);
        return;
      }

      if (dy === 0) return;

      // Trackpad pinch (ctrlKey) fires small deltaY values; scale smoothly around cursor
      const sensitivity = isPinchOrCtrl ? 0.012 : 0.003;
      const factor = Math.exp(-dy * sensitivity);
      const nextZoom = Math.max(0.15, Math.min(8, Number((curZoom * factor).toFixed(3))));
      if (nextZoom === curZoom) return;

      const rect = viewport.getBoundingClientRect();
      let nextPan = curPan;
      if (rect.width > 0 && rect.height > 0 && e.clientX !== 0 && e.clientY !== 0) {
        const offsetX = e.clientX - (rect.left + rect.width / 2);
        const offsetY = e.clientY - (rect.top + rect.height / 2);
        const ratio = nextZoom / curZoom;
        nextPan = {
          x: offsetX - ratio * (offsetX - curPan.x),
          y: offsetY - ratio * (offsetY - curPan.y),
        };
      }

      transformRef.current = { zoom: nextZoom, pan: nextPan };
      setZoom(nextZoom);
      setPan(nextPan);
    };

    viewport.addEventListener("wheel", handleNativeWheel, { passive: false });
    return () => {
      viewport.removeEventListener("wheel", handleNativeWheel);
    };
  }, [viewMode, enableWheelZoom, isFullscreen]);

  const simplifiedNote = React.useMemo(() => {
    const match = code.match(/^\s*%%\s*(Simplified:[^\r\n]+)/m);
    return match ? match[1].trim() : null;
  }, [code]);

  const isStudio = chrome === "studio";

  const modeButtons = (
    <div className="flex items-center bg-canvas border border-border-default rounded p-0.5">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setViewMode("diagram");
        }}
        className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition-colors ${viewMode === "diagram"
          ? "bg-elevated text-text-primary font-semibold"
          : "text-text-muted hover:text-text-primary"
          }`}
        title="Rendered Diagram"
      >
        <Eye className="w-3 h-3" />
        <span>Diagram</span>
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setViewMode("source");
        }}
        className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] transition-colors ${viewMode === "source"
          ? "bg-elevated text-text-primary font-semibold"
          : "text-text-muted hover:text-text-primary"
          }`}
        title="Mermaid Source"
      >
        <Code2 className="w-3 h-3" />
        <span>Source</span>
      </button>
    </div>
  );

  return (
    <div
      data-testid="mermaid-viewer"
      className={`flex flex-col bg-canvas overflow-hidden ${isFullscreen
        ? "fixed inset-0 z-50 border-0"
        : isStudio
          ? `border-0 rounded-none my-0 ${className}`
          : `border border-border-default rounded-md my-2 ${className}`
        }`}
    >
      {/* Header Toolbar (Compact card mode only; Studio mode uses floating HUD telemetry) */}
      {!isStudio && (
        <div className="flex items-center justify-between px-3 py-1.5 bg-surface border-b border-border-default text-xs font-mono gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary truncate">
              {title || "Mermaid Diagram"}
            </span>
            {simplifiedNote && (
              <span
                className="px-1.5 py-0.5 rounded border border-border-default bg-canvas text-[10px] text-text-muted flex-shrink-0"
                title={simplifiedNote}
              >
                Simplified
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {toolbarExtra}
            {modeButtons}
            <button
              type="button"
              onClick={handleCopy}
              className="p-1.5 rounded border border-border-default text-text-muted hover:text-text-primary hover:bg-hover transition-colors"
              title="Copy Mermaid Syntax"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-status-success" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((f) => !f)}
              className="p-1.5 rounded border border-border-default text-text-muted hover:text-text-primary hover:bg-hover transition-colors"
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {viewMode === "source" ? (
        <div
          className={`relative overflow-auto bg-canvas p-5 font-mono text-xs text-text-secondary select-text ${isFullscreen ? "flex-1" : heightClassName
            }`}
        >
          {isStudio && (
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-border-subtle">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                {title || "Mermaid Source"}
              </span>
              <div className="flex items-center gap-1.5">
                {modeButtons}
                <button
                  type="button"
                  onClick={handleCopy}
                  className="p-1.5 rounded border border-border-default text-text-muted hover:text-text-primary hover:bg-hover"
                  title="Copy Mermaid Syntax"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-status-success" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          )}
          <pre data-testid="mermaid-source-code" className="whitespace-pre-wrap leading-relaxed">
            {code}
          </pre>
        </div>
      ) : (
        <div
          ref={setViewportRef}
          data-testid="mermaid-viewport"
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onClick={handleCanvasClick}
          className={`relative overflow-hidden bg-canvas select-none ${isDragging ? "cursor-grabbing" : "cursor-grab"
            } ${isFullscreen ? "flex-1" : heightClassName}`}
          style={{
            touchAction: enableWheelZoom || isFullscreen ? "none" : "pan-y",
            backgroundImage:
              theme === "light"
                ? "radial-gradient(rgba(15,23,42,0.13) 1px, transparent 1px)"
                : "radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)",
            backgroundSize: "16px 16px",
          }}
        >
          {/* Studio Top-Left Telemetry Readout */}
          {isStudio && (
            <div className="absolute top-3 left-3 z-10 flex items-center gap-2 px-2.5 py-1 bg-surface border border-border-strong rounded text-[11px] font-mono select-none shadow-xs">
              <span className="font-semibold uppercase tracking-wider text-text-primary">
                {title || "Mermaid Diagram"}
              </span>
              {telemetryText && (
                <>
                  <span className="text-border-strong">|</span>
                  <span className="text-text-muted tabular-nums">{telemetryText}</span>
                </>
              )}
              {simplifiedNote && (
                <span
                  className="px-1.5 py-0.2 rounded border border-border-default bg-canvas text-[10px] text-text-muted"
                  title={simplifiedNote}
                >
                  Simplified
                </span>
              )}
            </div>
          )}

          {renderError ? (
            <div
              data-testid="mermaid-render-error"
              className="flex flex-col items-start justify-center h-full p-6 max-w-2xl mx-auto gap-3 font-mono text-xs"
            >
              <div className="flex items-center gap-2 text-status-error font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Unable to render Mermaid syntax</span>
              </div>
              <p className="text-text-muted text-[11px]">{renderError}</p>
              <pre className="w-full max-h-56 overflow-auto p-3 rounded border border-border-default bg-surface text-text-secondary text-[11px]">
                {code}
              </pre>
            </div>
          ) : (
            <div
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: "center center",
              }}
              className="w-full h-full flex items-center justify-center"
            >
              {isRendering && !renderedSvg ? (
                <div className="font-mono text-xs text-text-muted">Rendering diagram...</div>
              ) : (
                <div
                  ref={svgHostRef}
                  data-testid="mermaid-svg-host"
                  className="shrink-0"
                  dangerouslySetInnerHTML={{ __html: renderedSvg }}
                />
              )}
            </div>
          )}

          {/* Bottom-right Precision Workbench HUD Dock */}
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute bottom-3 right-3 flex items-center bg-surface border border-border-strong rounded px-1.5 py-1 gap-1 font-mono text-[11px] z-10 select-none shadow-xs"
          >
            {isStudio && (
              <>
                {modeButtons}
                <div className="w-[1px] h-4 bg-border-subtle mx-0.5" />
              </>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fitToScreen();
              }}
              className="flex items-center gap-1 px-1.5 py-0.5 hover:bg-hover rounded text-text-secondary hover:text-text-primary"
              title="Fit to Screen"
            >
              <Scan className="w-3.5 h-3.5" />
              <span>Fit</span>
            </button>

            <div className="w-[1px] h-4 bg-border-subtle" />

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoom((z) => Math.max(0.15, Number((z - 0.25).toFixed(2))));
              }}
              className="p-1 hover:bg-hover rounded text-text-muted hover:text-text-primary"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>

            <input
              type="range"
              aria-label="Zoom Level"
              min={0.15}
              max={8}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              className="w-20 accent-accent cursor-pointer"
            />

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoom((z) => (z >= 2 ? 1 : Number(Math.min(8, z * 1.5).toFixed(2))));
              }}
              className="px-1 text-[11px] text-text-primary tabular-nums w-12 text-center hover:bg-hover rounded py-0.5"
              title="Zoom readout (click to step / reset 100%)"
            >
              {Math.round(zoom * 100)}%
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoom((z) => Math.min(8, Number((z + 0.25).toFixed(2))));
              }}
              className="p-1 hover:bg-hover rounded text-text-muted hover:text-text-primary"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            <div className="w-[1px] h-4 bg-border-subtle" />

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="p-1 hover:bg-hover rounded text-text-muted hover:text-text-primary"
              title="Reset Zoom & Pan"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            {isStudio && (
              <>
                <div className="w-[1px] h-4 bg-border-subtle" />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCopy();
                  }}
                  className="p-1 hover:bg-hover rounded text-text-muted hover:text-text-primary"
                  title="Copy Mermaid Syntax"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-status-success" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsFullscreen((f) => !f);
                  }}
                  className="p-1 hover:bg-hover rounded text-text-muted hover:text-text-primary"
                  title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                >
                  {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
