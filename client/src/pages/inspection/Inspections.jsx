import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api.js';
import { useAuth } from '../../auth.jsx';
import { useApi, useAction } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox, Field } from '../../components/ui.jsx';

/** Active inspections the user is authorised for; engineers can start a new one on the master or an approved variant. */
export default function Inspections() {
  const { has } = useAuth();
  const nav = useNavigate();
  const list = useApi('/inspections');
  const projects = useApi('/me/projects');
  const [f, setF] = useState({ project_id: '', installation_id: '', variant_id: '' });
  const project = useApi(f.project_id ? `/projects/${f.project_id}` : null, [f.project_id]);
  const options = useApi(f.installation_id ? `/guidance-options?installation_id=${f.installation_id}` : null, [f.installation_id]);
  // default to the variant that applies at the installation, otherwise the master
  useEffect(() => {
    if (options.data) setF((x) => ({ ...x, variant_id: options.data.default_variant_id || 'master' }));
  }, [options.data]);
  const start = useAction(async () => { const r = await api.post('/inspections', f); nav(`/inspections/${r.inspection_id}`); return r; });
  const o = options.data;
  return (
    <>
      <h1>Inspections</h1>
      <Card title="In progress">
        <ErrorBox error={list.error} />
        {list.loading ? <Loading /> : (
          <table><thead><tr><th>Inspection</th><th>Project</th><th>Engineer</th><th>Guidance followed</th><th>Records</th></tr></thead>
            <tbody>{(list.data || []).map((i) => (
              <tr key={i.inspection_id}>
                <td><Link to={`/inspections/${i.inspection_id}`}>{i.installation_name}</Link><div className="small muted">{i.inspection_id} · began {i.start_date}</div>
                  {i.is_flagged ? <Badge tone="warn">{i.flag_reason}</Badge> : null}</td>
                <td>{i.project_name}</td><td>{i.engineer_name}</td>
                <td>v{i.version_no} {i.current_version_no !== i.version_no && <Badge tone="warn">{`v${i.current_version_no} published`}</Badge>}
                  {i.variant_title && <div className="small">variant: {i.variant_title} {i.variant_needs_rework ? <Badge tone="bad">needs rework</Badge> : null}</div>}</td>
                <td>{i.record_count}</td>
              </tr>))}
              {(list.data || []).length === 0 && <tr><td colSpan="5" className="muted">No active inspections.</td></tr>}</tbody></table>
        )}
      </Card>
      {has('engineer') && (
        <Card title="Start an inspection">
          <div className="grid3">
            <Field label="Project"><select value={f.project_id} onChange={(e) => setF({ project_id: e.target.value, installation_id: '', variant_id: '' })}>
              <option value="">Choose…</option>
              {projects.data?.filter((p) => p.authority.allowed).map((p) => <option key={p.project_id} value={p.project_id}>{p.name}</option>)}</select></Field>
            <Field label="Installation"><select value={f.installation_id} onChange={(e) => setF({ ...f, installation_id: e.target.value, variant_id: '' })}>
              <option value="">Choose…</option>
              {project.data?.installations?.map((i) => <option key={i.installation_id} value={i.installation_id}>{i.name}</option>)}</select></Field>
            <Field label="Guidance to follow">
              <select value={f.variant_id} disabled={!o} onChange={(e) => setF({ ...f, variant_id: e.target.value })}>
                {o && <option value="master">Master: {o.master.title} v{o.master.version_no}</option>}
                {o?.variants.map((v) => <option key={v.variant_id} value={v.variant_id} disabled={!v.usable}>
                  Variant: {v.title}{v.language ? ` (${v.language})` : ''}{v.usable ? '' : ' – outdated'}</option>)}
              </select></Field>
          </div>
          {o?.variants.filter((v) => !v.usable).map((v) => <p key={v.variant_id} className="small muted">{v.title}: {v.reason}</p>)}
          {o && o.variants.length === 0 && <p className="small muted">No approved variant applies here, so the master procedure is used.</p>}
          <button disabled={!f.project_id || !f.installation_id || !f.variant_id || start.busy} onClick={() => start.run()}>Start (pins the chosen guidance)</button>
          <ErrorBox error={start.error || options.error} />
        </Card>
      )}
    </>
  );
}
