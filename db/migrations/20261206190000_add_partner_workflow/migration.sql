CREATE TABLE task_templates (
    id UUID PRIMARY KEY,
    therapist_id TEXT NOT NULL REFERENCES "user"(id) ON UPDATE CASCADE,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    instructions TEXT NOT NULL
);
CREATE INDEX task_templates_therapist_id_idx ON task_templates(therapist_id);

CREATE TABLE assigned_tasks (
    id UUID PRIMARY KEY,
    therapist_client_id UUID NOT NULL REFERENCES therapist_clients(id) ON UPDATE CASCADE,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    instructions TEXT NOT NULL,
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    assigned_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX assigned_tasks_therapist_client_id_assigned_at_idx
    ON assigned_tasks(therapist_client_id, assigned_at);

CREATE TABLE shared_reports (
    id UUID PRIMARY KEY,
    therapist_client_id UUID NOT NULL REFERENCES therapist_clients(id) ON UPDATE CASCADE,
    body TEXT NOT NULL,
    sent_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX shared_reports_therapist_client_id_sent_at_idx
    ON shared_reports(therapist_client_id, sent_at);
