import React from "react";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  type HTMLMotionProps,
} from "framer-motion";
import { cn } from "@/lib/utils";

export const WORKBENCH_TRANSITION = {
  duration: 0.14,
  ease: [0.16, 1, 0.3, 1] as const,
};

export const WorkbenchMotionConfig: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
};

export interface MotionFadeProps extends HTMLMotionProps<"div"> {
  children: React.ReactNode;
}

export const MotionFade = React.forwardRef<HTMLDivElement, MotionFadeProps>(
  ({ className, children, transition, ...props }, ref) => (
    <motion.div
      ref={ref}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={transition ?? WORKBENCH_TRANSITION}
      className={cn(className)}
      {...props}
    >
      {children}
    </motion.div>
  )
);
MotionFade.displayName = "MotionFade";

export interface MotionDrawerProps extends HTMLMotionProps<"div"> {
  direction?: "right" | "bottom";
  children: React.ReactNode;
}

export const MotionDrawer = React.forwardRef<HTMLDivElement, MotionDrawerProps>(
  ({ direction = "right", className, children, transition, ...props }, ref) => {
    const offset = direction === "right" ? { x: 10, y: 0 } : { x: 0, y: 10 };
    return (
      <motion.div
        ref={ref}
        initial={{ opacity: 0, ...offset }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        exit={{ opacity: 0, ...offset }}
        transition={transition ?? WORKBENCH_TRANSITION}
        className={cn(className)}
        {...props}
      >
        {children}
      </motion.div>
    );
  }
);
MotionDrawer.displayName = "MotionDrawer";

export const MotionDialogSurface = React.forwardRef<HTMLDivElement, MotionFadeProps>(
  ({ className, children, transition, ...props }, ref) => (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, scale: 0.98, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98, y: 4 }}
      transition={transition ?? WORKBENCH_TRANSITION}
      className={cn(className)}
      {...props}
    >
      {children}
    </motion.div>
  )
);
MotionDialogSurface.displayName = "MotionDialogSurface";

export interface MotionProgressBarProps {
  percent: number | null;
  className?: string;
}

export const MotionProgressBar: React.FC<MotionProgressBarProps> = ({
  percent,
  className,
}) => {
  return (
    <div
      className={cn(
        "w-full h-0.5 bg-border-subtle rounded-full overflow-hidden relative",
        className
      )}
    >
      {percent !== null ? (
        <motion.div
          className="h-full bg-status-success-text rounded-full"
          initial={{ width: 0 }}
          animate={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
          transition={{ duration: 0.2, ease: "easeOut" }}
        />
      ) : (
        <motion.div
          className="h-full bg-status-success-text w-1/3 rounded-full"
          initial={{ x: "-100%" }}
          animate={{ x: "300%" }}
          transition={{ duration: 1.4, repeat: Infinity, ease: "linear" }}
        />
      )}
    </div>
  );
};

export { AnimatePresence, motion };
