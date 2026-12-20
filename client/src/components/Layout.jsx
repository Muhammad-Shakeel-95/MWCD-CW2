import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import ErrorBoundary from './ErrorBoundary.jsx';

// Navigation entries per area; each is shown only to the roles whose use cases it serves.
const NAV = [
  { area: 'General', items: [
    { to: '/', label: 'Home', end: true },
    { to: '/notifications', label: 'Notifications', badge: true },
    { to: '/resources', label: 'Discover Resource', not: ['client'] },
  ] },
  { area: 'A. Knowledge', band: 'a', items: [
    { to: '/revisions/new', label: 'Submit Revision', roles: ['author', 'regional_lead'] },
    { to: '/reviews', label: 'Approve Revision', roles: ['reviewer'] },
    { to: '/publishing', label: 'Publish & Withdrawals', roles: ['knowledge_steward'] },
    { to: '/variants', label: 'Adapt Procedure', roles: ['author', 'regional_lead'] },
  ] },
  { area: 'B. Specialists', band: 'b', items: [
    { to: '/specialist-requests', label: 'Specialist Requests', roles: ['project_manager'] },
    { to: '/my-schedule', label: 'My Assignments', roles: ['specialist'] },
  ] },
  { area: 'C. Field Operations', band: 'c', items: [
    { to: '/inspections', label: 'Inspections', not: ['client', 'director'] },
    { to: '/outbox', label: 'Offline Outbox', roles: ['engineer'] },
  ] },
  { area: 'Client', items: [
    { to: '/client', label: 'Client Portal', roles: ['client'] },
  ] },
  { area: 'D. Access & Governance', band: 'd', items: [
    { to: '/emergency-access', label: 'Emergency Access', roles: ['supervisor', 'security_staff'] },
    { to: '/evidence', label: 'Inspection Evidence', roles: ['security_staff', 'knowledge_steward', 'project_manager'] },
    { to: '/audit', label: 'Audit Log', roles: ['security_staff'] },
    { to: '/dashboard', label: 'Performance Dashboard', roles: ['director'] },
  ] },
];

// The use case area (A–D) the current page belongs to: longest nav path that prefixes the URL.
function areaFor(path) {
  let best = null;
  for (const g of NAV) for (const it of g.items) {
    const hit = it.to === '/' ? path === '/' : path === it.to || path.startsWith(it.to + '/');
    if (hit && (!best || it.to.length > best.it.to.length)) best = { g, it };
  }
  return best?.g.band ? best.g : null;
}

export default function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const [counts, setCounts] = useState({ unread: 0, open_tasks: 0 });

  // Unread notifications: refreshed on every page change and every 30 seconds.
  useEffect(() => {
    let alive = true;
    const load = () => api.get('/notifications/counts').then((c) => alive && setCounts(c || {})).catch(() => {});
    load();
    const t = setInterval(load, 30000);
    window.addEventListener('nexus:notifications', load);
    return () => { alive = false; clearInterval(t); window.removeEventListener('nexus:notifications', load); };
  }, [location.pathname]);

  const visible = (it) =>
    (!it.roles || it.roles.some((r) => user.roles.includes(r))) &&
    !(it.not || []).some((r) => user.roles.includes(r));

  const org = user.office_name || user.partner_name || user.client_name || 'Asterion';
  const area = areaFor(location.pathname);

  // show the person's main role (roles arrive alphabetically, e.g. Ali is "author, engineer")
  const ROLE_ORDER = ['director', 'security_staff', 'knowledge_steward', 'project_manager', 'supervisor', 'regional_lead', 'reviewer',
    'specialist', 'engineer', 'client', 'author'];
  const primaryRole = ROLE_ORDER.find((r) => user.roles?.includes(r)) || user.roles?.[0] || user.user_type || 'User';

  return (
    <div className="shell">
      {/* Mobile Top Bar */}
      <div className="topbar-mobile">
        <span className="sidebar-brand-name">Asterion Nexus</span>
        {counts.unread > 0 && <NavLink to="/notifications" className="nav-count" style={{ marginLeft: 'auto', marginRight: '.8rem', textDecoration: 'none' }} aria-label={`${counts.unread} unread notifications`}>{counts.unread}</NavLink>}
        <button className="topbar-menu-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Close' : 'Menu'}
        </button>
      </div>

      {/* Sidebar */}
      <aside className={`sidenav ${open ? 'open' : ''}`}>
        {/* Brand Header */}
        <div className="sidebar-brand">
          <div className="sidebar-brand-name">Asterion Nexus</div>
          <div className="sidebar-user">
            <span className="sidebar-user-name" title={user.name}>{user.name}</span>
            <span className="sidebar-user-role">{primaryRole.replaceAll('_', ' ')} · {org}</span>
          </div>
        </div>

        {/* Navigation Groups */}
        <div className="sidebar-nav-body">
          {NAV.map((g) => {
            const items = g.items.filter(visible);
            if (!items.length) return null;
            return (
              <div key={g.area} className={`nav-group${g.band ? ' band-' + g.band : ''}`}>
                <div className="nav-area">{g.band && <i className="swatch" aria-hidden="true" />}{g.area}</div>
                {items.map((it) => (
                  <NavLink
                    key={it.to}
                    to={it.to}
                    end={it.end}
                    onClick={() => setOpen(false)}
                  >
                    <span>{it.label}</span>
                    {it.badge && counts.unread > 0 && <span className="nav-count">{counts.unread}</span>}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </div>

        <div className="sidebar-user-footer">
          <button className="sidebar-logout-btn" onClick={logout}>Sign out</button>
        </div>
      </aside>

      <main className="main">
        {/* Area band: the CW1 use case area this page belongs to, like a pipe identification band */}
        {area && (
          <div className={`pipe band-${area.band}`}>
            <span className="pipe-tag"><b>{area.band.toUpperCase()}</b>{area.area.slice(3)}</span>
            <span className="pipe-arrow" aria-hidden="true" />
          </div>
        )}
        <div className="content">
          <ErrorBoundary resetKey={location.pathname}><Outlet /></ErrorBoundary>
        </div>
      </main>
    </div>
  );
}
