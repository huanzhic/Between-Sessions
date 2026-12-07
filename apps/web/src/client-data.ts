import { ClientOverviewView, ClientWorkspaceView, SentReportPreview, SentReportView } from "@between-sessions/contracts";
import { request } from "./connection-api";

export const clientWorkflowUrl = (therapistId: string) => `/workflow/client/${encodeURIComponent(therapistId)}`;
export const readClientWorkspace = async (therapistId: string) => ClientWorkspaceView.parse(await request(clientWorkflowUrl(therapistId)));
export const readOverview = async () => ClientOverviewView.parse(await request("/workflow/client-overview"));
export const readSentReports = async () => SentReportPreview.array().parse(await request("/workflow/sent"));
export const readSentReport = async (id: string) => SentReportView.parse(await request(`/workflow/sent/${encodeURIComponent(id)}`));
