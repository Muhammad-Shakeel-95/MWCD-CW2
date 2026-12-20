import { useParams, Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { useApi, useAction } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox, Ok, Field, fmt } from '../../components/ui.jsx';
import VersionView from '../../components/VersionView.jsx';

/** Resource / procedure: version history, owners, variants; partners can Request Withdrawal of Contribution. */
export default function ResourceDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data: r, error, loading, reload } = useApi(`/resources/${id}`);
  const [sel, setSel] = useState(null);
  const [reason, setReason] = useState('');
  const withdraw = useAction(async () => { const x = await api.post('/withdrawals', { procedure_id: id, reason }); reload(); return x; });
  if (loading) return <Loading what="resource" />;
  if (error) return <ErrorBox error={error} />;
  const versions = r.versions || [];
  const shown = versions.find((v) => v.version_id === sel) || versions.find((v) => v.status === 'published') || versions[0];
  return (
    <>
      <h1>{r.title}</h1>
      <p className="sub">{r.summary}</p>
      {versions.length > 0 && (
        <div className="grid2" style={{ gridTemplateColumns: '260px 1fr' }}>
          <Card title="Versions">
            {versions.map((v) => (
              <div key={v.version_id} className="row" style={{ marginBottom: '.4rem' }}>
                <button className={shown.version_id === v.version_id ? '' : 'secondary'} onClick={() => setSel(v.version_id)}>v{v.version_no}</button>
                <Badge>{v.status}</Badge>
              </div>))}
            {user.roles.includes('author') && <p className="small"><Link to={`/revisions/new?procedure=${id}`}>Submit a revision →</Link></p>}
          </Card>
          <Card title={`Version ${shown.version_no}`}><VersionView v={shown} /></Card>
        </div>
      )}
      {r.variants?.length > 0 && (
        <Card title="Approved variants and translations">
          <table><thead><tr><th>Variant</th><th>Base</th><th>Office</th><th>Local modification</th><th>Installations</th><th>Status</th></tr></thead>
            <tbody>{r.variants.map((v) => (
              <tr key={v.variant_id}><td>{v.title}{v.is_translation ? <div className="small muted">translation · {v.language}</div> : null}</td>
                <td>v{v.base_version_no}</td><td>{v.adapting_office_name}</td><td className="small">{v.local_modification}</td>
                <td className="small">{v.installations}</td><td><Badge>{v.status}</Badge>
                  {v.needs_rework ? <div><Badge tone="bad">needs rework</Badge><div className="small">{v.rework_reason}</div></div> : null}</td></tr>))}</tbody></table>
        </Card>
      )}
      {r.withdrawals?.length > 0 && (
        <Card title="Withdrawal requests">
          <ul className="small">{r.withdrawals.map((w) => <li key={w.request_id}>{w.partner_name} ({w.requested_by_name}) {fmt(w.request_date)} – <Badge>{w.status}</Badge> {w.sections_frozen != null && `${w.sections_frozen} section(s) frozen`}</li>)}</ul>
        </Card>
      )}
      {user.user_type === 'partner' && versions.length > 0 && (
        <Card title="Request Withdrawal of Contribution">
          <p className="small muted">Your organisation's sections will be frozen: still readable in old versions and finished records, but not usable in new versions or new work.</p>
          <Field label="Reason"><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <button className="danger" disabled={withdraw.busy} onClick={() => withdraw.run()}>Request withdrawal</button>
          <ErrorBox error={withdraw.error} /><Ok>{withdraw.result && `Request ${withdraw.result.request_id} sent to the Knowledge Steward`}</Ok>
        </Card>
      )}
    </>
  );
}
