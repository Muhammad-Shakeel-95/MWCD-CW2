import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useApi } from '../hooks.js';
import { Card, Badge, Loading, ErrorBox, Check } from '../components/ui.jsx';
import { stepsFor } from '../demo.js';

/** Home: who you are, the result of Verify Current Authority, your demo steps and your projects. */
export default function HomePage() {
  const { user } = useAuth();
  const { data, error, loading } = useApi('/me/projects');
  const org = user.office_name || user.partner_name || user.client_name || 'Asterion';
  const roles = (user.roles || []).join(', ').replaceAll('_', ' ');
  const auth = user.authority || {};
  const steps = stepsFor(user.name);

  return (
    <>
      <h1>{user.name}</h1>
      <p className="sub">{roles || user.user_type} · {org}{user.is_contractor ? ' · contractor' : ''}</p>

      <div className="grid2">
        <Card title="Your steps in the case study demo">
          {steps.length === 0
            ? <p className="muted">This person has no steps in the demo script. Use the menu to explore.</p>
            : (
              <ol className="my-steps">
                {steps.map((s) => (
                  <li key={`${s.n}-${s.to}-${s.text}`}>
                    <div className="small muted">Scenario {s.n}: {s.scenario}</div>
                    <Link to={s.to}>{s.text}</Link>
                  </li>
                ))}
              </ol>
            )}
        </Card>

        <Card title="Verify Current Authority">
          <Check ok={!!auth.allowed} label={auth.allowed ? 'Access allowed' : 'Access denied'}
            detail={auth.reasons?.length ? auth.reasons.join('; ') : 'Checked against HR, the Project System and the client lists on every request.'} />
          {user.user_type === 'employee' && <p className="small">HR status: <b>{user.employment_status}</b></p>}
          <p className="small">Account: <Badge>{user.account_status}</Badge></p>
        </Card>
      </div>

      <Card title="Your projects">
        <ErrorBox error={error} />
        {loading ? <Loading what="projects" /> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Project</th><th>Client</th><th>Office</th><th>Manager</th><th>Access</th></tr></thead>
              <tbody>
                {data?.map((p) => (
                  <tr key={p.project_id}>
                    <td><Link to={`/projects/${p.project_id}`}>{p.name}</Link> {p.is_restricted ? <Badge tone="warn">restricted</Badge> : null}</td>
                    <td>{p.client_name}</td>
                    <td>{p.office_name}</td>
                    <td>{p.manager_name}</td>
                    <td>{p.authority?.allowed
                      ? (p.authority.emergency ? <Badge tone="warn">emergency access</Badge> : <Badge tone="ok">allowed</Badge>)
                      : <span className="small muted">{p.authority?.reasons?.join('; ') || 'denied'}</span>}</td>
                  </tr>
                ))}
                {data?.length === 0 && <tr><td colSpan="5" className="muted">You are not on any project.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
