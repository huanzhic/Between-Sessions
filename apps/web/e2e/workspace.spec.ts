import { chromium, test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { ClientWorkspaceView, emptySharedReportSections, reportSectionOrder, sharedReportSectionOrder, ReportDraftView, reportText, summarySectionTitles } from "@between-sessions/contracts";

const config = JSON.parse(readFileSync(fileURLToPath(new URL("../../../.local/connections/config.json", import.meta.url)), "utf8"));
const therapistOrigin = `http://127.0.0.1:${config.webPort}`;
const clientOrigin = `http://localhost:${config.webPort}`;

test("local credentials cannot be served by the frontend file server", async ({ request }) => {
  const localConfig = fileURLToPath(new URL("../../../.local/connections/config.json", import.meta.url)).replaceAll("\\", "/");
  const response = await request.get(`${therapistOrigin}/@fs/${encodeURI(localConfig)}`);
  expect(response.status()).toBe(403);
  expect(await response.text()).not.toContain(config.accountPassword);
});
async function signIn(page: Page, origin: string, prefix: string, path = prefix.startsWith("therapist") ? "/therapist/clients" : "/client") {
  await page.goto(`${origin}/#${path}`);
  await page.getByLabel("Email", { exact: true }).fill(`${prefix}@between-sessions.example`);
  await page.getByLabel("Password", { exact: true }).fill(config.accountPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(prefix.startsWith("therapist")
    ? page.getByRole("button", { name: "Sign out", exact: true })
    : page.getByRole("link", { name: "Account", exact: true })).toBeVisible();
}
async function createInvitation(page: Page, name: string) {
  await page.getByRole("button", { name: "New client", exact: false }).click();
  await page.getByLabel("Client name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create client", exact: true }).click();
  await page.getByLabel(`Actions for ${name}`).click();
  await page.getByRole("button", { name: "Invitation", exact: true }).click();
  await page.getByRole("button", { name: "Generate code", exact: true }).click();
  await expect(page.locator(".invitation-code")).toBeVisible();
  return await page.locator(".invitation-code").innerText();
}

test("therapist login and logout show no workspace or development menus", async ({ page }) => {
  await page.goto(`${therapistOrigin}/#/therapist/clients`);
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.locator(".sidebar, .demo-tools")).toHaveCount(0);
  await page.getByLabel("Email", { exact: true }).fill("therapist.e2e@between-sessions.example");
  await page.getByLabel("Password", { exact: true }).fill(config.accountPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Therapist navigation" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.locator(".sidebar, .demo-tools")).toHaveCount(0);
});

test("two local hostnames keep independent logins and persist a real connection", async ({ page, context, browser }) => {
  await signIn(page, therapistOrigin, "therapist.e2e");
  const label = `Connected ${randomUUID().slice(0, 8)}`;
  const oldCode = await createInvitation(page, label);
  await page.getByRole("button", { name: "Regenerate code", exact: true }).click();
  await expect(page.locator(".invitation-code")).not.toHaveText(oldCode);
  const code = await page.locator(".invitation-code").innerText();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: label, exact: true }) })).toContainText("Awaiting connection");
  const client = await context.newPage();
  await signIn(client, clientOrigin, "client.e2e", `/client?code=${oldCode}`);
  await client.getByRole("button", { name: "Check code", exact: true }).click();
  await expect(client.getByRole("alert")).toContainText("unavailable");
  await client.getByLabel("Connection code", { exact: true }).fill(code);
  await client.getByRole("button", { name: "Check code", exact: true }).click();
  await expect(client.getByRole("heading", { name: "Dr. Test", exact: true })).toBeVisible();
  await client.getByRole("button", { name: "Confirm connection", exact: true }).click();
  await expect(client.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await expect(client.getByText("Connection confirmed", { exact: true })).toBeVisible();
  // Polling must update the therapist without a refresh click. The redeemed name is the real client account.
  await expect(page.getByRole("row").filter({ hasText: "Test Client" })).toContainText("Connected", { timeout: 15_000 });
  await client.reload();
  await expect(client.getByText("Connected with Dr. Test", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: "Test Client" })).toContainText("Connected");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await client.reload();
  await expect(client.getByText("Connected with Dr. Test", { exact: true })).toBeVisible();
  const other = await browser.newContext();
  const otherClient = await other.newPage();
  await signIn(otherClient, clientOrigin, "client.other.e2e", `/client?code=${code}`);
  await otherClient.getByRole("button", { name: "Check code", exact: true }).click();
  await expect(otherClient.getByRole("alert")).toContainText("unavailable");
  await other.close();
});

