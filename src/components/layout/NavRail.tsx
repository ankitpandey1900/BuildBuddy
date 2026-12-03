import React, { useState } from "react";
import {
  LayoutDashboard,
  FolderTree,
  GitGraph,
  Boxes,
  Network,
  Database,
  Code2,
  ShieldAlert,
  FileBarChart,
  BookOpen,
  PanelLeftClose,
  PanelLeft,
} from "lucide-react";
import type { ViewType } from "@/types/ipc";
import { Tooltip } from "@/components/ui/Tooltip";

export interface NavRailBadge {
  count: number;
  title?: string;
}

export interface NavRailProps {
  activeView: ViewType;
  onSelectView: (view: ViewType) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  badges?: Partial<Record<ViewType, NavRailBadge>>;
}

interface NavItem {
  id: ViewType;
  label: string;
  icon: React.ReactNode;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: "Explore",
    items: [
      { id: "overview", label: "Overview", icon: <LayoutDashboard className="w-4 h-4" strokeWidth={1.75} /> },
      { id: "explorer", label: "Explorer", icon: <FolderTree className="w-4 h-4" strokeWidth={1.75} /> },
    ],
  },
  {
    title: "Analyze",
    items: [
      { id: "architecture", label: "Architecture", icon: <GitGraph className="w-4 h-4" strokeWidth={1.75} /> },
      { id: "dependencies", label: "Dependencies", icon: <Boxes className="w-4 h-4" strokeWidth={1.75} /> },
      { id: "intelligence", label: "Code Intel", icon: <Code2 className="w-4 h-4" strokeWidth={1.75} /> },
      { id: "apis", label: "APIs", icon: <Network className="w-4 h-4" strokeWidth={1.75} /> },
      { id: "database", label: "Database", icon: <Database className="w-4 h-4" strokeWidth={1.75} /> },
    ],
  },
  {
    title: "Document",
    items: [
      { id: "documentation", label: "Documentation", icon: <BookOpen className="w-4 h-4" strokeWidth={1.75} /> },
      { id: "security", label: "Security", icon: <ShieldAlert className="w-4 h-4" strokeWidth={1.75} /> },
      { id: "reports", label: "Reports", icon: <FileBarChart className="w-4 h-4" strokeWidth={1.75} /> },
    ],
  },
];

export const NavRail: React.FC<NavRailProps> = ({
  activeView,
  onSelectView,
  isCollapsed: controlledCollapsed,
  onToggleCollapse: controlledToggle,
  badges,
}) => {
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const isCollapsed = controlledCollapsed !== undefined ? controlledCollapsed : internalCollapsed;
  const toggleCollapse = controlledToggle || (() => setInternalCollapsed((prev) => !prev));

  return (
    <aside
      aria-label="Main Navigation Sidebar"
      data-testid="app-sidebar"
      className={`bg-sidebar border-r border-border-subtle flex flex-col pt-3 pb-2 select-none flex-shrink-0 z-30 transition-[width] duration-200 ease-out ${
        isCollapsed ? "w-14" : "w-56"
      }`}
    >
      {/* Top Brand Header */}
      <div className={`flex items-center px-4 pb-3 flex-shrink-0 ${isCollapsed ? "justify-center px-0" : "justify-between"}`}>
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 flex items-center justify-center flex-shrink-0">
            <img src="/app-icon.png" alt="BuildBuddy" className="w-full h-full object-contain" />
          </div>
          {!isCollapsed && (
            <span className="font-semibold text-subheading text-text-primary leading-none">
              BuildBuddy
            </span>
          )}
        </div>
      </div>

      {/* Groups & Navigation Items */}
      <nav className="flex-1 min-h-0 flex flex-col gap-5 px-2.5 w-full overflow-y-auto">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="flex flex-col gap-0.5">
            {/* Group Title (hidden when collapsed) */}
            {!isCollapsed && (
              <div className="px-2.5 pb-1 text-meta font-semibold text-text-muted select-none">
                {group.title}
              </div>
            )}

            {/* Group Items */}
            {group.items.map((item) => {
              const isActive = activeView === item.id;
              const badge = badges?.[item.id];

              const buttonElement = (
                <button
                  key={item.id}
                  onClick={() => onSelectView(item.id)}
                  title={isCollapsed ? item.label : badge?.title}
                  aria-label={item.label}
                  aria-current={isActive ? "page" : undefined}
                  className={`w-full flex items-center rounded-md transition-colors duration-150 ease-out focus-ring cursor-pointer ${
                    isCollapsed
                      ? "h-9 justify-center px-0"
                      : "h-8 px-2.5 gap-2.5 text-left"
                  } ${
                    isActive
                      ? "bg-active text-text-primary font-medium"
                      : "text-text-primary hover:bg-hover font-normal"
                  }`}
                >
                  <span className={`flex-shrink-0 flex items-center justify-center ${isActive ? "text-accent-text" : "text-accent-text/80"}`}>
                    {item.icon}
                  </span>
                  {!isCollapsed && (
                    <>
                      <span className="truncate text-body leading-none flex-1">
                        {item.label}
                      </span>
                      {badge !== undefined && (
                        <span className="text-meta text-text-muted tabular-nums shrink-0">
                          {badge.count.toLocaleString()}
                        </span>
                      )}
                    </>
                  )}
                </button>
              );

              if (isCollapsed) {
                return (
                  <Tooltip key={item.id} content={item.label} side="right">
                    {buttonElement}
                  </Tooltip>
                );
              }

              return buttonElement;
            })}
          </div>
        ))}
      </nav>

      {/* Collapse / Expand Toggle Button at Bottom */}
      <div className="pt-2 px-2.5 flex items-center">
        <button
          type="button"
          onClick={toggleCollapse}
          aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`w-full h-8 flex items-center rounded-md hover:bg-hover text-text-muted hover:text-text-primary transition-colors duration-150 focus-ring cursor-pointer ${
            isCollapsed ? "justify-center" : "px-2.5 gap-2"
          }`}
          title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {isCollapsed ? (
            <PanelLeft className="w-4 h-4 flex-shrink-0" />
          ) : (
            <>
              <PanelLeftClose className="w-4 h-4 flex-shrink-0" />
              <span className="text-body truncate">Collapse</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
};
