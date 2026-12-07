export const clientTabs = [
  { label: "Home", href: "#/client" },
  { label: "Tasks", href: "#/client/tasks" },
  { label: "Reports", href: "#/client/reports" },
] as const;

export function clientTaskUrl(therapistId: string, taskId?: string) {
  const group = `#/client/tasks/${encodeURIComponent(therapistId)}`;
  return taskId ? `${group}/${encodeURIComponent(taskId)}` : group;
}

export const composeUrl = (therapistId: string) => `#/client/reports/new/${encodeURIComponent(therapistId)}`;
export const reportActivityUrl = (therapistId: string) => `${composeUrl(therapistId)}/activity`;
export const reviewReportUrl = (therapistId: string) => `${composeUrl(therapistId)}/review`;
export const sentUrl = (id: string) => `#/client/reports/sent/${encodeURIComponent(id)}`;
