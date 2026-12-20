import { useParams, Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { useApi, useAction } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox, Ok, Warn, Field, fmt } from '../../components/ui.jsx';
import VersionView from '../../components/VersionView.jsx';
import * as offline from '../../offline.js';

export default function InspectionDetail() {
  const { id } = useParams();
  const { user, has } = useAuth();
  const ins = useApi(`/inspections/${id}`);
  const [showProc, setShowProc] = useState(false);
  const pkg = offline.packages()[id];
  const download = useAction(async () => { const p = await api.post('/guidance/download', { inspection_id: id }); offline.savePackage(p); ins.reload(); return p; });
  const updates = useAction(() => api.get(`/guidance/${pkg.package_id}/updates`));
  const [obs, setObs] = useState('');
  const [sig, setSig] = useState('');
  const [exc, setExc] = useState('');
  const [queued, setQueued] = useState(null);
  const complete = useAction(async () => { const r = await api.post(`/inspections/${id}/complete`); ins.reload(); return r; });
  const [pick, setPick] = useState([]);
  const [cons, setCons] = useState({ observations: '', reason: '', resolved: true, request_client_signature: false });
  const consolidate = useAction(async () => {
    const r = await api.post('/records/consolidate', { inspection_id: id, source_record_ids: pick, ...cons });
    ins.reload(); setPick([]); return r;
  });

  if (ins.loading) return <Loading what="inspection" />;
  if (ins.error) return <ErrorBox error={ins.error} />;
  const i = ins.data;
  const isField = has('engineer');
  const latest = i.records.at(-1)?.record_id || null;
  const exceptions = i.decisions.filter((d) => d.is_temporary_exception && d.authorised_by);
  const picked = i.records.filter((r) => pick.includes(r.record_id));

  const record = () => {
    // Recorded on the device: based on the latest record the device knows about, with the guidance version it holds.
    const base = offline.isOffline() ? pkg?.latest_record_id ?? latest : latest;
    const item = offline.queueRecord(user.user_id, { inspection_id: id, based_on_record: base, observations: obs,
      client_signature: sig || undefined, version_id: pkg?.version?.version_id || i.version_id, exception_ref: exc || undefined });
    setQueued(item); setObs(''); setSig(''); setExc('');
  };

  return (
    <>
      <h1>{i.installation_name} {i.status === 'completed' ? <Badge tone="ok">completed</Badge> : null}</h1>
      <p className="sub">{i.project_name} · {i.inspection_id} · engineer {i.engineer_name} · began {i.start_date} · equipment: {i.equipment_configuration}</p>
      {i.is_flagged ? <Warn>Flagged: {i.flag_reason}</Warn> : null}
      <div className="grid2">
        <Card title={i.variant ? `Guidance followed: variant of v${i.version.version_no}` : `Procedure followed: v${i.version.version_no} (pinned when the inspection began)`}
          actions={<button className="secondary" onClick={() => setShowProc(!showProc)}>{showProc ? 'Hide' : 'Show'}</button>}>
          {i.variant && (
            <div className="section-block asterion">
              <b>{i.variant.title}</b> <Badge tone="info">{i.variant.is_translation ? `translation ${i.variant.language || ''}` : 'regional variant'}</Badge>
              {i.variant.needs_rework ? <Badge tone="bad">needs rework</Badge> : null}
              <div className="small muted">{i.variant.region} · adapts v{i.variant.base_version_no} · {i.variant.adapting_office_name} · approved by {i.variant.approved_by_name} {i.variant.approval_date}
                · hash {i.variant.hash_verified ? 'verified' : 'does not match'}</div>
              {i.variant.local_modification && <div className="small"><b>Local modification:</b> {i.variant.local_modification}</div>}
              {showProc && <div style={{ whiteSpace: 'pre-wrap', marginTop: '.4rem' }}>{i.variant.body}</div>}
            </div>
          )}
          {showProc && <>{i.variant && <h3>Master it adapts</h3>}<VersionView v={i.version} /></>}
          {exceptions.map((d) => <div key={d.decision_id} className="alert warn small">{d.decision_id}: temporary exception by {d.authorised_by_name} (expires {d.expiry_date}): {d.description}</div>)}
        </Card>
        {isField && (
          <Card title="Download Guidance for Offline Use">
            {pkg ? <p className="small">Package {pkg.package_id} on this device (v{pkg.version.version_no}, {fmt(pkg.downloaded_at)})</p> : <p className="small muted">No package on this device.</p>}
            <div className="row">
              <button disabled={download.busy} onClick={() => download.run()}>Download</button>
              {pkg && <button className="secondary" disabled={updates.busy} onClick={() => updates.run()}>Check for updates (reconnect)</button>}
            </div>
            <ErrorBox error={download.error || updates.error} />
            {updates.result && (updates.result.up_to_date ? <Ok>Guidance is up to date.</Ok>
              : updates.result.notices.map((n, k) => <Warn key={k}>{n.type.replaceAll('_', ' ')}: {n.message}</Warn>))}
          </Card>
        )}
      </div>

      {isField && i.status !== 'completed' && (
        <Card title="Record Inspection Observations">
          <p className="small muted">Saved on this device first, then sent when online (see <Link to="/outbox">Offline Outbox</Link>).
            {offline.simulatedOffline() ? ' This device is offline (simulated).' : ''}</p>
          {pkg && pkg.version.version_id !== i.version_id && <Warn>Your offline guidance (v{pkg.version.version_no}) differs from the version this inspection follows: the record will be flagged "possibly superseded guidance".</Warn>}
          <Field label="Observations"><textarea value={obs} onChange={(e) => setObs(e.target.value)} /></Field>
          {exceptions.length > 0 && (
            <Field label="Working under an authorised exception?">
              <select value={exc} onChange={(e) => setExc(e.target.value)}>
                <option value="">No</option>
                {exceptions.map((d) => <option key={d.decision_id} value={d.decision_id}>{d.decision_id}: {d.description.slice(0, 60)}</option>)}
              </select></Field>)}
          <Field label="Obtain Client Signature (optional)" hint="Name of the client representative signing on the device"><input value={sig} onChange={(e) => setSig(e.target.value)} /></Field>
          <div className="row">
            <button disabled={!obs} onClick={record}>Save to outbox</button>
            {(i.engineer_id === user.user_id) && <button className="secondary" disabled={complete.busy} onClick={() => complete.run()}>Mark inspection complete</button>}
          </div>
          {queued && <Ok>Queued as {queued.submission_id} (based on {queued.based_on_record || 'no earlier record'}). <Link to="/outbox">Go to outbox →</Link></Ok>}
          <ErrorBox error={complete.error} />
        </Card>
      )}

      <Card title="Inspection records">
        <table><thead><tr>{has('project_manager') && <th />}<th>Record</th><th>Observations</th><th>Status</th></tr></thead>
          <tbody>{i.records.map((r) => (
            <tr key={r.record_id}>
              {has('project_manager') && <td><input type="checkbox" checked={pick.includes(r.record_id)} onChange={(e) => setPick(e.target.checked ? [...pick, r.record_id] : pick.filter((x) => x !== r.record_id))} /></td>}
              <td className="small"><b>{r.record_id}</b> · {r.recorded_by_name}<br />{fmt(r.recorded_at)}
                <div className="muted">{[r.received_at && `received ${fmt(r.received_at)}`, r.based_on_record && `based on ${r.based_on_record}`,
                  r.version_id && `guidance ${r.version_id}`, r.exception_ref && `under ${r.exception_ref}`].filter(Boolean).join(' · ')}</div></td>
              <td>{r.observations}{r.sources.length > 0 && <div className="small muted">Consolidates {r.sources.join(', ')}{r.consolidation_reason ? ` · ${r.consolidation_reason}` : ''}</div>}
                {r.flag_reason && <div className="small flag">Flagged: {r.flag_reason}</div>}</td>
              <td>{r.signed_copy ? <Badge tone="ok">{`client-signed (${r.client_signature})`}</Badge> : <Badge tone="muted">unsigned</Badge>}
                {r.is_consolidated ? <Badge tone="info">consolidated</Badge> : null} {r.has_conflict ? <Badge tone="bad">conflict</Badge> : null}
                <div className="small muted">{r.submissions.map((s) => `${s.submission_id}${s.resend_count ? ` (resent ×${s.resend_count})` : ''}`).join(', ')}</div></td>
            </tr>))}</tbody></table>
        {has('project_manager') && (
          <div style={{ marginTop: '1rem' }}>
            <h3>Consolidate Inspection Record</h3>
            <p className="small muted">Tick two or more records to compare them. The consolidated record links to them; signed copies never change.</p>
            {picked.length >= 2 && (
              <div className="compare" style={{ marginBottom: '.8rem' }}>
                {picked.map((r) => (
                  <div key={r.record_id} className={`section-block ${r.signed_copy ? 'client' : 'asterion'}`}>
                    <b>{r.record_id}</b> {r.signed_copy ? <Badge tone="ok">signed copy</Badge> : null}
                    <div className="small muted">{r.recorded_by_name} · {fmt(r.recorded_at)}</div>
                    <div>{r.observations}</div>
                  </div>))}
              </div>)}
            <Field label="Consolidated findings"><textarea value={cons.observations} onChange={(e) => setCons({ ...cons, observations: e.target.value })} /></Field>
            <Field label="Reasons for the merged findings"><input value={cons.reason} onChange={(e) => setCons({ ...cons, reason: e.target.value })} /></Field>
            <label className="row small"><input type="checkbox" checked={!cons.resolved} onChange={(e) => setCons({ ...cons, resolved: !e.target.checked })} /> Findings contradict: keep in Conflict and ask the engineers to clarify</label>
            <label className="row small"><input type="checkbox" checked={cons.request_client_signature} onChange={(e) => setCons({ ...cons, request_client_signature: e.target.checked })} /> Ask the client to sign the consolidated record</label>
            <div className="row" style={{ marginTop: '.5rem' }}>
              <button disabled={pick.length < 2 || !cons.observations || consolidate.busy} onClick={() => consolidate.run()}>Consolidate {pick.length} records</button>
              {i.status !== 'completed' && <button className="secondary" disabled={complete.busy} onClick={() => complete.run()}>Mark inspection complete</button>}
            </div>
            <ErrorBox error={consolidate.error || complete.error} /><Ok>{consolidate.result && `Created ${consolidate.result.record_id}`}</Ok>
          </div>
        )}
      </Card>
      {has('security_staff', 'knowledge_steward', 'project_manager') && <p><Link to={`/evidence/${id}`}>Demonstrate Inspection Evidence →</Link></p>}
    </>
  );
}
