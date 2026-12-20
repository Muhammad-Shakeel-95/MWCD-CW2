// Demo data that replays the Asterion Nexus case study scenarios.
// All demo users share the password "password".
import bcrypt from 'bcryptjs';
import { versionHash, variantHash } from '../src/util.js';

export const DEMO_PASSWORD = 'password';

export function seed(db) {
  const pw = bcrypt.hashSync(DEMO_PASSWORD, 8);
  const ins = (table, row) => {
    const cols = Object.keys(row);
    db.run(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
      ...cols.map((c) => (row[c] === undefined ? null : row[c])));
  };

  db.tx(() => {
    // --- eight international offices (two acquired)
    [['LON', 'London', 'Europe', 0], ['ABZ', 'Aberdeen', 'Europe', 1], ['OSL', 'Oslo', 'Europe', 1],
     ['HOU', 'Houston', 'Americas', 0], ['SAO', 'Sao Paulo', 'Americas', 0], ['DXB', 'Dubai', 'Middle East', 0],
     ['SIN', 'Singapore', 'Asia-Pacific', 0], ['PER', 'Perth', 'Asia-Pacific', 0]]
      .forEach(([office_id, name, region, is_acquired]) => ins('offices', { office_id, name, region, is_acquired }));

    ins('partner_organisations', { partner_org_id: 'P-MER', name: 'Meridian Inspection Services', approval_status: 'approved' });
    ins('clients', { client_id: 'C-HAL', organisation_name: 'Halden Petrochem' });
    ins('clients', { client_id: 'C-COR', organisation_name: 'Corvia Utilities' });   // competitor of Halden

    // --- people: [id, name, type, office/partner/client, roles, extra]
    const people = [
      ['u-ali', 'Ali Khan', 'employee', 'LON', ['engineer', 'author'], { discipline: 'Mechanical', expertise: 'pressure relief valves' }],
      ['u-sameer', 'Sameer Shah', 'employee', 'SIN', ['engineer', 'specialist'], { discipline: 'Materials', expertise: 'corrosion' }],
      ['u-tariq', 'Tariq Hussain', 'employee', 'OSL', ['engineer', 'specialist'], { discipline: 'Materials', expertise: 'corrosion' }],
      ['u-ehsan', 'Ehsan Qureshi', 'employee', 'HOU', ['engineer', 'specialist', 'author'], { discipline: 'Mechanical', expertise: 'pressure vessels' }],
      ['u-parveen', 'Parveen Akhtar', 'employee', 'LON', ['project_manager'], {}],
      ['u-pervaiz', 'Pervaiz Iqbal', 'employee', 'SIN', ['project_manager'], {}],
      ['u-saima', 'Saima Rauf', 'employee', 'DXB', ['supervisor'], {}],       // moved from London to Dubai
      ['u-rabia', 'Rabia Hasan', 'employee', 'LON', ['reviewer'], {}],
      ['u-rizwan', 'Rizwan Ahmed', 'employee', 'LON', ['reviewer', 'author'], {}],
      ['u-laila', 'Laila Farooq', 'employee', 'SAO', ['reviewer', 'regional_lead', 'author'], {}],
      ['u-kamran', 'Kamran Javed', 'employee', 'LON', ['knowledge_steward'], {}],
      ['u-danish', 'Danish Malik', 'employee', 'LON', ['director'], {}],
      ['u-saad', 'Saad Anwar', 'employee', 'LON', ['security_staff'], {}],
      ['u-chirag', 'Chirag Butt', 'employee', 'ABZ', ['engineer'], { is_contractor: 1, discipline: 'Electrical' }],
      ['u-pasha', 'Pasha Rahman', 'partner', 'P-MER', ['engineer'], { discipline: 'NDT', expertise: 'ultrasonic testing' }],
      ['u-chandni', 'Chandni Aziz', 'client', 'C-HAL', ['client'], {}],
      ['u-chaman', 'Chaman Naqvi', 'client', 'C-COR', ['client'], {}],
    ];
    for (const [user_id, name, user_type, org, roles, extra] of people) {
      ins('users', {
        user_id, name, email: `${user_id.slice(2)}@nexus.demo`, password_hash: pw, user_type,
        employment_status: user_type === 'employee' ? 'employed' : null,
        office_id: user_type === 'employee' ? org : null,
        partner_org_id: user_type === 'partner' ? org : null,
        client_id: user_type === 'client' ? org : null,
        ...extra,
      });
      roles.forEach((role) => ins('user_roles', { user_id, role }));
    }
    // Primary staff identifiers + duplicates from acquired offices / returning contractor
    people.forEach(([id, , type, org]) => ins('staff_identifiers', {
      identifier: `${org}-${id.slice(2).toUpperCase()}`, user_id: id, issued_by: org, is_primary: 1 }));
    ins('staff_identifiers', { identifier: 'OSL-00731', user_id: 'u-tariq', issued_by: 'OSL (pre-acquisition)', is_primary: 0 });
    ins('staff_identifiers', { identifier: 'CTR-55120', user_id: 'u-chirag', issued_by: 'Contractor agency', is_primary: 0 });

    [['project', 7], ['inspection_record', 10], ['procedure_version', 10], ['audit_record', 10]]
      .forEach(([record_type, retention_years]) => ins('retention_policies', { record_type, retention_years }));

    // --- installations and projects
    ins('installations', { installation_id: 'I-HAL-1', client_id: 'C-HAL', name: 'Halden Refinery Unit 3', location: 'Rotterdam', equipment_configuration: 'Spring-loaded PRVs, 2019 retrofit' });
    ins('installations', { installation_id: 'I-HAL-2', client_id: 'C-HAL', name: 'Halden Coastal Terminal', location: 'Santos', equipment_configuration: 'Pilot-operated PRVs, salt-air exposure' });
    ins('installations', { installation_id: 'I-COR-1', client_id: 'C-COR', name: 'Corvia Boiler House B', location: 'Singapore', equipment_configuration: 'Water-tube boilers' });

    ins('projects', { project_id: 'PRJ-100', name: 'Halden Unit 3 integrity programme', office_id: 'LON', client_id: 'C-HAL', manager_id: 'u-parveen', is_restricted: 0 });
    ins('projects', { project_id: 'PRJ-200', name: 'Corvia boiler tube failure review', office_id: 'SIN', client_id: 'C-COR', manager_id: 'u-pervaiz', is_restricted: 1 });
    ins('projects', { project_id: 'PRJ-300', name: 'Halden terminal pipeline survey', office_id: 'HOU', client_id: 'C-HAL', manager_id: 'u-parveen', is_restricted: 0 });
    const members = {
      'PRJ-100': ['u-parveen', 'u-ali', 'u-saima', 'u-pasha', 'u-rabia', 'u-rizwan', 'u-kamran', 'u-ehsan'],
      'PRJ-200': ['u-pervaiz', 'u-pasha', 'u-tariq', 'u-sameer'],
      'PRJ-300': ['u-parveen', 'u-ehsan', 'u-ali', 'u-chirag'],
    };
    Object.entries(members).forEach(([project_id, us]) => us.forEach((user_id) =>
      ins('project_members', { project_id, user_id, joined_at: '2026-03-01' })));
    db.run("UPDATE project_members SET active = 0 WHERE project_id = 'PRJ-200' AND user_id = 'u-sameer'"); // past project

    // Clients' lists of authorised personnel (Tariq is NOT on Halden's list)
    ['u-ali', 'u-sameer', 'u-pasha', 'u-ehsan', 'u-chirag'].forEach((u) => ins('authorised_personnel', { client_id: 'C-HAL', user_id: u }));
    ['u-pasha', 'u-tariq', 'u-sameer', 'u-ehsan'].forEach((u) => ins('authorised_personnel', { client_id: 'C-COR', user_id: u }));

    // --- knowledge resources
    ins('resources', { resource_id: 'PROC-PRV', title: 'Pressure Relief Valve Inspection Procedure', resource_type: 'procedure', summary: 'Master procedure for in-service PRV inspection.', owner_office: 'LON' });
    ins('procedures', { procedure_id: 'PROC-PRV', is_master: 1 });
    ins('resources', { resource_id: 'LES-CUI', title: 'Lessons learned: corrosion under insulation at coastal sites', resource_type: 'lesson', summary: 'Broadly useful lessons from several projects.', owner_office: 'SIN' });
    ins('resources', { resource_id: 'LES-COR', title: 'Corvia Boiler House B tube failure - root cause notes', resource_type: 'lesson', summary: 'Confidential client findings.', is_restricted: 1, project_id: 'PRJ-200', owner_office: 'SIN' });

    const addVersion = (v, sections) => {
      const content_hash = versionHash(v.title, sections);
      ins('procedure_versions', { ...v, content_hash });
      sections.forEach((s) => ins('sections', { ...s, version_id: v.version_id }));
    };
    const v1Sections = [
      { section_id: 'SEC-1-1', seq: 1, title: 'Scope', body: 'Applies to spring-loaded and pilot-operated relief valves in hydrocarbon service.', owner_type: 'asterion', contributed_by: 'u-ali' },
      { section_id: 'SEC-1-2', seq: 2, title: 'Bench test method', body: 'Raise inlet pressure at 2% per second; record set pressure on three consecutive lifts.', owner_type: 'partner', owner_partner_id: 'P-MER', contributed_by: 'u-pasha' },
      { section_id: 'SEC-1-3', seq: 3, title: 'Appendix A - Halden Unit 3 isolation steps', body: 'Close block valves BV-301/302 in sequence; confirm with Halden control room.', owner_type: 'client', owner_client_id: 'C-HAL', usage_restriction: 'view only: no reuse in shared guidance', is_appendix: 1, contributed_by: 'u-ali' },
    ];
    addVersion({ version_id: 'PV-PRV-1', procedure_id: 'PROC-PRV', version_no: 1, title: 'Pressure Relief Valve Inspection Procedure', status: 'published', submitted_by: 'u-ali', submitted_at: '2026-06-02 10:00:00', approval_date: '2026-06-10', published_at: '2026-06-11 09:00:00', published_by: 'u-kamran' }, v1Sections);
    ins('approvals', { approval_id: 'APR-1', version_id: 'PV-PRV-1', reviewer_id: 'u-rabia', approved_content_hash: versionHash('Pressure Relief Valve Inspection Procedure', v1Sections), outcome: 'approved', approval_date: '2026-06-10 15:00:00' });

    // Revision 2 is under review: Rizwan contributed the changed test-method section, so he cannot approve it.
    const v2Sections = [
      { ...v1Sections[0], section_id: 'SEC-2-1' },
      { section_id: 'SEC-2-2', seq: 2, title: 'Bench test method', body: 'Raise inlet pressure at 1% per second; record set pressure on three consecutive lifts; reject if spread > 3%.', owner_type: 'partner', owner_partner_id: 'P-MER', contributed_by: 'u-rizwan' },
      { ...v1Sections[2], section_id: 'SEC-2-3' },
    ];
    addVersion({ version_id: 'PV-PRV-2', procedure_id: 'PROC-PRV', version_no: 2, title: 'Pressure Relief Valve Inspection Procedure', status: 'under_review', submitted_by: 'u-ali', submitted_at: '2026-11-15 11:00:00' }, v2Sections);

    // Approved variant: Portuguese translation with a local modification (Sao Paulo office)
    const variantPT = { variant_id: 'AV-PRV-PT', base_version_id: 'PV-PRV-1', title: 'Procedimento de inspecao de valvulas de alivio (PT-BR)', is_translation: 1, language: 'pt-BR', region: 'Americas', local_modification: 'Adds step 4b: manual drain check for salt-air exposure',
      body: '1. Escopo: valvulas de alivio com mola e pilotadas.\n2. Ensaio em bancada: elevar a pressao de entrada a 2% por segundo; registrar a pressao de abertura em tres disparos.\n4b. Verificacao manual do dreno (exposicao a nevoa salina).',
      created_by: 'u-ehsan', adapting_office: 'SAO', status: 'approved', approved_by: 'u-laila', approval_date: '2026-07-01' };
    ins('approved_variants', { ...variantPT, content_hash: variantHash(variantPT) });
    ins('variant_installations', { variant_id: 'AV-PRV-PT', installation_id: 'I-HAL-2' });

    // --- certifications (Tariq's expires during the December assignment window)
    const cert = (id, user_id, issue, expiry, name = 'API 510 Pressure Vessel Inspector') =>
      ins('certifications', { certification_id: id, user_id, name, issue_date: issue, expiry_date: expiry });
    cert('CERT-ALI', 'u-ali', '2024-01-01', '2027-03-01');
    cert('CERT-SAMEER', 'u-sameer', '2025-01-01', '2028-01-01');
    cert('CERT-TARIQ', 'u-tariq', '2023-12-10', '2026-12-10');
    cert('CERT-EHSAN', 'u-ehsan', '2025-06-01', '2027-06-01');
    cert('CERT-PASHA', 'u-pasha', '2025-02-01', '2027-02-01');
    cert('CERT-CHIRAG', 'u-chirag', '2022-01-01', '2026-10-01');   // expired

    // --- existing booking: Houston office has Sameer on 2 Dec 08:00-10:00 (part of a day)
    ins('specialist_requests', { request_id: 'REQ-OLD', project_id: 'PRJ-300', requested_by: 'u-parveen', required_expertise: 'corrosion', required_certification: 'API 510', start_date: '2026-12-02', end_date: '2026-12-02', start_time: '08:00', end_time: '10:00', status: 'assigned', created_at: '2026-11-01 09:00:00' });
    ins('assignments', { assignment_id: 'ASG-OLD', request_id: 'REQ-OLD', specialist_id: 'u-sameer', status: 'confirmed', client_approval: 1, client_approved_by: 'u-chandni', client_approved_at: '2026-11-03 10:00:00', travel_arrangement_ref: 'TRV-8812', access_permission_ref: 'ACC-4410', created_at: '2026-11-01 12:00:00' });
    ins('reservations', { reservation_id: 'RSV-OLD', assignment_id: 'ASG-OLD', specialist_id: 'u-sameer', office_id: 'HOU', date: '2026-12-02', start_time: '08:00', end_time: '10:00' });

    // --- the disputed inspection (began on version 1; temporary exception by supervisor)
    ins('inspections', { inspection_id: 'INS-1', project_id: 'PRJ-100', installation_id: 'I-HAL-1', version_id: 'PV-PRV-1', engineer_id: 'u-ali', start_date: '2026-11-10' });
    // an inspection at the coastal terminal follows the approved Portuguese variant
    ins('inspections', { inspection_id: 'INS-2', project_id: 'PRJ-300', installation_id: 'I-HAL-2', version_id: 'PV-PRV-1', variant_id: 'AV-PRV-PT', engineer_id: 'u-ehsan', start_date: '2026-11-16' });
    ins('downloaded_guidance', { package_id: 'PKG-1', user_id: 'u-ali', version_id: 'PV-PRV-1', inspection_id: 'INS-1', download_date: '2026-11-09 18:00:00' });
    ins('inspection_records', { record_id: 'REC-1', inspection_id: 'INS-1', recorded_by: 'u-ali', observations: 'Day 1: PRV-12 lifted at 101% of set pressure. Seat leakage nil.', recorded_at: '2026-11-10 16:00:00', received_at: '2026-11-10 16:05:00', version_id: 'PV-PRV-1' });
    ins('submissions', { submission_id: 'SUB-ali-0001', record_id: 'REC-1', sent_by: 'u-ali', sent_date: '2026-11-10 16:04:00', received_at: '2026-11-10 16:05:00' });
    // second team revised the same record while Ali was offline
    ins('inspection_records', { record_id: 'REC-2', inspection_id: 'INS-1', recorded_by: 'u-ehsan', based_on_record: 'REC-1', observations: 'Second team: PRV-12 re-tested after cleaning, lifted at 99%.', recorded_at: '2026-11-12 11:00:00', received_at: '2026-11-12 11:02:00', version_id: 'PV-PRV-1' });
    ins('submissions', { submission_id: 'SUB-ehsan-0001', record_id: 'REC-2', sent_by: 'u-ehsan', sent_date: '2026-11-12 11:01:00', received_at: '2026-11-12 11:02:00' });
    ins('decisions', { decision_id: 'DEC-1', project_id: 'PRJ-100', recorded_by: 'u-saima', description: 'Temporary exception: use the portable test rig for step 2 until the calibrated bench returns.', decision_date: '2026-11-09 17:30:00', is_temporary_exception: 1, authorised_by: 'u-saima', expiry_date: '2026-11-30', version_id: 'PV-PRV-1', inspection_id: 'INS-1' });

    // --- history for the Directors' dashboard (completed inspections Q2-Q3 2026)
    const hist = [
      ['PRJ-100', 'I-HAL-1', 'u-ali', '2026-04-14'], ['PRJ-100', 'I-HAL-1', 'u-ehsan', '2026-05-20'],
      ['PRJ-300', 'I-HAL-2', 'u-ehsan', '2026-05-28'], ['PRJ-300', 'I-HAL-2', 'u-chirag', '2026-06-03'],
      ['PRJ-100', 'I-HAL-1', 'u-pasha', '2026-07-08'], ['PRJ-300', 'I-HAL-2', 'u-ali', '2026-07-22'],
      ['PRJ-300', 'I-HAL-2', 'u-ehsan', '2026-08-12'], ['PRJ-100', 'I-HAL-1', 'u-ali', '2026-08-30'],
      ['PRJ-300', 'I-HAL-2', 'u-ehsan', '2026-09-15'], ['PRJ-100', 'I-HAL-1', 'u-pasha', '2026-09-25'],
      ['PRJ-200', 'I-COR-1', 'u-tariq', '2026-08-02'], ['PRJ-200', 'I-COR-1', 'u-sameer', '2026-06-18'],
      ['PRJ-200', 'I-COR-1', 'u-pasha', '2026-09-09'],
    ];
    hist.forEach(([project_id, installation_id, engineer_id, start_date], i) => ins('inspections', {
      inspection_id: `INS-H${String(i + 1).padStart(2, '0')}`, project_id, installation_id, version_id: 'PV-PRV-1',
      engineer_id, start_date, status: 'completed' }));

    // --- audit trail for the seeded history
    const audit = (user_id, action, entity_type, entity_id, details, timestamp) =>
      ins('audit_records', { user_id, action, entity_type, entity_id, details, timestamp });
    audit('u-ali', 'SUBMIT_VERSION', 'procedure_version', 'PV-PRV-1', 'Version 1 submitted', '2026-06-02T10:00:00Z');
    audit('u-rabia', 'APPROVE_VERSION', 'procedure_version', 'PV-PRV-1', 'Approved exact content hash', '2026-06-10T15:00:00Z');
    audit('u-kamran', 'PUBLISH_VERSION', 'procedure_version', 'PV-PRV-1', 'Published', '2026-06-11T09:00:00Z');
    audit('u-ali', 'DOWNLOAD_GUIDANCE', 'inspection', 'INS-1', 'Package PKG-1 = PV-PRV-1', '2026-11-09T18:00:00Z');
    audit('u-saima', 'AUTHORISE_EXCEPTION', 'inspection', 'INS-1', 'DEC-1 portable test rig, expires 2026-11-30', '2026-11-09T17:30:00Z');
    audit('u-ali', 'START_INSPECTION', 'inspection', 'INS-1', 'Pinned to PV-PRV-1', '2026-11-10T08:00:00Z');
    audit('u-ali', 'SUBMIT_RECORD', 'inspection', 'INS-1', 'REC-1 via SUB-ali-0001', '2026-11-10T16:05:00Z');
    audit('u-ehsan', 'SUBMIT_RECORD', 'inspection', 'INS-1', 'REC-2 via SUB-ehsan-0001 (based on REC-1)', '2026-11-12T11:02:00Z');
    audit('u-ali', 'SUBMIT_VERSION', 'procedure_version', 'PV-PRV-2', 'Version 2 submitted', '2026-11-15T11:00:00Z');
    audit('u-ehsan', 'START_INSPECTION', 'inspection', 'INS-2', 'Pinned to PV-PRV-1, following variant AV-PRV-PT', '2026-11-16T08:00:00Z');
  });
}
