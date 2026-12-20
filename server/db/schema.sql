-- =====================================================================
-- Asterion Nexus - database schema (SQLite)
-- Implements the type model derived from the CW1 business concept model.
-- Business rules that must never be broken are enforced here as well as
-- in the service layer (CHECK / UNIQUE / FOREIGN KEY / triggers).
-- =====================================================================
PRAGMA foreign_keys = ON;

-- ----------------------------- Organisations -------------------------
CREATE TABLE offices (
  office_id     TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  region        TEXT NOT NULL,
  is_acquired   INTEGER NOT NULL DEFAULT 0 CHECK (is_acquired IN (0,1))
);

CREATE TABLE partner_organisations (
  partner_org_id  TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('approved','suspended'))
);

CREATE TABLE clients (
  client_id         TEXT PRIMARY KEY,
  organisation_name TEXT NOT NULL
);

-- ----------------------------- People --------------------------------
-- One row per person (User). user_type = Employee / Approved Partner / Client.
CREATE TABLE users (
  user_id           TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  email             TEXT NOT NULL UNIQUE,
  password_hash     TEXT NOT NULL,
  user_type         TEXT NOT NULL CHECK (user_type IN ('employee','partner','client')),
  account_status    TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active','locked','closed')),
  employment_status TEXT CHECK (employment_status IN ('employed','suspended','left')),  -- from Human Resources System
  is_contractor     INTEGER NOT NULL DEFAULT 0 CHECK (is_contractor IN (0,1)),
  office_id         TEXT REFERENCES offices(office_id),
  partner_org_id    TEXT REFERENCES partner_organisations(partner_org_id),
  client_id         TEXT REFERENCES clients(client_id),
  discipline        TEXT,
  expertise         TEXT,
  failed_logins     INTEGER NOT NULL DEFAULT 0,
  locked_until      TEXT,                                   -- temporary lock after repeated failed log-ins
  CHECK (user_type <> 'employee' OR office_id IS NOT NULL),
  CHECK (user_type <> 'partner'  OR partner_org_id IS NOT NULL),
  CHECK (user_type <> 'client'   OR client_id IS NOT NULL)
);

-- Role classes from the business concept model become role rows (one person, many roles).
CREATE TABLE user_roles (
  user_id TEXT NOT NULL REFERENCES users(user_id),
  role    TEXT NOT NULL CHECK (role IN ('engineer','specialist','project_manager','supervisor','author','reviewer',
                                        'regional_lead','knowledge_steward','director','security_staff','client')),
  PRIMARY KEY (user_id, role)
);

-- Notifications and tasks: how Nexus tells people that something needs their attention.
CREATE TABLE notifications (
  notification_id TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(user_id),
  type            TEXT NOT NULL,                -- e.g. APPROVE_SPECIALIST, CONSOLIDATE_RECORD
  title           TEXT NOT NULL,
  body            TEXT,
  entity_type     TEXT,
  entity_id       TEXT,
  link            TEXT,                         -- page in the UI that handles it
  is_task         INTEGER NOT NULL DEFAULT 0 CHECK (is_task IN (0,1)),
  task_status     TEXT CHECK (task_status IN ('open','done','not_applicable')),
  due_date        TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  read_at         TEXT,
  CHECK (is_task = 0 OR task_status IS NOT NULL)
);
CREATE INDEX idx_notifications_user ON notifications(user_id, read_at);

-- Duplicate staff identifiers (acquired offices, returning contractors) all point to one person.
CREATE TABLE staff_identifiers (
  identifier TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(user_id),
  issued_by  TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0,1))
);

-- Client's List of Authorised Personnel.
CREATE TABLE authorised_personnel (
  client_id  TEXT NOT NULL REFERENCES clients(client_id),
  user_id    TEXT NOT NULL REFERENCES users(user_id),
  added_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (client_id, user_id)
);

-- ----------------------------- Projects ------------------------------
CREATE TABLE installations (
  installation_id         TEXT PRIMARY KEY,
  client_id               TEXT NOT NULL REFERENCES clients(client_id),
  name                    TEXT NOT NULL,
  location                TEXT NOT NULL,
  equipment_configuration TEXT
);

