import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useAction } from '../../hooks.js';
import { Card, ErrorBox, Field, Badge } from '../../components/ui.jsx';
import VersionView from '../../components/VersionView.jsx';

/** Submit Procedure Revision: start from the latest version, edit sections, submit as a NEW immutable version. */
export default function SubmitRevision() {
  const [params] = useSearchParams();
  const procedureId = params.get('procedure') || 'PROC-PRV';
  const [base, setBase] = useState(null);
  const [title, setTitle] = useState('');
  const [sections, setSections] = useState([]);
  const [flags, setFlags] = useState({ is_correction: false, is_mandatory: false, adoption_deadline: '' });
  const submit = useAction(() => api.post(`/procedures/${procedureId}/versions`, {
    title, ...flags,
    sections: sections.map((s) => (s.from_section_id ? { from_section_id: s.from_section_id, title: s.title, body: s.body } : s)),
  }));

  useEffect(() => {
    api.get(`/resources/${procedureId}`).then((r) => {
      const latest = r.versions[0];
      setBase(latest);
      setTitle(latest.title);
      setSections(latest.sections.map((s) => ({ from_section_id: s.section_id, title: s.title, body: s.body, owner_type: s.owner_type,
        owner: s.owner_partner_name || s.owner_client_name || 'Asterion', is_withdrawn: s.is_withdrawn, is_appendix: s.is_appendix })));
    });
  }, [procedureId]);

  if (submit.result) return (
    <>
      <h1>Revision submitted</h1>
      <p className="sub">Version {submit.result.version_no} is now under review and the reviewers have been told. It can no longer be changed.</p>
      <Card><VersionView v={submit.result} /></Card>
      <Link to={`/resources/${procedureId}`}>Back to procedure</Link>
    </>
  );
  if (!base) return <p className="muted">Loading…</p>;
  const upd = (i, patch) => setSections(sections.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <>
      <h1>Submit Procedure Revision</h1>
      <p className="sub">Based on v{base.version_no}. Sections you edit are credited to you, so you cannot review this version later. Unchanged sections keep their original author.</p>
      <Card>
        <Field label="Title"><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        {sections.map((s, i) => (
          <div key={i} className={`section-block ${s.owner_type}`}>
            <div className="row"><b>Section {i + 1}</b><Badge tone={{ asterion: 'info', partner: 'partner', client: 'warn' }[s.owner_type] || 'muted'}>{s.owner}</Badge>
              {s.is_withdrawn ? <Badge tone="bad">withdrawn – cannot be reused</Badge> : null}
              {s.owner_type === 'client' ? <Badge tone="warn">client appendix – view only</Badge> : null}
              <button className="link" style={{ marginLeft: 'auto' }} onClick={() => setSections(sections.filter((_, j) => j !== i))}>remove</button></div>
            <Field label="Heading"><input value={s.title} disabled={s.owner_type === 'client'} onChange={(e) => upd(i, { title: e.target.value })} /></Field>
            <Field label="Text"><textarea value={s.body} disabled={s.owner_type === 'client'} onChange={(e) => upd(i, { body: e.target.value })} /></Field>
          </div>
        ))}
        <button className="secondary" onClick={() => setSections([...sections, { title: 'New section', body: '', owner_type: 'asterion', owner: 'Asterion' }])}>+ Add section</button>
        <h3>Correction</h3>
        <label className="row small"><input type="checkbox" checked={flags.is_correction} onChange={(e) => setFlags({ ...flags, is_correction: e.target.checked })} /> This is a correction</label>
        <p className="small muted">When publishing, the Knowledge Steward decides if a correction is Mandatory (safety-critical, with a deadline).</p>
        <div className="row" style={{ marginTop: '1rem' }}><button disabled={submit.busy} onClick={() => submit.run()}>Submit for review</button></div>
        <ErrorBox error={submit.error} />
      </Card>
    </>
  );
}
