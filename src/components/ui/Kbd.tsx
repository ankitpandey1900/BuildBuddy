import React from "react";
import { cn } from "@/lib/utils";

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
}

export const Kbd: React.FC<KbdProps> = ({ children, className, ...props }) => {
  return (
    <kbd
      className={cn(
        "inline-flex items-center justify-center font-sans font-medium text-[11px] leading-tight px-1.5 py-0.5 rounded-[5px] bg-elevated text-text-muted select-none",
        className
      )}
      {...props}
    >
      {children}
    </kbd>
  );
};
