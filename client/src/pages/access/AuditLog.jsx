import { useState } from 'react';
import { useApi } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox, fmt } from '../../components/ui.jsx';

/** Append-only audit log; the database refuses updates and deletes. */
export default function AuditLog() {
  const { data, error, loading } = useApi('/audit?limit=300');
  const [filter, setFilter] = useState('');
  const rows = (data || []).filter((a) => !filter || JSON.stringify(a).toLowerCase().includes(filter.toLowerCase()));
  return (
    <>
      <h1>Audit Log</h1>
      <p className="sub">Every important action is listed here. Entries cannot be changed or deleted.</p>
      <Card actions={<input placeholder="filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />}>
        <ErrorBox error={error} />
        {loading ? <Loading /> : (
          <div className="table-wrap"><table><thead><tr><th>#</th><th>When</th><th>Who</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
            <tbody>{rows.map((a) => (
              <tr key={a.audit_id}><td>{a.audit_id}</td><td className="small">{fmt(a.timestamp)}</td><td>{a.user_name}</td>
                <td><Badge tone="info">{a.action}</Badge></td><td className="small">{a.entity_type} {a.entity_id}</td><td className="small">{a.details}</td></tr>))}</tbody></table></div>
        )}
      </Card>
    </>
  );
}
