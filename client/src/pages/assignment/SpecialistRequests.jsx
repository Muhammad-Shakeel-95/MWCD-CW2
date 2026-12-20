import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useApi, useAction } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox, Ok, Field } from '../../components/ui.jsx';

/** Request Specialist Assistance: part-day slots over a date range; then pick a candidate. */
export default function SpecialistRequests() {
  const list = useApi('/specialist-requests');
  const projects = useApi('/me/projects');
  const [f, setF] = useState({ project_id: 'PRJ-100', required_expertise: 'corrosion', required_certification: 'API 510', is_urgent: true,
    start_date: '2026-12-02', end_date: '2026-12-04', start_time: '09:00', end_time: '13:00' });
  const create = useAction(async () => { const r = await api.post('/specialist-requests', f); list.reload(); return r; });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <>
      <h1>Specialist Requests</h1>
      <p className="sub">A specialist is suitable only if all four checks pass: experience, certification for the whole period, availability and client approval.</p>
      <div className="grid2" style={{ gridTemplateColumns: '360px 1fr' }}>
        <Card title="Request Specialist Assistance">
          <Field label="Project"><select value={f.project_id} onChange={set('project_id')}>
            {projects.data?.filter((p) => p.authority.allowed).map((p) => <option key={p.project_id} value={p.project_id}>{p.name}</option>)}</select></Field>
          <Field label="Expertise needed"><input value={f.required_expertise} onChange={set('required_expertise')} /></Field>
          <Field label="Certification needed"><input value={f.required_certification} onChange={set('required_certification')} /></Field>
          <div className="grid2"><Field label="From"><input type="date" value={f.start_date} onChange={set('start_date')} /></Field>
            <Field label="To"><input type="date" value={f.end_date} onChange={set('end_date')} /></Field></div>
          <div className="grid2"><Field label="Daily start"><input type="time" value={f.start_time} onChange={set('start_time')} /></Field>
            <Field label="Daily end"><input type="time" value={f.end_time} onChange={set('end_time')} /></Field></div>
          <label className="row small"><input type="checkbox" checked={f.is_urgent} onChange={set('is_urgent')} /> Urgent inspection</label>
          <div style={{ marginTop: '.6rem' }}><button disabled={create.busy} onClick={() => create.run()}>Create request</button></div>
          <ErrorBox error={create.error} />
          {create.result && <Ok>Created. <Link to={`/specialist-requests/${create.result.request_id}`}>Check candidates →</Link></Ok>}
        </Card>
        <Card title="Requests">
          <ErrorBox error={list.error} />
          {list.loading ? <Loading /> : (
            <table><thead><tr><th>Request</th><th>Period</th><th>Status</th><th>Assignments</th></tr></thead>
              <tbody>{(list.data || []).map((r) => (
                <tr key={r.request_id}>
                  <td><Link to={`/specialist-requests/${r.request_id}`}>{r.required_expertise}</Link> {r.is_urgent ? <Badge tone="bad">urgent</Badge> : null}
                    <div className="small muted">{r.project_name}</div></td>
                  <td className="small">{r.start_date} → {r.end_date}<br />{r.start_time}–{r.end_time}</td>
                  <td><Badge>{r.status}</Badge></td>
                  <td className="small">{r.assignments.map((a) => <div key={a.assignment_id}>{a.specialist_name} <Badge>{a.status}</Badge>{a.client_approval ? ' client approved' : ''}</div>)}</td>
                </tr>))}</tbody></table>
          )}
        </Card>
      </div>
    </>
  );
}
