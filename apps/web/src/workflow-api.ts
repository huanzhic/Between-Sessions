import { SharedReportView, TaskTemplateView } from "@between-sessions/contracts";
import { request } from "./connection-api";

export const readTemplates = async () => TaskTemplateView.array().parse(await request("/workflow/templates"));
export const readInbox = async () => SharedReportView.array().parse(await request("/workflow/inbox"));