CREATE TABLE projects (
  project_id    TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  office_id     TEXT NOT NULL REFERENCES offices(office_id),
  client_id     TEXT NOT NULL REFERENCES clients(client_id),
  manager_id    TEXT NOT NULL REFERENCES users(user_id),
  is_restricted INTEGER NOT NULL DEFAULT 0 CHECK (is_restricted IN (0,1)),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed')),
  retention_until TEXT,
  on_dispute_hold INTEGER NOT NULL DEFAULT 0 CHECK (on_dispute_hold IN (0,1))
);

-- Retention periods set by the board, per record type.
CREATE TABLE retention_policies (
  record_type     TEXT PRIMARY KEY,
  retention_years INTEGER NOT NULL CHECK (retention_years > 0)
);

-- Project membership, as recorded by the Project System.
CREATE TABLE project_members (
  project_id TEXT NOT NULL REFERENCES projects(project_id),
  user_id    TEXT NOT NULL REFERENCES users(user_id),
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  joined_at  TEXT NOT NULL DEFAULT (date('now')),
  PRIMARY KEY (project_id, user_id)
);

-- ----------------------------- Knowledge -----------------------------
CREATE TABLE resources (
  resource_id   TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('procedure','lesson')),
  summary       TEXT,
  is_restricted INTEGER NOT NULL DEFAULT 0 CHECK (is_restricted IN (0,1)),
  project_id    TEXT REFERENCES projects(project_id),          -- set when restricted to one project
  owner_office  TEXT REFERENCES offices(office_id),
  CHECK (is_restricted = 0 OR project_id IS NOT NULL)
);

CREATE TABLE procedures (
  procedure_id TEXT PRIMARY KEY REFERENCES resources(resource_id),
  is_master    INTEGER NOT NULL DEFAULT 1 CHECK (is_master IN (0,1))
);

CREATE TABLE procedure_versions (
  version_id     TEXT PRIMARY KEY,
  procedure_id   TEXT NOT NULL REFERENCES procedures(procedure_id),
  version_no     INTEGER NOT NULL,
  title          TEXT NOT NULL,
  content_hash   TEXT NOT NULL,
  -- statuses: Under Review -> Approved | Changes Requested | Rejected; then Published -> Superseded
  status         TEXT NOT NULL CHECK (status IN ('under_review','changes_requested','approved','published','superseded','rejected')),
  publication_type TEXT CHECK (publication_type IN ('standard','mandatory')),   -- chosen when publishing
  submitted_by   TEXT NOT NULL REFERENCES users(user_id),
  submitted_at   TEXT NOT NULL DEFAULT (datetime('now')),
  approval_date  TEXT,
  published_at   TEXT,
  published_by   TEXT REFERENCES users(user_id),
  is_correction  INTEGER NOT NULL DEFAULT 0 CHECK (is_correction IN (0,1)),
  is_mandatory   INTEGER NOT NULL DEFAULT 0 CHECK (is_mandatory IN (0,1)),
  adoption_deadline TEXT,
  UNIQUE (procedure_id, version_no)
);

CREATE TABLE sections (
  section_id        TEXT PRIMARY KEY,
  version_id        TEXT NOT NULL REFERENCES procedure_versions(version_id),
  seq               INTEGER NOT NULL,
  title             TEXT NOT NULL,
  body              TEXT NOT NULL,
  owner_type        TEXT NOT NULL CHECK (owner_type IN ('asterion','partner','client')),
  owner_partner_id  TEXT REFERENCES partner_organisations(partner_org_id),
  owner_client_id   TEXT REFERENCES clients(client_id),
  usage_restriction TEXT,
  is_appendix       INTEGER NOT NULL DEFAULT 0 CHECK (is_appendix IN (0,1)),
  is_withdrawn      INTEGER NOT NULL DEFAULT 0 CHECK (is_withdrawn IN (0,1)),
  contributed_by    TEXT NOT NULL REFERENCES users(user_id),
  UNIQUE (version_id, seq),
  CHECK (owner_type <> 'partner' OR owner_partner_id IS NOT NULL),
  CHECK (owner_type <> 'client'  OR owner_client_id IS NOT NULL)
);

