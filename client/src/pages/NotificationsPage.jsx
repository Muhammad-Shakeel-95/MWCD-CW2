import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../api.js';
import { useApi, useAction } from '../hooks.js';
import { Card, Badge, Loading, ErrorBox, fmt } from '../components/ui.jsx';

/** Notifications and tasks: how Nexus tells each person what needs their attention. */
export default function NotificationsPage() {
  const [filter, setFilter] = useState('all');
  const list = useApi('/notifications');
  const changed = () => { list.reload(); window.dispatchEvent(new Event('nexus:notifications')); };
  const act = useAction(async (url) => { const r = await api.post(url); changed(); return r; });
  const rows = (list.data || []).filter((n) => filter === 'all' || (filter === 'tasks' ? n.is_task && n.task_status === 'open' : !n.read_at));
  return (
    <>
      <h1>Notifications</h1>
      <p className="sub">A task closes by itself when you finish the work.</p>
      <Card actions={<>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 'auto' }}>
          <option value="all">All</option><option value="tasks">Open tasks</option><option value="unread">Unread</option>
        </select>
        <button className="secondary" onClick={() => act.run('/notifications/read-all')}>Mark all read</button></>}>
        <ErrorBox error={list.error || act.error} />
        {list.loading ? <Loading /> : rows.length === 0 ? <p className="muted">Nothing here.</p> : rows.map((n) => (
          <div key={n.notification_id} className={`notification ${n.read_at ? '' : 'unread'}`}>
            <div className="n-body">
              <div className="n-title">{n.title}</div>
              {n.body && <div className="small">{n.body}</div>}
              <div className="small muted">{fmt(n.created_at)} · {n.type.replaceAll('_', ' ').toLowerCase()}{n.due_date ? ` · due ${n.due_date}` : ''}</div>
            </div>
            <div className="row" style={{ flexShrink: 0 }}>
              {n.is_task ? <Badge>{n.task_status}</Badge> : null}
              {n.link && <Link to={n.link} onClick={() => !n.read_at && act.run(`/notifications/${n.notification_id}/read`)}>Open</Link>}
              {!n.read_at && <button className="link" onClick={() => act.run(`/notifications/${n.notification_id}/read`)}>mark read</button>}
              {n.is_task && n.task_status === 'open' && <button className="secondary" onClick={() => act.run(`/notifications/${n.notification_id}/done`)}>Done</button>}
            </div>
          </div>
        ))}
      </Card>
    </>
  );
}
