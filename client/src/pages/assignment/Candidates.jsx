import { useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../api.js';
import { useApi, useAction } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox, Ok, Warn, Check } from '../../components/ui.jsx';

/** Check Specialist Suitability for every specialist, then reserve, replace, suspend or extend. */
export default function Candidates() {
  const { id } = useParams();
  const cand = useApi(`/specialist-requests/${id}/candidates`);
  const reqs = useApi('/specialist-requests');
  const request = reqs.data?.find((r) => r.request_id === id);
  const reload = () => { cand.reload(); reqs.reload(); };
  const propose = useAction(async (sid) => { const r = await api.post(`/specialist-requests/${id}/assignments`, { specialist_id: sid }); reload(); return r; });
  const [replaceWith, setReplaceWith] = useState('');
  const [replaceReason, setReplaceReason] = useState('');
  const act = useAction(async (kind, aid, body) => { const r = await api.post(`/assignments/${aid}/${kind}`, body); reload(); return r; });
  const [slot, setSlot] = useState({ date: '', start_time: '', end_time: '' });
  const extend = useAction(async (aid) => { const r = await api.post(`/assignments/${aid}/extend`, { slots: [slot] }); reload(); return r; });

  if (cand.loading) return <Loading what="candidates" />;
  if (cand.error) return <ErrorBox error={cand.error} />;
  const r = cand.data.request;
  const live = request?.assignments.filter((a) => ['proposed', 'confirmed', 'suspended'].includes(a.status)) || [];
  return (
    <>
      <h1>Specialist for {r.project_name}</h1>
      <p className="sub">{r.required_expertise} · {r.required_certification} · {r.start_date} → {r.end_date}, {r.start_time}–{r.end_time} each day</p>
      {r.is_urgent ? <p><Badge tone="bad">urgent</Badge></p> : null}
      {live.map((a) => (
        <Card key={a.assignment_id} title={`Assignment ${a.assignment_id}: ${a.specialist_name}${a.replaces_assignment_id ? ` (proposed replacement for ${a.replaces_assignment_id})` : ''}`} actions={<Badge>{a.status}</Badge>}>
          <div className="small">Client approval: {a.client_approval ? `yes (${a.client_approved_by_name})` : 'waiting for the client'} ·
            Travel {a.travel_arrangement_ref || '—'} · Access {a.access_permission_ref || '—'}</div>
          {a.suspension_reason && <Warn>Suspended: {a.suspension_reason}</Warn>}
          <div className="small">Reserved: {a.reservations.map((x) => `${x.date} ${x.start_time}-${x.end_time} (${x.status})`).join(', ')}</div>
          <div className="row" style={{ marginTop: '.6rem' }}>
            {a.status !== 'suspended'
              ? <button className="danger" disabled={act.busy} onClick={() => act.run('suspend', a.assignment_id, { reason: 'Pending certification check' })}>Suspend Assignment</button>
              : <button disabled={act.busy} onClick={() => act.run('reinstate', a.assignment_id, {})}>Reinstate</button>}
          </div>
          {a.status !== 'suspended' && (
            <details className="more">
              <summary>Extend Existing Booking</summary>
              <div className="row">
                <input type="date" aria-label="Date" value={slot.date} onChange={(e) => setSlot({ ...slot, date: e.target.value })} style={{ width: 'auto' }} />
                <input type="time" aria-label="Start time" value={slot.start_time} onChange={(e) => setSlot({ ...slot, start_time: e.target.value })} style={{ width: 'auto' }} />
                <input type="time" aria-label="End time" value={slot.end_time} onChange={(e) => setSlot({ ...slot, end_time: e.target.value })} style={{ width: 'auto' }} />
                <button className="secondary" disabled={!slot.date || !slot.start_time || !slot.end_time || extend.busy} onClick={() => extend.run(a.assignment_id)}>Extend</button>
              </div>
            </details>)}
          {!(a.status === 'proposed' && a.replaces_assignment_id) && (
            <details className="more">
              <summary>Replace Specialist</summary>
              <div className="row">
                <select aria-label="Replacement" value={replaceWith} onChange={(e) => setReplaceWith(e.target.value)} style={{ width: 200 }}>
                  <option value="">Replace with…</option>
                  {cand.data.candidates.filter((c) => c.user_id !== a.specialist_id).map((c) => <option key={c.user_id} value={c.user_id}>{c.name}{c.suitable ? '' : ' (not suitable)'}</option>)}
                </select>
                <input aria-label="Reason for replacement" placeholder="Reason (required)" value={replaceReason} onChange={(e) => setReplaceReason(e.target.value)} style={{ width: 220 }} />
                <button className="secondary" disabled={!replaceWith || !replaceReason || act.busy}
                  onClick={() => act.run('replace', a.assignment_id, { specialist_id: replaceWith, reason: replaceReason })}>Replace</button>
              </div>
            </details>)}
        </Card>
      ))}
      <ErrorBox error={act.error || propose.error || extend.error} />
      <Ok>{extend.result && `Booking extended: ${extend.result.reservations.filter((x) => x.status === 'confirmed').length} confirmed slot(s).`}</Ok>
      {act.result?.original && <Ok>Replacement {act.result.assignment.specialist_name} proposed. The client's earlier approval does not apply, so the client has been asked to approve. {act.result.original.specialist_name} stays assigned until then; on approval their time is released and travel/access revoked.</Ok>}
      {act.result?.certification && <Warn>Certification check: {act.result.certification.detail}</Warn>}
      <Ok>{propose.result && `Proposed ${propose.result.specialist_name}; time reserved (${propose.result.reservations.length} slot(s)). Waiting for client approval.`}</Ok>

      <Card title="Check Specialist Suitability">
        <div className="table-wrap"><table>
          <thead><tr><th>Specialist</th><th>Experience</th><th>Current certification</th><th>Availability</th><th>Client acceptance</th><th /></tr></thead>
          <tbody>{cand.data.candidates.map((c) => (
            <tr key={c.user_id}>
              <td><b>{c.name}</b><div className="small muted">{c.office}</div>{c.suitable ? <Badge tone="ok">suitable</Badge> : <Badge tone="bad">not suitable</Badge>}
                {!c.authority.allowed && <div className="small" style={{ color: 'var(--bad)' }}>{c.authority.reasons.join('; ')}</div>}</td>
              <td><Check ok={c.checks.experience.pass} detail={c.checks.experience.detail} />
                <div className="small muted">History: {c.checks.experience.history.map((h, i) => <div key={i}>{h.project} – {h.client} ({h.inspections} insp.)</div>)}</div></td>
              <td><Check ok={c.checks.certification.pass} detail={c.checks.certification.detail} /></td>
              <td><Check ok={c.checks.availability.pass} detail={c.checks.availability.detail} /></td>
              <td><Check ok={c.checks.client_acceptance.pass} detail={c.checks.client_acceptance.detail} /></td>
              <td>{r.status === 'open' && <button disabled={!c.suitable || propose.busy} onClick={() => propose.run(c.user_id)}>Reserve</button>}</td>
            </tr>))}</tbody></table></div>
      </Card>
    </>
  );
}
