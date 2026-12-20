import { Badge, short, fmt } from './ui.jsx';

/** Shows one immutable procedure version: hash, approvals and owner-labelled sections. */
export default function VersionView({ v }) {
  return (
    <div>
      <div className="row small">
        <Badge>{v.status}</Badge>
        <span>v{v.version_no} · submitted by {v.submitted_by_name} {fmt(v.submitted_at)}</span>
        {v.published_at && <span>· published {fmt(v.published_at)}</span>}
        {v.is_correction ? <Badge tone="warn">correction</Badge> : null}
        {v.is_mandatory ? <Badge tone="bad">mandatory by {v.adoption_deadline}</Badge> : null}
      </div>
      <div className="small mono" title={v.content_hash}>
        content hash {short(v.content_hash)} {v.hash_verified ? <Badge tone="ok">verified</Badge> : <Badge tone="bad">does not match</Badge>}
      </div>
      <h3>Sections</h3>
      {v.sections.map((s) => (
        <div key={s.section_id} className={`section-block ${s.owner_type} ${s.is_withdrawn ? 'withdrawn' : ''}`}>
          <div className="row">
            <b>{s.seq}. {s.title}</b>
            <Badge tone={{ asterion: 'info', partner: 'partner', client: 'warn' }[s.owner_type] || 'muted'}>{s.owner_type === 'asterion' ? 'Asterion' : s.owner_partner_name || s.owner_client_name}</Badge>
            {s.is_appendix ? <Badge tone="muted">appendix</Badge> : null}
            {s.is_withdrawn ? <Badge tone="bad">withdrawn – frozen</Badge> : null}
            <span className="small muted" style={{ marginLeft: 'auto' }}>contributed by {s.contributor_name}</span>
          </div>
          <div>{s.body}</div>
          {s.usage_restriction && <div className="small" style={{ color: 'var(--ink)' }}>Usage: {s.usage_restriction}</div>}
        </div>
      ))}
      <h3>Approvals</h3>
      {v.approvals.length === 0 ? <p className="small muted">None yet.</p> : (
        <ul className="small">{v.approvals.map((a) => (
          <li key={a.approval_id}>{a.reviewer_name}: <Badge>{a.outcome}</Badge> {fmt(a.approval_date)}
            {a.approved_content_hash === v.content_hash ? ' – exact content' : ' – a different copy'} {a.comment && `– “${a.comment}”`}</li>))}
        </ul>
      )}
    </div>
  );
}
