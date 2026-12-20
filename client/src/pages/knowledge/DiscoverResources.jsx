import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox } from '../../components/ui.jsx';

/** Discover Resource: procedures, lessons and experts; confidential items are hidden. */
export default function DiscoverResources() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const [q, setQ] = useState(query);
  useEffect(() => setQ(query), [query]);            // the sidebar search box sets ?q=
  const res = useApi(`/resources?q=${encodeURIComponent(query)}`);
  const experts = useApi(query ? `/experts?q=${encodeURIComponent(query)}` : null);
  const list = res.data || [];
  return (
    <>
      <h1>Discover Resource</h1>
      <p className="sub">Search procedures, lessons and experts. Restricted items, and even their titles, are shown only to people on their project.</p>
      <Card>
        <form className="row" onSubmit={(e) => { e.preventDefault(); setParams(q ? { q } : {}); }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. corrosion, relief valve, boiler" style={{ flex: 1 }} />
          <button>Search</button>
        </form>
      </Card>
      <Card title={`Resources${res.data ? ` (${list.length})` : ''}`}>
        <ErrorBox error={res.error} />
        {res.loading ? <Loading /> : (
          <table><thead><tr><th>Title</th><th>Type</th><th>Owner office</th><th>Published</th></tr></thead>
            <tbody>{list.map((r) => (
              <tr key={r.resource_id}>
                <td><Link to={`/resources/${r.resource_id}`}>{r.title}</Link> {r.is_restricted ? <Badge tone="warn">restricted</Badge> : null}
                  <div className="small muted">{r.summary}</div></td>
                <td>{r.resource_type}</td><td>{r.owner_office_name}</td>
                <td>{r.published_version ? `v${r.published_version}` : '—'}</td>
              </tr>))}
              {list.length === 0 && <tr><td colSpan="4" className="muted">No resources match.</td></tr>}</tbody></table>
        )}
      </Card>
      {query && (
        <Card title={`Experts${experts.data ? ` (${experts.data.length})` : ''}`}>
          <ErrorBox error={experts.error} />
          {experts.loading ? <Loading /> : (experts.data || []).length === 0 ? <p className="muted">No experts match.</p> : (
            <table><thead><tr><th>Expert</th><th>Expertise</th><th>Project history</th></tr></thead>
              <tbody>{experts.data.map((e) => (
                <tr key={e.user_id}><td><b>{e.name}</b><div className="small muted">{e.organisation}</div></td>
                  <td>{e.expertise || e.discipline}</td>
                  <td className="small">{e.history.map((h, i) => <div key={i}>{h.project} – {h.client} ({h.inspections} insp.)</div>)}
                    {e.history.length === 0 && <span className="muted">none recorded</span>}</td></tr>))}</tbody></table>
          )}
        </Card>
      )}
    </>
  );
}
