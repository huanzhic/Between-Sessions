import {
  reportActivityDetails, reportActivitySummaryTitle, reportSectionOrder, sharedReportSectionOrder, summarySectionTitles, taskCompletionLabel,
  type ReportActivity, type ReportSections,
} from "@between-sessions/contracts";

export function ReportBody({ body, sections, label, headingLevel = 2 }: {
  body: string; sections?: ReportSections; label?: string; headingLevel?: 2 | 3;
}) {
  if (!sections) return <div className="shared-body" aria-label={label}>{body}</div>;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const activities = "activities" in sections ? sections.activities : undefined;
  const activitySummary = "activities" in sections ? sections.activitySummary : undefined;
  const order = activities || "activity_completion" in sections ? reportSectionOrder : sharedReportSectionOrder;
  const content = { activity_completion: "", ...sections };
  return <div className="report-modules" aria-label={label} role={label ? "group" : undefined}>
    {order.map((section) => <section className="report-module" key={section}>
      <Heading>{summarySectionTitles[section]}</Heading>
      {section === "activity_completion" && activities ? <ReportActivities activities={activities} summary={activitySummary} />
        : <p className="shared-body">{content[section] || "Not reported."}</p>}
    </section>)}
  </div>;
}

function ReportActivities({ activities, summary }: { activities: ReportActivity[]; summary?: string }) {
  if (!activities.length) return <p>No tasks assigned.</p>;
  const completed = activities.filter((activity) => activity.completed).length;
  return <>
    <p className="report-count">{completed} of {activities.length} marked complete</p>
    {summary ? <div className="report-task-summary">
      <strong>{reportActivitySummaryTitle}</strong><p>{summary}</p>
    </div> : <p className="report-count">Recorded task details only.</p>}
    <ul className="report-activities" aria-label="Reported tasks">{activities.map((activity) => {
      const details = reportActivityDetails(activity);
      return <li key={activity.id} className="report-activity">
        <span className="report-task-icon" data-completed={activity.completed} aria-hidden="true">{activity.completed ? "✓" : "○"}</span>
        <div>
          <strong>{activity.title}</strong>
          <p>{taskCompletionLabel(activity.completed)}</p>
          {details.length > 0 && <p className="report-task-feedback">{details.join(" · ")}</p>}
        </div>
      </li>;
    })}</ul>
  </>;
}