test("pending records survive reload, revoked codes fail, and foreign therapists cannot access records", async ({ page, browser }) => {
  await signIn(page, therapistOrigin, "therapist.e2e");
  const label = `Revoke ${randomUUID().slice(0, 8)}`;
  const code = await createInvitation(page, label);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const list = await (await page.request.get(`${therapistOrigin}/api/invitations`)).json();
  const id = list.items.find((row: { label: string }) => row.label === label).id;
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signIn(otherPage, therapistOrigin, "therapist.other.e2e");
  expect((await otherPage.request.post(`${therapistOrigin}/api/invitations/${id}/rotate`, { data: {}, headers: { Origin: therapistOrigin } })).status()).toBe(404);
  expect(JSON.stringify(await (await otherPage.request.get(`${therapistOrigin}/api/invitations`)).json())).not.toContain(label);
  await other.close();
  expect((await page.request.post(`${therapistOrigin}/api/invitations/${id}/rotate`, { data: {}, headers: { Origin: "https://untrusted.example" } })).status()).toBe(403);
  await page.getByLabel(`Actions for ${label}`).click();
  await page.getByRole("button", { name: "Revoke invitation", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke invitation", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: label })).toContainText("Revoked");
  const client = await browser.newContext();
  const clientPage = await client.newPage();
  await signIn(clientPage, clientOrigin, "client.other.e2e", `/client?code=${code}`);
  await clientPage.getByRole("button", { name: "Check code", exact: true }).click();
  await expect(clientPage.getByRole("alert")).toContainText("unavailable");
  expect((await clientPage.request.get(`${clientOrigin}/api/invitations`)).status()).toBe(403);
  await client.close();
});

test("login failures preserve input, sessions guard wrong-role pages, and API failures never become a demo", async ({ page }) => {
  await page.goto(`${therapistOrigin}/#/therapist/clients`);
  expect((await page.request.get(`${therapistOrigin}/api/invitations`)).status()).toBe(401);
  await page.getByLabel("Email", { exact: true }).fill("therapist.e2e@between-sessions.example");
  await page.getByLabel("Password", { exact: true }).fill("wrong-local-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("therapist.e2e@between-sessions.example");
  await page.getByLabel("Password", { exact: true }).fill(config.accountPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await page.goto(`${therapistOrigin}/#/client`);
  await expect(page.getByRole("heading", { name: "Use a client account" })).toBeVisible();
  await expect(page.getByLabel("Connection code", { exact: true })).toHaveCount(0);
  await page.route("**/api/auth/session", (route) => route.fulfill({ status: 503, json: {} }));
  await page.reload();
  await expect(page.getByRole("button", { name: "Retry connection" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connection confirmed" })).toHaveCount(0);
});

test("copy fallback preserves a usable client-hostname invitation link", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("Clipboard unavailable"); } }, configurable: true }));
  await signIn(page, therapistOrigin, "therapist.e2e");
  const code = await createInvitation(page, `Copy ${randomUUID().slice(0, 8)}`);
  await page.getByRole("button", { name: "Copy link", exact: true }).click();
  await expect(page.getByLabel("Invitation link", { exact: true })).toHaveValue(`${clientOrigin}/#/client?code=${code}`);
});

test("server templates remain scoped to the signed-in therapist", async ({ page }) => {
  await signIn(page, therapistOrigin, "therapist.e2e", "/therapist/tasks");
  await page.getByRole("button", { name: "My tasks", exact: true }).click();
  await page.getByRole("button", { name: "New template", exact: true }).click();
  const title = `Walk ${randomUUID().slice(0, 8)}`;
  await page.getByLabel("Task name", { exact: true }).fill(title);
  await page.getByLabel("Task category").selectOption("Movement");
  await page.getByRole("button", { name: "Save template", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "My tasks", exact: true }).click();
  await page.getByLabel("Search tasks").fill(title);
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill("therapist.other.e2e@between-sessions.example");
  await page.getByLabel("Password", { exact: true }).fill(config.accountPassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "My tasks", exact: true }).click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toHaveCount(0);
});

