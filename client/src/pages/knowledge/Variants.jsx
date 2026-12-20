import { useState } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { useApi, useAction } from '../../hooks.js';
import { Card, Loading, ErrorBox, Ok, Field, Badge } from '../../components/ui.jsx';

const REGIONS = ['Europe', 'Americas', 'Middle East', 'Asia-Pacific'];

/** Adapt Procedure (regional variants / translations) and approval by the Regional Engineering Lead for that region. */
export default function Variants() {
  const { has } = useAuth();
  const proc = useApi('/resources/PROC-PRV');
  const pending = useApi(has('regional_lead') ? '/variants/pending' : null);
  const [f, setF] = useState({ title: '', is_translation: false, language: '', region: 'Americas', local_modification: '', body: '', installation_ids: [] });
  const create = useAction(async (revise = false) => {
    const published = proc.data.versions.find((v) => v.status === 'published');
    const r = await api.post('/variants', { ...f, base_version_id: published.version_id, revise });
    pending.reload?.();
    return r;
  });
  const decide = useAction(async (id, approve) => { const r = await api.post(`/variants/${id}/decision`, { approve }); pending.reload(); return r; });
  if (proc.loading) return <Loading />;
  if (proc.error) return <ErrorBox error={proc.error} />;
  const published = proc.data.versions.find((v) => v.status === 'published');
  return (
    <>
      <h1>Adapt Procedure</h1>
      <p className="sub">A variant or translation stays linked to the master version it is based on. The Regional Engineering Lead for its region approves it, never its author. Client appendices are never copied into it.</p>
      <div className="grid2">
        <Card title={`New variant of “${proc.data.title}” v${published?.version_no}`}>
          <Field label="Title"><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <label className="row small"><input type="checkbox" checked={f.is_translation} onChange={(e) => setF({ ...f, is_translation: e.target.checked })} /> Translation</label>
          {f.is_translation && <Field label="Language"><input value={f.language} onChange={(e) => setF({ ...f, language: e.target.value })} placeholder="e.g. pt-BR" /></Field>}
          <Field label="Region where it applies"><select value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })}>
            {REGIONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
          <Field label="Local modification (difference from the master)"><input value={f.local_modification} onChange={(e) => setF({ ...f, local_modification: e.target.value })} /></Field>
          <Field label="Applies to installation IDs" hint="comma separated, e.g. I-HAL-2"><input onChange={(e) => setF({ ...f, installation_ids: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} /></Field>
          <Field label="Text"><textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
          <button disabled={create.busy} onClick={() => create.run()}>Submit variant</button>
          <ErrorBox error={create.error} />
          {create.error?.code === 'VARIANT_EXISTS' && <button className="secondary" onClick={() => create.run(true)}>Submit as a revision of the existing variant</button>}<Ok>{create.result && `Submitted ${create.result.variant_id}; the ${f.region} Regional Engineering Lead has been asked to approve it`}</Ok>
        </Card>
        {has('regional_lead') && (
          <Card title="Variants waiting for approval">
            <ErrorBox error={pending.error || decide.error} />
            {pending.loading ? <Loading /> : (pending.data || []).length ? pending.data.map((v) => (
              <div key={v.variant_id} className="section-block">
                <b>{v.title}</b> <Badge tone="muted">{v.region}</Badge><div className="small muted">by {v.created_by_name} · base v{v.base_version_no} {v.language}</div>
                <div className="small">{v.local_modification}</div>
                {v.can_approve ? (
                  <div className="row" style={{ marginTop: '.4rem' }}>
                    <button onClick={() => decide.run(v.variant_id, true)}>Approve</button>
                    <button className="danger" onClick={() => decide.run(v.variant_id, false)}>Reject</button></div>
                ) : <div className="small muted" style={{ marginTop: '.4rem' }}>Not yours to approve: {v.blocked_reason}</div>}
              </div>)) : <p className="muted">None.</p>}
            <Ok>{decide.result && `${decide.result.variant_id} ${decide.result.status}`}</Ok>
          </Card>
        )}
      </div>
    </>
  );
}
