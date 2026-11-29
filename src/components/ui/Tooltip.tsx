import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

const TooltipProvider = TooltipPrimitive.Provider;
const TooltipRoot = TooltipPrimitive.Root;
const TooltipTrigger = TooltipPrimitive.Trigger;
const TooltipPortal = TooltipPrimitive.Portal;

const TooltipContent = React.forwardRef<
  React.ElementRef<typeof TooltipPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(({ className, sideOffset = 4, ...props }, ref) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cn(
        "z-50 overflow-hidden rounded-sm border border-border-default bg-elevated px-2 py-1 text-[11px] font-sans font-medium text-text-primary shadow-menu animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        className
      )}
      {...props}
    />
  </TooltipPrimitive.Portal>
));
TooltipContent.displayName = TooltipPrimitive.Content.displayName;

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactElement;
  side?: "top" | "bottom" | "left" | "right";
  className?: string;
  wrapperClassName?: string;
  delayMs?: number;
}

const HasRootTooltipProviderContext = React.createContext(false);

export const WorkbenchTooltipProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <HasRootTooltipProviderContext.Provider value={true}>
    <TooltipProvider delayDuration={250}>{children}</TooltipProvider>
  </HasRootTooltipProviderContext.Provider>
);

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  side = "top",
  className,
  delayMs = 250,
}) => {
  const hasRootProvider = React.useContext(HasRootTooltipProviderContext);
  if (!content) return children;
  const node = (
    <TooltipRoot delayDuration={delayMs}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} className={className}>
        {content}
      </TooltipContent>
    </TooltipRoot>
  );
  return hasRootProvider ? node : <TooltipProvider delayDuration={delayMs}>{node}</TooltipProvider>;
};

export {
  TooltipRoot,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
  TooltipPortal,
};
