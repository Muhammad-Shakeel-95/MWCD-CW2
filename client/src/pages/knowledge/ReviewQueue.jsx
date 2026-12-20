import { useState } from 'react';
import { api } from '../../api.js';
import { useApi, useAction } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox, Ok, Warn, Field, Check, fmt, short } from '../../components/ui.jsx';
import VersionView from '../../components/VersionView.jsx';

/** Approve Revision (<<include>> Check Reviewer Independence). The approval is bound to the content hash you were shown. */
export default function ReviewQueue() {
  const queue = useApi('/reviews');
  const [open, setOpen] = useState(null);
  const version = useApi(open ? `/versions/${open}` : null, [open]);
  const [comment, setComment] = useState('');
  const act = useAction(async (outcome, hash) => {
    const r = await api.post(`/versions/${open}/reviews`, { outcome, content_hash: hash, comment });
    queue.reload(); version.reload(); window.dispatchEvent(new Event('nexus:notifications'));
    return r;
  });
  const items = queue.data || [];
  const item = items.find((q) => q.version_id === open);
  return (
    <>
      <h1>Approve Revision</h1>
      <p className="sub">Each version needs approval from 2 independent reviewers. You cannot review a version you submitted or wrote part of.</p>
      <Card title="Under review">
        <ErrorBox error={queue.error} />
        {queue.loading ? <Loading /> : (
          <table><thead><tr><th>Version</th><th>Submitted</th><th>Approvals</th><th>Your independence</th><th /></tr></thead>
            <tbody>{items.map((q) => (
              <tr key={q.version_id}>
                <td>{q.title} v{q.version_no} {q.is_correction ? <Badge tone="warn">correction</Badge> : null}
                  {q.newer_revision && <Badge tone="muted">{`v${q.newer_revision.version_no} is newer`}</Badge>}
                  <div className="small mono">{short(q.content_hash)}</div></td>
                <td className="small">{q.submitted_by_name}<br />{fmt(q.submitted_at)}</td>
                <td>{q.approvals} / {q.required}</td>
                <td>{q.independence.independent ? <Badge tone="ok">independent</Badge> : <Badge tone="bad">not independent</Badge>}</td>
                <td><button className="secondary" onClick={() => { setOpen(q.version_id); act.reset(); setComment(''); }}>Open</button></td>
              </tr>))}
              {items.length === 0 && <tr><td colSpan="5" className="muted">Nothing to review.</td></tr>}</tbody></table>
        )}
      </Card>
      {open && version.data && (
        <Card title={`Reviewing ${version.data.title} v${version.data.version_no}`}>
          {item && <Check ok={item.independence.independent} label="Check Reviewer Independence"
            detail={item.independence.independent ? 'You did not submit or contribute to this version' : `${item.independence.reasons.join('; ')}. Ask the Author to assign another reviewer.`} />}
          {item?.newer_revision && <Warn>Version {item.newer_revision.version_no} has been submitted since. Approving this one will be refused.</Warn>}
          {version.data.changes_from_previous?.length > 0 && (
            <>
              <h3>Differences from the previous version</h3>
              {version.data.changes_from_previous.map((c) => (
                <div key={c.seq} className="section-block"><b>{c.seq}. {c.title}</b> <Badge tone="warn">{c.change}</Badge>
                  {c.before && <div className="small"><b>Before:</b> {c.before}</div>}{c.after && <div className="small"><b>After:</b> {c.after}</div>}</div>))}
            </>
          )}
          <VersionView v={version.data} />
          {version.data.status === 'under_review' && (
            <>
              <Field label="Comments" hint="required when requesting changes or rejecting"><input value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
              <div className="row">
                <button disabled={act.busy} onClick={() => act.run('approved', version.data.content_hash)}>Approve this exact content</button>
                <button className="secondary" disabled={act.busy} onClick={() => act.run('changes_requested', version.data.content_hash)}>Request changes</button>
                <button className="danger" disabled={act.busy} onClick={() => act.run('rejected', version.data.content_hash)}>Reject</button>
                <button className="secondary" disabled={act.busy} title="Simulates approving an outdated copy"
                  onClick={() => act.run('approved', 'hash-of-an-old-copy')}>Approve an old copy (demo)</button>
              </div>
            </>
          )}
          <ErrorBox error={act.error} />
          <Ok>{act.result && `Recorded. Version status: ${act.result.status.replace('_', ' ')}`}</Ok>
        </Card>
      )}
    </>
  );
}
