/** Text color for an HTTP method label, from the system status palette. */
export function getHttpMethodBadgeClass(method: string): string {
  switch (method.toUpperCase()) {
    case "GET":
      return "text-status-success-text";
    case "POST":
      return "text-accent-text";
    case "PUT":
    case "PATCH":
      return "text-status-warning-text";
    case "DELETE":
      return "text-status-danger-text";
    case "HEAD":
    case "OPTIONS":
      return "text-[color:var(--domain-shared-border)]";
    default:
      return "text-text-secondary";
  }
}