-- a version's content can never change once submitted.
CREATE TRIGGER sections_immutable BEFORE UPDATE OF title, body, seq, version_id, owner_type, owner_partner_id,
  owner_client_id, usage_restriction, is_appendix, contributed_by ON sections
BEGIN
  SELECT RAISE(ABORT, 'VERSION_IMMUTABLE: section content cannot change; submit a new version');
END;
CREATE TRIGGER sections_no_delete BEFORE DELETE ON sections
BEGIN
  SELECT RAISE(ABORT, 'VERSION_IMMUTABLE: sections are frozen, never deleted');
END;
CREATE TRIGGER versions_hash_immutable BEFORE UPDATE OF content_hash, title, procedure_id, version_no ON procedure_versions
BEGIN
  SELECT RAISE(ABORT, 'VERSION_IMMUTABLE: version identity cannot change');
END;

CREATE TABLE approvals (
  approval_id         TEXT PRIMARY KEY,
  version_id          TEXT NOT NULL REFERENCES procedure_versions(version_id),
  reviewer_id         TEXT NOT NULL REFERENCES users(user_id),
  approved_content_hash TEXT NOT NULL,
  outcome             TEXT NOT NULL CHECK (outcome IN ('approved','rejected','changes_requested')),
  comment             TEXT,
  approval_date       TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (version_id, reviewer_id)
);

CREATE TABLE approved_variants (
  variant_id         TEXT PRIMARY KEY,
  base_version_id    TEXT NOT NULL REFERENCES procedure_versions(version_id),
  title              TEXT NOT NULL,
  is_translation     INTEGER NOT NULL DEFAULT 0 CHECK (is_translation IN (0,1)),
  language           TEXT,
  region             TEXT,
  local_modification TEXT,
  body               TEXT NOT NULL,
  created_by         TEXT NOT NULL REFERENCES users(user_id),
  adapting_office    TEXT REFERENCES offices(office_id),
  status             TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','approved','rejected')),
  approved_by        TEXT REFERENCES users(user_id),
  approval_date      TEXT,
  needs_rework       INTEGER NOT NULL DEFAULT 0 CHECK (needs_rework IN (0,1)),   -- contains withdrawn partner material
  rework_reason      TEXT,
  content_hash       TEXT NOT NULL                                               -- a variant is a kind of procedure version
);

-- A variant's content never changes after it is submitted; a changed variant is a new variant.
CREATE TRIGGER variants_immutable BEFORE UPDATE OF title, body, local_modification, language, region, base_version_id, content_hash ON approved_variants
BEGIN
  SELECT RAISE(ABORT, 'VERSION_IMMUTABLE: variant content cannot change; submit a new variant');
END;

CREATE TABLE variant_installations (
  variant_id      TEXT NOT NULL REFERENCES approved_variants(variant_id),
  installation_id TEXT NOT NULL REFERENCES installations(installation_id),
  PRIMARY KEY (variant_id, installation_id)
);

CREATE TABLE withdrawal_requests (
  request_id     TEXT PRIMARY KEY,
  partner_org_id TEXT NOT NULL REFERENCES partner_organisations(partner_org_id),
  procedure_id   TEXT NOT NULL REFERENCES procedures(procedure_id),
  requested_by   TEXT NOT NULL REFERENCES users(user_id),
  request_date   TEXT NOT NULL DEFAULT (datetime('now')),
  reason         TEXT,
  status         TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','processed')),
  processed_by   TEXT REFERENCES users(user_id),
  processed_at   TEXT,
  effective_date TEXT,
  sections_frozen INTEGER,
  disputed_sections TEXT          -- section IDs paused because ownership is disputed
);

-- ----------------------------- Decisions -----------------------------
CREATE TABLE decisions (
  decision_id            TEXT PRIMARY KEY,
  project_id             TEXT NOT NULL REFERENCES projects(project_id),
  recorded_by            TEXT NOT NULL REFERENCES users(user_id),
  description            TEXT NOT NULL,
  decision_date          TEXT NOT NULL DEFAULT (datetime('now')),
  is_temporary_exception INTEGER NOT NULL DEFAULT 0 CHECK (is_temporary_exception IN (0,1)),
  authorised_by          TEXT REFERENCES users(user_id),
  expiry_date            TEXT,
  version_id             TEXT REFERENCES procedure_versions(version_id),
  inspection_id          TEXT REFERENCES inspections(inspection_id),
  CHECK (authorised_by IS NULL OR (is_temporary_exception = 1 AND expiry_date IS NOT NULL))
);

