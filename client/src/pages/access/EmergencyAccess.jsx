import { useState } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { useApi, useAction } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox, Ok, Field, fmt } from '../../components/ui.jsx';

/** Grant Emergency Access (Supervisor); Security Staff review it; either can revoke it. */
export default function EmergencyAccess() {
  const { has } = useAuth();
  const grants = useApi('/emergency-access');
  const people = useApi(has('supervisor') ? '/users' : null);
  const [f, setF] = useState({ granted_to: 'u-tariq', project_id: 'PRJ-100', reason: 'Urgent leak check during HR service interruption', hours: 4 });
  const grant = useAction(async () => { const r = await api.post('/emergency-access', f); grants.reload(); return r; });
  const [note, setNote] = useState('');
  const review = useAction(async (id) => { const r = await api.post(`/emergency-access/${id}/review`, { note }); grants.reload(); return r; });
  const revoke = useAction(async (id) => { const r = await api.post(`/emergency-access/${id}/revoke`); grants.reload(); return r; });
  const now = new Date().toISOString();
  return (
    <>
      <h1>Emergency Access</h1>
      <p className="sub">Lets urgent work go on when a system is down or records conflict. It lasts 24 hours at most, is logged, and is checked by Security Staff.</p>
      {has('supervisor') && (
        <Card title="Grant Emergency Access">
          <div className="grid3">
            <Field label="Person"><select value={f.granted_to} onChange={(e) => setF({ ...f, granted_to: e.target.value })}>
              {people.data?.filter((u) => u.user_type !== 'client').map((u) => <option key={u.user_id} value={u.user_id}>{u.name}</option>)}</select></Field>
            <Field label="Project ID"><input value={f.project_id} onChange={(e) => setF({ ...f, project_id: e.target.value })} /></Field>
            <Field label="Hours"><input type="number" min="1" max="24" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
          </div>
          <Field label="Reason"><input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
          <button disabled={grant.busy} onClick={() => grant.run()}>Grant</button>
          <ErrorBox error={grant.error} /><Ok>{grant.result && `Granted ${grant.result.grant_id} until ${fmt(grant.result.expiry_time)}`}</Ok>
        </Card>
      )}
      <Card title="Grants">
        <ErrorBox error={grants.error || review.error || revoke.error} />
        {has('security_staff') && <Field label="Review note"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. justified, access ended on time" /></Field>}
        {grants.loading ? <Loading /> : (
          <table><thead><tr><th>Granted</th><th>To</th><th>Project</th><th>Reason</th><th>Expires</th><th>Review</th></tr></thead>
            <tbody>{(grants.data || []).map((g) => (
              <tr key={g.grant_id}><td className="small">{fmt(g.start_time)}<br />by {g.granted_by_name}</td><td>{g.granted_to_name}</td><td>{g.project_id}</td>
                <td className="small">{g.reason}</td>
                <td className="small">{fmt(g.expiry_time)} {g.expiry_time > now
                  ? <><Badge tone="warn">active</Badge> <button className="link" onClick={() => revoke.run(g.grant_id)}>revoke</button></>
                  : <Badge tone="muted">expired</Badge>}</td>
                <td>{g.is_reviewed ? <span className="small"><Badge tone="ok">reviewed</Badge> {g.reviewed_by_name}: {g.review_note}</span>
                  : has('security_staff') ? <button onClick={() => review.run(g.grant_id)}>Mark reviewed</button> : <Badge tone="warn">awaiting review</Badge>}</td></tr>))}
              {(grants.data || []).length === 0 && <tr><td colSpan="6" className="muted">No grants.</td></tr>}</tbody></table>
        )}
      </Card>
    </>
  );
}
