import { useState } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { useApi, useAction } from '../../hooks.js';
import { Card, Loading, ErrorBox, Ok, fmt } from '../../components/ui.jsx';

/** Client: Approve Proposed Specialist and sign inspection records. */
export default function ClientPortal() {
  const { user } = useAuth();
  const requests = useApi('/specialist-requests');
  const toSign = useApi('/client/records-to-sign');
  const [reasons, setReasons] = useState({});
  const decide = useAction(async (aid, approve) => {
    const r = await api.post(`/assignments/${aid}/client-decision`, { approve, reason: reasons[aid] });
    requests.reload(); return r;
  });
  const sign = useAction(async (rid) => { const r = await api.post(`/records/${rid}/sign`, { signatory: user.name }); toSign.reload(); return r; });

  const proposed = (requests.data || []).flatMap((r) => r.assignments.filter((a) => a.status === 'proposed').map((a) => ({ ...a, request: r })));
  return (
    <>
      <h1>{user.client_name}: Client Portal</h1>
      <Card title="Approve Proposed Specialist">
        <ErrorBox error={decide.error} />
        {requests.loading ? <Loading /> : proposed.length === 0 ? <p className="muted">No specialists waiting for your approval.</p> : proposed.map((a) => (
          <div key={a.assignment_id} className="section-block">
            <b>{a.specialist_name}</b> for {a.project_name} <div className="small">{a.start_date} → {a.end_date}, {a.start_time}–{a.end_time} · {a.required_expertise}</div>
            {a.replaces_assignment_id && <div className="small" style={{ color: 'var(--ink)' }}>Replacement: your earlier approval does not apply to a new specialist.</div>}
            <div className="row" style={{ marginTop: '.4rem' }}>
              <button onClick={() => decide.run(a.assignment_id, true)}>Approve</button>
              <input placeholder="Reason, if you reject" value={reasons[a.assignment_id] || ''} style={{ flex: 1 }}
                onChange={(e) => setReasons({ ...reasons, [a.assignment_id]: e.target.value })} />
              <button className="danger" onClick={() => decide.run(a.assignment_id, false)}>Reject</button></div>
          </div>))}
        <Ok>{decide.result && `${decide.result.specialist_name}: ${decide.result.status}${decide.result.travel_arrangement_ref ? ` · travel ${decide.result.travel_arrangement_ref}, access ${decide.result.access_permission_ref} issued` : ''}`}</Ok>
      </Card>
      <Card title="Records waiting for your signature">
        <p className="small muted">Your signed copy is locked. Later consolidated records link to it but never change it.</p>
        <ErrorBox error={sign.error} />
        <table><tbody>{toSign.data?.map((r) => (
          <tr key={r.record_id}><td className="small">{r.record_id}<br />{r.project_name}<br />{r.recorded_by_name}, {fmt(r.recorded_at)}</td><td>{r.observations}</td>
            <td><button onClick={() => sign.run(r.record_id)}>Sign</button></td></tr>))}
          {toSign.data?.length === 0 && <tr><td className="muted">Nothing to sign.</td></tr>}</tbody></table>
        <Ok>{sign.result && `Signed ${sign.result.record_id}`}</Ok>
      </Card>
    </>
  );
}