-- ----------------------------- Specialist assignment ----------------
CREATE TABLE certifications (
  certification_id TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(user_id),
  name             TEXT NOT NULL,
  issue_date       TEXT NOT NULL,
  expiry_date      TEXT NOT NULL,
  CHECK (expiry_date > issue_date)
);

CREATE TABLE specialist_requests (
  request_id         TEXT PRIMARY KEY,
  project_id         TEXT NOT NULL REFERENCES projects(project_id),
  requested_by       TEXT NOT NULL REFERENCES users(user_id),
  required_expertise TEXT NOT NULL,
  required_certification TEXT,
  is_urgent          INTEGER NOT NULL DEFAULT 0 CHECK (is_urgent IN (0,1)),
  start_date         TEXT NOT NULL,
  end_date           TEXT NOT NULL,
  start_time         TEXT NOT NULL,   -- part-day slot, e.g. 09:00
  end_time           TEXT NOT NULL,   -- e.g. 13:00
  status             TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','assigned','cancelled')),
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (end_date >= start_date),
  CHECK (end_time > start_time)
);

CREATE TABLE assignments (
  assignment_id          TEXT PRIMARY KEY,
  request_id             TEXT NOT NULL REFERENCES specialist_requests(request_id),
  specialist_id          TEXT NOT NULL REFERENCES users(user_id),
  status                 TEXT NOT NULL DEFAULT 'proposed'
                           CHECK (status IN ('proposed','confirmed','suspended','replaced','rejected')),
  client_approval        INTEGER NOT NULL DEFAULT 0 CHECK (client_approval IN (0,1)),
  client_approved_by     TEXT REFERENCES users(user_id),
  client_approved_at     TEXT,
  travel_arrangement_ref TEXT,
  access_permission_ref  TEXT,
  replaces_assignment_id TEXT REFERENCES assignments(assignment_id),
  suspension_reason      TEXT,
  created_at             TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE reservations (
  reservation_id TEXT PRIMARY KEY,
  assignment_id  TEXT NOT NULL REFERENCES assignments(assignment_id),
  specialist_id  TEXT NOT NULL REFERENCES users(user_id),
  office_id      TEXT NOT NULL REFERENCES offices(office_id),
  date           TEXT NOT NULL,
  start_time     TEXT NOT NULL,
  end_time       TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
  CHECK (end_time > start_time)
);

-- first confirmed reservation wins; overlapping confirmations are impossible.
CREATE TRIGGER reservations_no_overlap_insert BEFORE INSERT ON reservations
WHEN NEW.status = 'confirmed' AND EXISTS (
  SELECT 1 FROM reservations r
  WHERE r.specialist_id = NEW.specialist_id AND r.date = NEW.date AND r.status = 'confirmed'
    AND r.start_time < NEW.end_time AND NEW.start_time < r.end_time)
BEGIN
  SELECT RAISE(ABORT, 'RESERVATION_CONFLICT: specialist already confirmed for an overlapping slot');
END;
CREATE TRIGGER reservations_no_overlap_update BEFORE UPDATE OF start_time, end_time, date, status ON reservations
WHEN NEW.status = 'confirmed' AND EXISTS (
  SELECT 1 FROM reservations r
  WHERE r.reservation_id <> NEW.reservation_id
    AND r.specialist_id = NEW.specialist_id AND r.date = NEW.date AND r.status = 'confirmed'
    AND r.start_time < NEW.end_time AND NEW.start_time < r.end_time)
BEGIN
  SELECT RAISE(ABORT, 'RESERVATION_CONFLICT: specialist already confirmed for an overlapping slot');
END;

-- ----------------------------- Field inspections ---------------------
CREATE TABLE inspections (
  inspection_id   TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(project_id),
  installation_id TEXT NOT NULL REFERENCES installations(installation_id),
  version_id      TEXT NOT NULL REFERENCES procedure_versions(version_id),  -- pinned when the inspection began (the master)
  variant_id      TEXT REFERENCES approved_variants(variant_id),            -- set when the inspection follows an approved variant of that master
  engineer_id     TEXT NOT NULL REFERENCES users(user_id),
  start_date      TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  is_flagged      INTEGER NOT NULL DEFAULT 0 CHECK (is_flagged IN (0,1)),
  flag_reason     TEXT,
  completed_at    TEXT
);

CREATE TABLE inspection_records (
  record_id        TEXT PRIMARY KEY,
  inspection_id    TEXT NOT NULL REFERENCES inspections(inspection_id),
  recorded_by      TEXT NOT NULL REFERENCES users(user_id),
  based_on_record  TEXT REFERENCES inspection_records(record_id),
  observations     TEXT NOT NULL,
  recorded_at      TEXT NOT NULL,
  received_at      TEXT NOT NULL DEFAULT (datetime('now')),
  client_signature TEXT,          -- name of the client signatory
  signed_date      TEXT,
  signed_copy      TEXT,          -- frozen JSON snapshot of what the client signed
  is_consolidated  INTEGER NOT NULL DEFAULT 0 CHECK (is_consolidated IN (0,1)),
  has_conflict     INTEGER NOT NULL DEFAULT 0 CHECK (has_conflict IN (0,1)),
  flag_reason      TEXT,
  version_id       TEXT REFERENCES procedure_versions(version_id),  -- procedure version used
  exception_ref    TEXT REFERENCES decisions(decision_id),          -- authorised exception worked under
  consolidation_reason TEXT
);

-- the client's signed copy never changes.
CREATE TRIGGER signed_copy_immutable BEFORE UPDATE OF observations, signed_copy, client_signature, signed_date ON inspection_records
WHEN OLD.signed_copy IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'SIGNED_COPY_IMMUTABLE: a client-signed record cannot be changed');
END;

