import React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  size?: "sm" | "md";
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, size = "md", children, ...props }, ref) => {
    const sizeClasses = {
      sm: "h-7 text-caption pl-2.5 pr-7",
      md: "h-8 text-body pl-2.5 pr-8",
    };

    return (
      <div className="relative flex items-center w-full">
        <select
          ref={ref}
          className={cn(
            "w-full appearance-none bg-elevated border border-border-default rounded-sm text-text-primary transition-colors duration-150 focus-ring cursor-pointer font-sans disabled:opacity-50 disabled:cursor-not-allowed",
            sizeClasses[size],
            className
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown className="w-3.5 h-3.5 text-text-muted pointer-events-none absolute right-2" />
      </div>
    );
  }
);
Select.displayName = "Select";
