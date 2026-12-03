import React from "react";
import { cn } from "@/lib/utils";

export interface SegmentItem<T extends string = string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

export interface SegmentedControlProps<T extends string = string> {
  items: SegmentItem<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
  ariaLabel?: string;
}

export function SegmentedControl<T extends string = string>({
  items,
  value,
  onChange,
  size = "md",
  className,
  ariaLabel = "Segmented control",
}: SegmentedControlProps<T>) {
  const containerSizeClasses = {
    sm: "p-0.5 gap-0.5 h-7",
    md: "p-0.5 gap-0.5 h-8",
  };

  const itemSizeClasses = {
    sm: "text-meta h-6 px-2.5 rounded-[6px]",
    md: "text-body h-7 px-3 rounded-[6px]",
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center bg-elevated rounded-md select-none",
        containerSizeClasses[size],
        className
      )}
    >
      {items.map((item) => {
        const isSelected = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={cn(
              "inline-flex items-center justify-center font-sans font-medium transition-colors duration-150 ease-out focus-ring cursor-pointer whitespace-nowrap",
              itemSizeClasses[size],
              isSelected
                ? "bg-surface dark:bg-white/[0.16] text-text-primary shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)]"
                : "text-text-secondary hover:text-text-primary"
            )}
          >
            {item.icon && <span className="mr-1.5 flex-shrink-0 flex items-center">{item.icon}</span>}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={cn(
                  "ml-1.5 text-meta font-normal tabular-nums text-text-muted",
                  isSelected ? "text-text-secondary" : "text-text-muted"
                )}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