CREATE TABLE record_sources (
  consolidated_record_id TEXT NOT NULL REFERENCES inspection_records(record_id),
  source_record_id       TEXT NOT NULL REFERENCES inspection_records(record_id),
  PRIMARY KEY (consolidated_record_id, source_record_id)
);

-- one row per device-generated submission ID; a resend cannot be stored twice.
CREATE TABLE submissions (
  submission_id TEXT PRIMARY KEY,
  record_id     TEXT NOT NULL REFERENCES inspection_records(record_id),
  sent_by       TEXT NOT NULL REFERENCES users(user_id),
  sent_date     TEXT NOT NULL,
  received_at   TEXT NOT NULL DEFAULT (datetime('now')),
  resend_count  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE downloaded_guidance (
  package_id    TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(user_id),
  version_id    TEXT NOT NULL REFERENCES procedure_versions(version_id),
  inspection_id TEXT REFERENCES inspections(inspection_id),
  download_date TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ----------------------------- Access & audit ------------------------
CREATE TABLE emergency_access (
  grant_id     TEXT PRIMARY KEY,
  granted_by   TEXT NOT NULL REFERENCES users(user_id),
  granted_to   TEXT NOT NULL REFERENCES users(user_id),
  project_id   TEXT NOT NULL REFERENCES projects(project_id),
  reason       TEXT NOT NULL,
  start_time   TEXT NOT NULL DEFAULT (datetime('now')),
  expiry_time  TEXT NOT NULL,
  is_reviewed  INTEGER NOT NULL DEFAULT 0 CHECK (is_reviewed IN (0,1)),
  reviewed_by  TEXT REFERENCES users(user_id),
  review_note  TEXT,
  CHECK (expiry_time > start_time)
);

-- append-only audit log.
CREATE TABLE audit_records (
  audit_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     TEXT REFERENCES users(user_id),
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  details     TEXT,
  timestamp   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_records
BEGIN SELECT RAISE(ABORT, 'AUDIT_APPEND_ONLY'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_records
BEGIN SELECT RAISE(ABORT, 'AUDIT_APPEND_ONLY'); END;

CREATE INDEX idx_res_specialist_date ON reservations(specialist_id, date);
CREATE INDEX idx_records_inspection ON inspection_records(inspection_id);
CREATE INDEX idx_audit_entity ON audit_records(entity_type, entity_id);
