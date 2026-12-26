const nodeRoleStyles: Record<string, { className: string; label: string }> = {
  entry: { className: "atlas-role-entry", label: "Entry" },
  requests: { className: "atlas-role-request", label: "Handler" },
  api: { className: "atlas-role-request", label: "Handler" },
  logic: { className: "atlas-role-logic", label: "Service" },
  data: { className: "atlas-role-data", label: "Data" },
  ui: { className: "atlas-role-ui", label: "UI" },
  jobs: { className: "atlas-role-job", label: "Job" },
};

export function getNodeRoleStyle(role?: string) {
  return role ? nodeRoleStyles[role.trim().toLowerCase()] : undefined;
}
