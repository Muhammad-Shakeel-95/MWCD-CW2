import { useState } from 'react';
import { getToken } from '../../api.js';
import { useApi } from '../../hooks.js';
import { Card, Loading, ErrorBox, Field, Badge } from '../../components/ui.jsx';

/** View Performance Dashboard (+ Prevent Inference of Client Activity): fixed periods, region filter, controlled export. */
export default function Dashboard() {
  const [period, setPeriod] = useState('');
  const [region, setRegion] = useState('All');
  const qs = `region=${encodeURIComponent(region)}${period ? `&period=${period}` : ''}`;
  const { data, error, loading } = useApi(`/dashboard?${qs}`, [qs]);
  const exportCsv = async () => {
    const res = await fetch(`/api/dashboard?format=csv&${qs}`, { headers: { Authorization: `Bearer ${getToken()}` } });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = 'nexus-dashboard.csv';
    a.click();
  };
  return (
    <>
      <h1>Performance Dashboard</h1>
      <p className="sub">How each office reuses procedures, adapts them and uses specialists. Only finished quarters are shown.</p>
      <Card actions={<button className="secondary" onClick={exportCsv}>Export CSV</button>}>
        <div className="grid2">
          <Field label="Reporting period"><select value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="">All completed quarters</option>
            {(data?.available_periods || []).map((p) => <option key={p}>{p}</option>)}</select></Field>
          <Field label="Region"><select value={region} onChange={(e) => setRegion(e.target.value)}>
            {(data?.regions || ['All']).map((r) => <option key={r}>{r}</option>)}</select></Field>
        </div>
      </Card>
      <ErrorBox error={error} />
      {loading ? <Loading what="dashboard" /> : data && (
        <>
          <Card title="Privacy rules applied"><ul className="small">{data.rules.map((r) => <li key={r}>{r}</li>)}</ul></Card>
          {data.periods.map((p) => (
            <Card key={p.period} title={`${p.period} (${p.from} to ${p.to})`}>
              <div className="table-wrap"><table>
                <thead><tr><th>Office</th><th>Region</th><th>Inspections</th><th>Reuse of its master procedures</th><th>Adaptations</th><th>Specialist allocations</th><th>Avg days to allocate</th></tr></thead>
                <tbody>{p.offices.map((o) => (
                  <tr key={o.office}><td>{o.office}</td><td className="small">{o.region}</td><td>{o.inspections}</td><td>{o.reuse_of_master}</td><td>{o.adaptations}</td><td>{o.allocations}</td><td>{o.avg_allocation_days ?? '—'}</td></tr>))}</tbody>
              </table></div>
              <p className="small">Reduced duplication: staff identifiers linked {p.duplicates_removed.staff_identifiers_linked}; duplicate resources removed <Badge tone="warn">{p.duplicates_removed.duplicate_resources_removed}</Badge> <span className="muted">{p.duplicates_removed.note}</span></p>
            </Card>
          ))}
        </>
      )}
    </>
  );
}
