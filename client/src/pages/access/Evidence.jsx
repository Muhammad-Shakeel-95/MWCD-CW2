import { useParams, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useApi } from '../../hooks.js';
import { api } from '../../api.js';
import { Card, Badge, Loading, ErrorBox, Check, Field, Warn, fmt, short } from '../../components/ui.jsx';

/** Demonstrate Inspection Evidence: the client's three questions answered from stored, unchangeable data. */
export default function Evidence() {
  const { id } = useParams();
  const nav = useNavigate();
  const [q, setQ] = useState(id || 'INS-1');
  const ev = useApi(id ? `/evidence/inspections/${id}` : null, [id]);
  return (
    <>
      <h1>Demonstrate Inspection Evidence</h1>
      <p className="sub">Which procedure was used, who allowed it, and whether the engineer was qualified that day.</p>
      <Card><form className="row" onSubmit={(e) => { e.preventDefault(); nav(`/evidence/${q}`); }}>
        <Field label="Inspection ID"><input value={q} onChange={(e) => setQ(e.target.value)} /></Field><button>Show evidence</button></form></Card>
      {id && (ev.loading ? <Loading /> : ev.error ? <ErrorBox error={ev.error} /> : <Report e={ev.data} id={id} />)}
    </>
  );
}

/** Exports the report with its SHA-256 so any later change is detectable. */
async function exportReport(id, setInfo) {
  const out = await api.get(`/evidence/inspections/${id}/export`);
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `evidence-${id}.json`;
  a.click();
  setInfo(out.report_sha256);
}

function Report({ e, id }) {
  const info = e.information_available;
  const [hash, setHash] = useState(null);
  const q = e.engineer_qualified;
  return (
    <>
      <Card title={`${e.inspection.installation_name} · ${e.inspection.project_name}`}
        actions={<button className="secondary" onClick={() => exportReport(id, setHash)}>Export report</button>}>
        <div className="small">Client {e.inspection.client_name} · engineer {e.inspection.engineer_name} · began {e.inspection.start_date} · generated {fmt(e.generated_at)} by {e.generated_by} (this access is logged)</div>
        {hash && <div className="small mono">Exported. Report SHA-256 {hash}</div>}
      </Card>
      {e.gaps?.length > 0 && <Card title="Evidence gaps">{e.gaps.map((g) => <Warn key={g}>{g}</Warn>)}</Card>}
      <Card title="1. What information was available">
        <Check ok={info.published_when_inspection_began} label={`Procedure v${info.version_no} was the published version when the inspection began`} detail={`published ${fmt(info.published_at)}`} />
        <Check ok={info.hash_verified} label="Content unchanged since approval" detail={<span className="mono">hash {short(info.content_hash)}</span>} />
        <Check ok={info.approvals.length > 0 && info.approvals.every((a) => a.approved_exact_content)} label="Approvals cover this exact content"
          detail={info.approvals.map((a) => `${a.reviewer} ${a.outcome} ${fmt(a.date)}`).join('; ')} />
        {info.variant && <>
          <Check ok={info.variant.approved_when_inspection_began && info.variant.applies_to_installation && info.variant.hash_verified}
            label={`Followed approved variant “${info.variant.title}” (adapts ${info.variant.adapts})`}
            detail={`${info.variant.region}${info.variant.language ? ' · ' + info.variant.language : ''} · approved by ${info.variant.approved_by} on ${info.variant.approval_date}${info.variant.approved_when_inspection_began ? '' : ' (after the inspection began)'} · ${info.variant.applies_to_installation ? 'applies to this installation' : 'does not apply to this installation'} · hash ${info.variant.hash_verified ? 'verified' : 'does not match'}`} />
          <div className="section-block asterion"><b>Variant text</b>{info.variant.local_modification && <div className="small">Local modification: {info.variant.local_modification}</div>}
            <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{info.variant.body}</div></div>
        </>}
        <h3>{info.variant ? 'Master sections it adapts' : 'Sections in force'}</h3>
        {info.redacted && <Warn>You are not on this project, so client-supplied content is redacted.</Warn>}
        {info.sections.map((s) => <div key={s.seq} className={`section-block ${s.owner_type}`}><b>{s.seq}. {s.title}</b> <Badge tone="muted">{s.owner}</Badge>{s.is_withdrawn ? <Badge tone="bad">since withdrawn – kept for this record</Badge> : null}<div className="small">{s.body}</div></div>)}
        {info.later_versions.length > 0 && <p className="small">Later versions: {info.later_versions.map((v) => `v${v.version_no} (${v.status}${v.published_at ? ', published ' + fmt(v.published_at) : ''})`).join(', ')}</p>}
        <p className="small">Guidance downloaded: {info.downloaded_packages.map((p) => `${p.user_name} ${fmt(p.download_date)} (${p.package_id})`).join('; ') || 'none'}</p>
      </Card>
      <Card title="2. Who authorised its use">
        {e.who_authorised.length === 0 ? <p className="muted">No decisions recorded.</p> : e.who_authorised.map((d) => (
          <Check key={d.decision_id} ok={d.valid_at_start} label={d.is_temporary_exception ? `Temporary exception authorised by ${d.authorised_by_name}` : `Decision recorded by ${d.recorded_by_name}`}
            detail={`${d.description} · ${fmt(d.decision_date)}${d.expiry_date ? ` · expires ${d.expiry_date}` : ''}`} />))}
      </Card>
      <Card title="3. Was the engineer qualified at the time">
        <Check ok={q.pass} label={`Certification: ${q.engineer} on ${q.at}`} detail={q.detail} />
        <Check ok={q.on_client_list} label="Client acceptance" detail={q.on_client_list ? "On the client's list of authorised personnel" : 'Not on the client list'} />
        {q.assignment && <Check ok={q.assignment.client_approval === 1} label={`Assignment ${q.assignment.assignment_id} (${q.assignment.status})`}
          detail={q.assignment.client_approval ? `Approved by ${q.assignment.client_approved_by} ${fmt(q.assignment.client_approved_at)}` : 'Not approved by the client'} />}
      </Card>
      <Card title="Records, submissions and audit trail">
        <ul className="small">{e.records.map((r) => <li key={r.record_id}>{r.record_id} by {r.recorded_by_name}, recorded {fmt(r.recorded_at)}, received {fmt(r.received_at)}
          {r.version_id ? ` · guidance ${r.version_id}` : ''}{r.exception_ref ? ` · under ${r.exception_ref}` : ''}
          {r.client_signature ? ` · signed by ${r.client_signature}` : ''}{r.is_consolidated ? ' · consolidated' : ''}{r.has_conflict ? ' · conflict' : ''}
          {r.submissions?.length ? ` · submitted as ${r.submissions.map((s) => `${s.submission_id}${s.resend_count ? ` (resent ×${s.resend_count})` : ''}`).join(', ')}` : ''}</li>)}</ul>
        <table><tbody>{e.audit_trail.map((a) => <tr key={a.audit_id}><td className="small">{fmt(a.timestamp)}</td><td>{a.user_name}</td><td><Badge tone="info">{a.action}</Badge></td><td className="small">{a.details}</td></tr>)}</tbody></table>
      </Card>
    </>
  );
}