test("partner flow assigns a template and shares the approved draft in Inbox and Profile", async ({ page, context, browser }) => {
  test.setTimeout(65_000);
  await signIn(page, therapistOrigin, "therapist.e2e", "/therapist/tasks");
  const title = `Test walk ${randomUUID().slice(0, 8)}`;
  await page.getByRole("button", { name: "My tasks", exact: true }).click();
  await page.getByRole("button", { name: "New template" }).click();
  await page.getByLabel("Task name", { exact: true }).fill(title);
  await page.getByLabel("Task category").selectOption("Movement");
  await page.getByLabel("Instructions (optional)").fill("Take a short walk around the park.");
  await page.getByRole("button", { name: "Save template", exact: true }).click();
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Clients", exact: true }).click();
  const code = await createInvitation(page, `Workflow ${randomUUID().slice(0, 8)}`);
  await page.getByRole("button", { name: "Close", exact: true }).click();

  const client = await context.newPage();
  await client.setViewportSize({ width: 390, height: 844 });
  await signIn(client, clientOrigin, "client.e2e", `/client?code=${code}`);
  await client.getByRole("button", { name: "Check code", exact: true }).click();
  await client.getByRole("button", { name: "Confirm connection", exact: true }).click();
  await expect(client.getByText("Connected with Dr. Test", { exact: true })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "Test Client" });
  await expect(row).toHaveCount(1);
  await row.locator("summary").click();
  await row.getByRole("link", { name: "View profile" }).click();
  await expect(page.getByRole("heading", { name: "Test Client", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Assign task", exact: true }).click();
  await page.getByLabel("Task template", { exact: true }).selectOption({ label: title });
  await page.getByRole("dialog").getByRole("button", { name: "Assign task", exact: true }).click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  const profileURL = page.url();
  const profileEndpoint = `${therapistOrigin}/api/workflow/profiles/${profileURL.split("/").at(-1)}`;
  const unfinished = `Unfinished walk ${randomUUID().slice(0, 8)}`;
  expect((await page.request.post(`${profileEndpoint}/tasks`, { headers: { Origin: therapistOrigin }, data: {
    id: randomUUID(), preset: { title: unfinished, category: "Movement", instructions: "" },
  } })).status()).toBe(201);

  const revisedNote = "I felt calmer after walking at lunch. Next week, I want to take a ten-minute walk at lunch on Monday.";
  if (process.env.WORKFLOW_LIVE_AI !== "1") {
    await client.route("**/api/workflow/client/*", async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), aiAvailable: true } });
    });
    await client.route("**/api/workflow/client/*/summary", async (route) => {
      const { note } = route.request().postDataJSON();
      expect(["", revisedNote]).toContain(note);
      const response = await client.request.get(route.request().url().replace(/\/summary$/, ""));
      const workspace = ClientWorkspaceView.parse(await response.json());
      const sections = {
        ...emptySharedReportSections,
        emotional_state: "I felt calmer after walking at lunch.",
        small_goals_for_next_week: note ? "Take a ten-minute walk at lunch on Monday." : "",
        activities: workspace.tasks.map(({ id, title, completed, responses }) => ({ id, title, completed, responses })),
        activitySummary: "The lunch walk was marked complete. The client felt better afterward and rated it very helpful.",
      };
      await route.fulfill({ json: { sections, body: reportText(sections) } });
    });
  }
  await client.getByRole("link", { name: "View tasks", exact: true }).click();
  const nav = client.getByRole("navigation", { name: "Client navigation" });
  await expect(nav.getByRole("link", { name: "Tasks", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(client.getByLabel("Main Concerns", { exact: true })).toHaveCount(0);
  await client.getByRole("link", { name: title, exact: true }).click();
  await expect(nav).toHaveCount(0);
  await expect(client.getByText("Take a short walk around the park.", { exact: true })).toBeVisible();
  await client.getByRole("link", { name: "Go back", exact: true }).click();
  const complete = client.getByRole("checkbox", { name: `Mark ${title} complete`, exact: true });
  await complete.click();
  const checkIn = client.getByRole("dialog", { name: "Task check-in" });
  const feeling = checkIn.getByRole("group", { name: "How do you feel?" });
  const helpful = checkIn.getByRole("group", { name: "Was this task helpful?" });
  await expect(feeling.getByRole("radio")).toHaveCount(4);
  await expect(helpful.getByRole("radio")).toHaveCount(4);
  expect(await checkIn.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
  await feeling.getByRole("radio", { name: "Better", exact: true }).check();
  await helpful.getByRole("radio", { name: "Very helpful", exact: true }).check();
  await checkIn.getByRole("button", { name: "Save check-in", exact: true }).click();
  await expect(checkIn).toHaveCount(0);
  await expect(complete).toBeChecked();
  await client.getByRole("link", { name: unfinished, exact: true }).click();
  const skipTask = client.getByRole("checkbox", { name: `Mark ${unfinished} complete`, exact: true });
  await skipTask.click();
  await checkIn.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(skipTask).toBeChecked();
  await skipTask.click();
  await expect(checkIn).toHaveCount(0);
  await expect(skipTask).not.toBeChecked();
  await client.getByRole("link", { name: "Go back", exact: true }).click();
  await client.reload();
  await expect(complete).toBeChecked();
  await expect(client.getByRole("checkbox", { name: /Include .* in AI draft/ })).toHaveCount(0);
  await client.getByRole("link", { name: "Go back", exact: true }).click();
  await nav.getByRole("link", { name: "Reports", exact: true }).click();
  await client.getByRole("link", { name: /^New update/ }).filter({ hasNotText: /Other/ }).first().click();
  await expect(nav).toHaveCount(0);
  const headings = reportSectionOrder.map((key) => summarySectionTitles[key]);
  await expect(client.getByLabel("Activity Completion", { exact: true })).toHaveCount(0);
  const note = client.getByRole("textbox", { name: "Notes for AI (optional)", exact: true });
  await expect(client.getByRole("textbox")).toHaveCount(1);
  const generate = client.getByRole("button", { name: "Generate AI draft", exact: true });
  await expect(generate).toBeEnabled();
  await client.getByRole("link", { name: "View activity completion", exact: true }).click();
  await expect(client.getByRole("heading", { name: "Activity Completion", exact: true })).toBeVisible();
  const statuses = client.getByRole("region", { name: "Saved task statuses" });
  await expect(statuses.getByRole("listitem").filter({ hasText: title }).getByText("Completed", { exact: true })).toBeVisible();
  await expect(statuses.getByRole("listitem").filter({ hasText: unfinished }).getByText("Not marked complete", { exact: true })).toBeVisible();
  await expect(statuses.locator("input, textarea, button, [contenteditable]")).toHaveCount(0);
  await expect(nav).toHaveCount(0);
  await client.getByRole("link", { name: "Go back", exact: true }).click();
  await expect(note).toHaveValue("");
  await generate.click();
  const preview = client.getByLabel("Report preview");
  await expect(preview.getByRole("heading")).toHaveText(headings, { timeout: 30_000 });
  await expect(preview.getByText("AI task summary", { exact: true })).toBeVisible();
  const reportedTasks = preview.getByRole("list", { name: "Reported tasks" });
  const reportedComplete = reportedTasks.getByRole("listitem").filter({ hasText: title });
  await expect(reportedComplete.getByText("Completed", { exact: true })).toBeVisible();
  await expect(reportedComplete.getByText("Feeling: Better · Helpfulness: Very helpful", { exact: true })).toBeVisible();
  await expect(reportedTasks.getByRole("listitem").filter({ hasText: unfinished }).getByText("Not marked complete", { exact: true })).toBeVisible();
  await expect(client.getByRole("textbox")).toHaveCount(0);
  const reviewUrl = client.url();
  await client.getByRole("link", { name: "Back to notes", exact: true }).click();
  await note.fill(revisedNote);
  await client.goto(reviewUrl);
  await expect(client.getByRole("button", { name: "Send report", exact: true })).toHaveCount(0);
  await client.getByRole("link", { name: "Back to notes", exact: true }).click();
  await client.getByRole("link", { name: "Go back", exact: true }).click();
  await client.getByRole("link", { name: /^Continue draft/ }).click();
  await expect(note).toHaveValue(revisedNote);
  const response = client.waitForResponse((item) => item.request().method() === "POST" && item.url().endsWith("/summary"));
  await generate.click();
  const { body, sections } = ReportDraftView.parse(await (await response).json());
  expect(sections.activitySummary).toBeTruthy();
  const expectedText = sharedReportSectionOrder.map((key) => sections[key] || "Not reported.");
  await expect(client.getByRole("heading", { name: "Review report", exact: true })).toBeVisible();
  await expect(nav).toHaveCount(0);
  await expect(preview.getByRole("heading")).toHaveText(headings);
  await expect(preview.locator(".shared-body")).toHaveText(expectedText);
  const before = await (await page.request.get(profileEndpoint)).json();
  expect(before.tasks.find((task: { title: string }) => task.title === title)).not.toHaveProperty("completed");
  expect(before.tasks.find((task: { title: string }) => task.title === title)).not.toHaveProperty("checkIn");
  expect(before.tasks.find((task: { title: string }) => task.title === title)).not.toHaveProperty("responses");

  await client.getByRole("button", { name: "Send report", exact: true }).click();
  await expect(client.getByText("Report sent to Dr. Test.", { exact: true })).toBeVisible();
  const sentPage = client.url();
  await client.reload();
  const sent = client.getByLabel("Sent report", { exact: true });
  await expect(sent.getByRole("heading")).toHaveText(headings);
  await expect(sent.locator(".shared-body")).toHaveText(expectedText);
  const sentEndpoint = `${clientOrigin}/api/workflow/sent/${sentPage.split("/").at(-1)}`;
  const saved = await (await client.request.get(sentEndpoint)).json();
  expect(saved).toMatchObject({ body, sections });
  expect(before.reports.map((report: { id: string }) => report.id)).not.toContain(saved.id);
  expect(saved.sections.activities.find((activity: { title: string }) => activity.title === title)).toMatchObject({
    completed: true, responses: [{ questionId: "feeling", answer: "Better" }, { questionId: "helpfulness", answer: "Very helpful" }],
  });
  await expect(sent.getByRole("list", { name: "Reported tasks" })).toContainText(title);
  await client.getByRole("link", { name: "Go back", exact: true }).click();
  await expect(client.getByRole("heading", { name: "Sent reports", exact: true })).toBeVisible();
  await expect(client.locator(`a[href="${new URL(sentPage).hash}"]`)).toHaveCount(1);
  const latest = page.getByLabel("Latest shared report");
  await expect(latest.getByRole("heading")).toHaveText(headings);
  await expect(latest.locator(".shared-body")).toHaveText(expectedText);
  await expect(latest.getByRole("list", { name: "Reported tasks" })).toContainText(title);
  await expect(latest.getByText("AI task summary", { exact: true })).toBeVisible();
  const reportHref = await page.locator("a[href^='#/therapist/inbox/']").first().getAttribute("href");
  expect(reportHref).toBeTruthy();
  await page.getByRole("link", { name: "Inbox", exact: true }).click();
  await page.locator(`a[href='${reportHref}']`).click();
  const received = page.getByLabel("Received report");
  await expect(received.getByRole("heading")).toHaveText(headings);
  await expect(received.locator(".shared-body")).toHaveText(expectedText);
  await expect(received.getByRole("list", { name: "Reported tasks" })).toContainText("Feeling: Better · Helpfulness: Very helpful");
  await expect(received.getByText("AI task summary", { exact: true })).toBeVisible();
  const privateEndpoint = `/api/workflow/client/${saved.therapist.id}`;
  expect((await page.request.get(`${therapistOrigin}${privateEndpoint}`)).status()).toBe(403);
  const foreign = await browser.newContext();
  try {
    const other = await foreign.newPage();
    await signIn(other, therapistOrigin, "therapist.other.e2e");
    expect((await other.request.get(profileEndpoint)).status()).toBe(404);
    expect((await other.request.get(`${therapistOrigin}/api/workflow/inbox/${reportHref?.split("/").at(-1)}`)).status()).toBe(404);
    await signIn(other, clientOrigin, "client.other.e2e");
    expect((await other.request.get(sentEndpoint)).status()).toBe(404);
  } finally { await foreign.close(); }

  const legacy = { id: randomUUID(), body: "Older free-text report.\n\nA second paragraph." };
  const reportEndpoint = `${clientOrigin}${privateEndpoint}/reports`;
  expect((await client.request.post(reportEndpoint, { headers: { Origin: clientOrigin }, data: {
    id: randomUUID(), body, sections: { ...sections, activity_completion: `${title}: Completed` },
  } })).status()).toBe(400);
  const changed = { ...sections, activities: sections.activities.filter((activity) => activity.title !== title) };
  expect((await client.request.post(reportEndpoint, { headers: { Origin: clientOrigin }, data: {
    id: randomUUID(), body: reportText(changed), sections: changed,
  } })).status()).toBe(409);
  expect((await client.request.post(reportEndpoint, { headers: { Origin: clientOrigin }, data: legacy })).status()).toBe(201);
  await client.goto(`${clientOrigin}/#/client/reports/sent/${legacy.id}`);
  const legacyReport = client.getByLabel("Sent report", { exact: true });
  await expect(legacyReport).toBeVisible();
  expect(await legacyReport.textContent()).toBe(legacy.body);
  await expect(legacyReport.getByRole("heading")).toHaveCount(0);
});

test("mobile voice input previews a transcript before appending it to notes", async () => {
  test.setTimeout(65_000);
  const audio = process.env.WORKFLOW_VOICE_WAV;
  const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
    ...(audio ? [`--use-file-for-fake-audio-capture=${audio}`] : []),
  ] });
  try {
    const therapist = await browser.newPage();
    await signIn(therapist, therapistOrigin, "therapist.e2e");
    const code = await createInvitation(therapist, `Voice ${randomUUID().slice(0, 8)}`);
    const client = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await signIn(client, clientOrigin, "client.e2e", `/client?code=${code}`);
    await client.getByRole("button", { name: "Check code", exact: true }).click();
    await client.getByRole("button", { name: "Confirm connection", exact: true }).click();
    if (!audio) {
      await client.route("**/api/workflow/client/*", async (route) => {
        if (route.request().method() !== "GET") return route.continue();
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), voiceAvailable: true } });
      });
      await client.route("**/api/workflow/client/*/transcription", (route) => {
        const wav = route.request().postDataBuffer();
        expect(route.request().headers()["content-type"]).toBe("audio/wav");
        expect(wav?.toString("ascii", 0, 4)).toBe("RIFF");
        expect(wav?.readUInt32LE(24)).toBe(16_000);
        return route.fulfill({ json: { text: "I felt calmer after a walk." } });
      });
    }
    await client.getByRole("link", { name: "Reports", exact: true }).click();
    await client.getByRole("link", { name: /^New update/ }).filter({ hasNotText: /Other/ }).first().click();
    const note = client.getByRole("textbox", { name: "Notes for AI (optional)", exact: true });
    await note.fill("A note I typed first.");
    await client.getByRole("button", { name: "Voice input", exact: true }).click();
    const dialog = client.getByRole("dialog", { name: "Record a note" });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await dialog.getByRole("button", { name: "Start recording", exact: true }).click();
    await expect(dialog.getByText("Recording", { exact: true })).toBeVisible();
    await expect(dialog.locator("time")).toHaveText(audio ? /0:0[4-9]/ : /0:0[1-9]/, { timeout: 10_000 });
    await dialog.getByRole("button", { name: "Stop recording", exact: true }).click();
    const transcript = dialog.getByRole("textbox", { name: "Transcript", exact: true });
    await expect(transcript).toHaveValue(process.env.WORKFLOW_VOICE_PATTERN ? new RegExp(process.env.WORKFLOW_VOICE_PATTERN, "i") : /walk/i,
      { timeout: 30_000 });
    await expect(note).toHaveValue("A note I typed first.");
    await transcript.fill("Reviewed transcript.");
    await dialog.getByRole("button", { name: "Insert into notes", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(note).toHaveValue("A note I typed first.\n\nReviewed transcript.");
    await client.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Permission denied", "NotAllowedError"); };
    });
    await client.getByRole("button", { name: "Voice input", exact: true }).click();
    await dialog.getByRole("button", { name: "Start recording", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("Allow microphone access");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(note).toBeEditable();
    await expect(note).toHaveValue("A note I typed first.\n\nReviewed transcript.");
  } finally { await browser.close(); }
});

for (const width of [320, 390, 768, 1280]) {
  test(`authenticated retained pages fit ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, therapistOrigin, "therapist.e2e");
    for (const route of ["/therapist/clients", "/therapist/tasks"]) {
      await page.goto(`${therapistOrigin}/#${route}`);
      await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByRole("link", { name: "Skip to content" }).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("main")).toBeFocused();
    }
    const client = await context.newPage();
    await client.setViewportSize({ width, height: 900 });
    await signIn(client, clientOrigin, "client.other.e2e");
    expect(await client.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
