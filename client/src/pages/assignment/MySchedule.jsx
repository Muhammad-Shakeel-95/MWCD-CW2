import { useApi } from '../../hooks.js';
import { Card, Badge, Loading, ErrorBox, Warn } from '../../components/ui.jsx';

/** A specialist's assignments and reserved time. Availability is read from these reservations. */
export default function MySchedule() {
  const mine = useApi('/me/assignments');
  if (mine.loading) return <Loading what="assignments" />;
  return (
    <>
      <h1>My Assignments</h1>
      <ErrorBox error={mine.error} />
      {(mine.data || []).map((a) => (
        <Card key={a.assignment_id} title={`${a.project_name}`} actions={<Badge>{a.status}</Badge>}>
          <div className="small">{a.required_expertise} · {a.assignment_id}
            {a.travel_arrangement_ref && <> · travel {a.travel_arrangement_ref}, access {a.access_permission_ref}</>}</div>
          {a.suspension_reason && <Warn>{a.suspension_reason}</Warn>}
          <table><thead><tr><th>Date</th><th>Time</th><th>Status</th></tr></thead>
            <tbody>{a.reservations.map((r) => (
              <tr key={r.reservation_id} className={r.status === 'confirmed' ? '' : 'dim'}><td>{r.date}</td><td>{r.start_time}–{r.end_time}</td><td>{r.status}</td></tr>))}</tbody></table>
        </Card>))}
      {(mine.data || []).length === 0 && <p className="muted">No assignments.</p>}
    </>
  );
}
