import { useState } from 'react';
import { api } from '../../api.js';
import { useApi, useAction } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox, Ok, Warn, Field, fmt } from '../../components/ui.jsx';

/** Knowledge Steward: Publish Approved Revision (+ Notify Affected Projects) and Withdraw Partner Contribution. */
export default function Publishing() {
  const queue = useApi('/publishing-queue');
  const withdrawals = useApi('/withdrawals');
  const [pub, setPub] = useState({});            // per version: { publication_type, adoption_deadline }
  const publish = useAction(async (id) => { const r = await api.post(`/versions/${id}/publish`, pub[id] || { publication_type: 'standard' }); queue.reload(); return r; });
  const [scopeId, setScopeId] = useState(null);
  const scope = useApi(scopeId ? `/withdrawals/${scopeId}/scope` : null, [scopeId]);
  const [disputed, setDisputed] = useState([]);
  const process = useAction(async () => {
    const r = await api.post(`/withdrawals/${scopeId}/process`, { disputed_section_ids: disputed });
    withdrawals.reload(); setScopeId(null); setDisputed([]); return r;
  });
  const setP = (id, patch) => setPub({ ...pub, [id]: { publication_type: 'standard', ...pub[id], ...patch } });
  return (
    <>
      <h1>Publish &amp; Withdrawals</h1>
      <Card title="Approved revisions ready to publish">
        <p className="small muted">Publishing makes this revision the one used for new work. Inspections already running keep their version, and their projects are told. A Mandatory publication has a deadline to adopt it.</p>
        <ErrorBox error={queue.error || publish.error} />
        {queue.loading ? <Loading /> : (
          <table><thead><tr><th>Revision</th><th>Affects</th><th>Publication type</th><th /></tr></thead>
            <tbody>{(queue.data || []).map((v) => (
              <tr key={v.version_id}>
                <td>{v.title} v{v.version_no} {v.is_correction ? <Badge tone="warn">correction</Badge> : null}<div className="small muted">approved {v.approval_date}</div>
                  {v.withdrawn_sections > 0 && <div className="small" style={{ color: 'var(--bad)' }}>{v.withdrawn_sections} withdrawn section(s): replace before publishing</div>}</td>
                <td className="small">{v.affected_inspections} active inspection(s)</td>
                <td><div className="row">
                  <select value={pub[v.version_id]?.publication_type || 'standard'} onChange={(e) => setP(v.version_id, { publication_type: e.target.value })} style={{ width: 'auto' }}>
                    <option value="standard">Standard</option><option value="mandatory">Mandatory (safety-critical)</option></select>
                  {pub[v.version_id]?.publication_type === 'mandatory' && <input type="date" style={{ width: 'auto' }} value={pub[v.version_id]?.adoption_deadline || ''}
                    onChange={(e) => setP(v.version_id, { adoption_deadline: e.target.value })} title="Adoption deadline" />}</div></td>
                <td><button disabled={publish.busy} onClick={() => publish.run(v.version_id)}>Publish</button></td></tr>))}
              {(queue.data || []).length === 0 && <tr><td colSpan="4" className="muted">Nothing waiting.</td></tr>}</tbody></table>
        )}
        {publish.result && <Ok>Published v{publish.result.version.version_no} ({publish.result.version.publication_type}). {publish.result.affected.length} active inspection(s): their projects have been notified.</Ok>}
      </Card>
      <Card title="Partner withdrawal requests">
        <Warn>Withdrawn sections are frozen, not deleted: completed inspection records stay readable, but the sections cannot be used in new versions, new work or publication.</Warn>
        <ErrorBox error={withdrawals.error || process.error} />
        {withdrawals.loading ? <Loading /> : (
          <table><thead><tr><th>Procedure</th><th>Partner</th><th>Requested</th><th>Reason</th><th>Status</th><th /></tr></thead>
            <tbody>{(withdrawals.data || []).map((w) => (
              <tr key={w.request_id}><td>{w.procedure_title}</td><td>{w.partner_name}<div className="small muted">{w.requested_by_name}</div></td>
                <td className="small">{fmt(w.request_date)}</td><td className="small">{w.reason}</td>
                <td><Badge>{w.status}</Badge> {w.sections_frozen != null && <span className="small">{w.sections_frozen} frozen{w.disputed_sections ? `, disputed: ${w.disputed_sections}` : ''}</span>}</td>
                <td>{w.status === 'requested' && <button className="secondary" onClick={() => { setScopeId(w.request_id); setDisputed([]); }}>Review sections</button>}</td></tr>))}
              {(withdrawals.data || []).length === 0 && <tr><td colSpan="6" className="muted">No requests.</td></tr>}</tbody></table>
        )}
      </Card>
      {scopeId && scope.data && (
        <Card title={`Withdraw Partner Contribution: ${scopeId}`}>
          <p className="small">All the partner's sections, in every version. Leave them all unticked to withdraw them all. Tick a section if its owner is disputed: it is paused and passed up for a decision.</p>
          <table><thead><tr><th>Disputed?</th><th>Section</th><th>Version</th></tr></thead>
            <tbody>{scope.data.sections.map((s) => (
              <tr key={s.section_id} className={s.is_withdrawn ? 'dim' : ''}>
                <td><input type="checkbox" disabled={!!s.is_withdrawn} checked={disputed.includes(s.section_id)}
                  onChange={(e) => setDisputed(e.target.checked ? [...disputed, s.section_id] : disputed.filter((x) => x !== s.section_id))} /></td>
                <td>{s.title}{s.is_withdrawn ? ' (already withdrawn)' : ''}</td><td>v{s.version_no} <Badge>{s.version_status}</Badge></td></tr>))}</tbody></table>
          {scope.data.variants.length > 0 && <Warn>Variants/translations built on these versions will be flagged for rework: {scope.data.variants.map((v) => v.title).join('; ')}</Warn>}
          {scope.data.active_work.length > 0 && <Warn>Active work using these versions: {scope.data.active_work.map((a) => `${a.inspection_id} (${a.project_name})`).join(', ')}. Their project managers will be notified.</Warn>}
          <Field label="Effective date"><input type="date" value={new Date().toISOString().slice(0, 10)} disabled /></Field>
          <div className="row"><button className="danger" disabled={process.busy} onClick={() => process.run()}>Confirm withdrawal</button>
            <button className="link" onClick={() => setScopeId(null)}>cancel</button></div>
        </Card>
      )}
      {process.result && <Ok>Withdrawn: {process.result.sections_frozen} section(s) frozen. The partner, authors and affected project managers have been notified.</Ok>}
    </>
  );
}
