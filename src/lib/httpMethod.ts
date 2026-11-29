export function getHttpMethodBadgeClass(method: string): string {
  switch (method.toUpperCase()) {
    case "GET":
      return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25";
    case "POST":
      return "bg-blue-500/12 text-blue-700 dark:text-blue-400 border-blue-500/25";
    case "PUT":
    case "PATCH":
      return "bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25";
    case "DELETE":
      return "bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25";
    case "HEAD":
    case "OPTIONS":
      return "bg-violet-500/12 text-violet-700 dark:text-violet-400 border-violet-500/25";
    default:
      return "bg-elevated text-text-secondary border-border-default";
  }
}
