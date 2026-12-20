import { useParams } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useApi, useAction } from '../hooks.js';
import { Card, Badge, Loading, ErrorBox, Ok, Field, fmt } from '../components/ui.jsx';

/** Project members, Record Decisions and Authorise Temporary Exception. */
export default function ProjectPage() {
  const { id } = useParams();
  const { has, user } = useAuth();
  const { data: p, error, loading, reload } = useApi(`/projects/${id}`);
  const blank = { description: '', is_temporary_exception: false, inspection_id: '' };
  const [form, setForm] = useState(blank);
  const save = useAction(async () => {
    const r = await api.post(`/projects/${id}/decisions`, { ...form, inspection_id: form.inspection_id || undefined });
    setForm(blank); reload(); return r;
  });
  const [expiry, setExpiry] = useState('2026-12-31');
  const authorise = useAction(async (did) => { const r = await api.post(`/decisions/${did}/authorise`, { expiry_date: expiry }); reload(); return r; });
  const isManager = p && p.manager_id === user.user_id;
  const people = useApi(isManager ? '/personnel' : null, [isManager]);
  const [addId, setAddId] = useState('');
  const member = useAction(async (uid, active) => { const r = await api.put(`/projects/${id}/members/${uid}`, { active }); setAddId(''); reload(); return r; });
  const archive = useAction(async () => { const r = await api.post(`/projects/${id}/archive`); reload(); return r; });

  if (loading && !p) return <Loading what="project" />;
  if (error) return <ErrorBox error={error} />;
  const canRecord = user.user_type !== 'client' && p.authority?.allowed && p.status !== 'closed';
  const listed = new Set(p.members.filter((m) => m.active).map((m) => m.user_id));
  return (
    <>
      <h1>{p.name} {p.is_restricted ? <Badge tone="warn">restricted</Badge> : null} {p.status === 'closed' ? <Badge tone="muted">archived</Badge> : null}</h1>
      <p className="sub">{p.client_name} · {p.office_name} office · managed by {p.manager_name}{p.retention_until ? ` · retained until ${p.retention_until}` : ''}</p>
      <div className="grid2">
        <Card title="Members" actions={isManager && p.status !== 'closed' && <button className="secondary" disabled={archive.busy} onClick={() => archive.run()}>Archive project</button>}>
          <table><thead><tr><th>Name</th><th>Roles</th><th>Project System</th><th>Client list</th>{isManager && <th />}</tr></thead>
            <tbody>{p.members.map((m) => (
              <tr key={m.user_id} className={m.active ? '' : 'dim'}>
                <td>{m.name}<div className="small muted">{m.organisation}</div></td>
                <td className="small">{m.roles?.replaceAll('_', ' ')}</td>
                <td>{m.active ? <Badge tone="ok">member</Badge> : <Badge tone="muted">former</Badge>}</td>
                <td>{m.client_authorised ? <Badge tone="ok">authorised</Badge> : <Badge tone="muted">not listed</Badge>}</td>
                {isManager && <td>{m.active && m.user_id !== user.user_id ? <button className="link" onClick={() => member.run(m.user_id, false)}>remove</button> : null}</td>}
              </tr>))}</tbody></table>
          {isManager && (
            <div className="row" style={{ marginTop: '.5rem' }}>
              <select value={addId} onChange={(e) => setAddId(e.target.value)} style={{ flex: 1 }}>
                <option value="">Add a member…</option>
                {people.data?.filter((x) => !listed.has(x.user_id)).map((x) => <option key={x.user_id} value={x.user_id}>{x.name} ({x.organisation})</option>)}
              </select><button disabled={!addId || member.busy} onClick={() => member.run(addId, true)}>Add</button></div>)}
          <ErrorBox error={member.error || archive.error} />
        </Card>
        <Card title="Record Decisions">
          {canRecord ? (
            <form onSubmit={(e) => { e.preventDefault(); save.run(); }}>
              <Field label="Decision"><textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required /></Field>
              <Field label="Inspection (optional)"><select value={form.inspection_id} onChange={(e) => setForm({ ...form, inspection_id: e.target.value })}>
                <option value="">(none)</option>
                {p.inspections.filter((i) => i.status === 'in_progress').map((i) => <option key={i.inspection_id} value={i.inspection_id}>{i.inspection_id} ({i.start_date})</option>)}</select></Field>
              <label className="row small"><input type="checkbox" checked={form.is_temporary_exception} onChange={(e) => setForm({ ...form, is_temporary_exception: e.target.checked })} />
                Departs from the approved procedure (needs a Supervisor's authorisation)</label>
              <button disabled={save.busy}>Record decision</button>
            </form>
          ) : <p className="muted small">You can view decisions but not record them.</p>}
          <ErrorBox error={save.error} />
          <Ok>{save.result && `Recorded ${save.result.decision_id}${save.result.is_temporary_exception && !save.result.authorised_by ? ': waiting for a Supervisor' : ''}`}</Ok>
        </Card>
      </div>
      <Card title="Decisions and temporary exceptions">
        {has('supervisor') && <div className="row small" style={{ marginBottom: '.5rem' }}>Expiry for exceptions you authorise: <input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} style={{ width: 'auto' }} /></div>}
        <table><thead><tr><th>When</th><th>Decision</th><th>Recorded by</th><th>Exception</th></tr></thead>
          <tbody>{p.decisions.map((d) => (
            <tr key={d.decision_id}>
              <td className="small">{fmt(d.decision_date)}<div className="muted">{d.decision_id}</div></td>
              <td>{d.description}{d.inspection_id && <div className="small muted">{d.inspection_id}</div>}</td>
              <td>{d.recorded_by_name}</td>
              <td>{!d.is_temporary_exception ? '—' : d.authorised_by
                ? <><Badge tone="warn">exception</Badge><div className="small">authorised by {d.authorised_by_name}, expires {d.expiry_date}</div></>
                : <><Badge tone="bad">awaiting authorisation</Badge>{has('supervisor') && <div><button disabled={authorise.busy} onClick={() => authorise.run(d.decision_id)}>Authorise Temporary Exception</button></div>}</>}</td>
            </tr>))}
            {p.decisions.length === 0 && <tr><td colSpan="4" className="muted">No decisions yet.</td></tr>}</tbody></table>
        <ErrorBox error={authorise.error} />
      </Card>
    </>
  );
}
