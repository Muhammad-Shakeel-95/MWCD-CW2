import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ErrorBox, Field } from '../components/ui.jsx';
import { SCENARIOS } from '../demo.js';

/** Log In (the server also runs Verify Current Authority). The demo guide logs in as the right person for each step. */
export default function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [demo, setDemo] = useState([]);
  const [busy, setBusy] = useState(null); // key of the button being used, or null

  useEffect(() => { api.get('/auth/demo-users').then(setDemo).catch(() => {}); }, []);
  const emailOf = (name) => demo.find((u) => u.name === name)?.email;

  const submit = async (key, em, pw, to) => {
    if (busy) return;
    setError(null);
    setBusy(key);
    // On success login() navigates away, so busy only needs resetting on failure.
    try { await login(em, pw, to); } catch (err) { setError(err); setBusy(null); }
  };

  return (
    <div className="login">
      <div className="card login-form">
        <div className="brand-big">Asterion <b>Nexus</b></div>
        <p className="sub">Project knowledge, specialist expertise and field activity in one place.</p>
        <form onSubmit={(e) => { e.preventDefault(); submit('form', email, password); }}>
          <Field label="Email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></Field>
          <Field label="Password"><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
          <button type="submit" disabled={!!busy}>{busy === 'form' ? 'Logging in…' : 'Log in'}</button>
        </form>
        <ErrorBox error={error} />
        <p className="small muted">Every demo account uses the password <b>password</b>.</p>
      </div>

      {demo.length > 0 && (
        <div className="card">
          <h2>Case study demo</h2>
          <p className="small muted">Each step logs you in as the right person and opens the right page.</p>
          <ol className="scenarios">
            {SCENARIOS.map((s, i) => (
              <li key={s.title}>
                <h3>{s.title}</h3>
                {s.steps.map((st, j) => {
                  const key = `${i}-${j}`;
                  return (
                    <div className="step" key={key}>
                      <button type="button" className="secondary" disabled={!!busy || !emailOf(st.who)}
                        onClick={() => submit(key, emailOf(st.who), 'password', st.to)}>
                        {busy === key ? 'Logging in…' : st.who}
                      </button>
                      <span className="small">{st.text}</span>
                    </div>
                  );
                })}
              </li>
            ))}
          </ol>
          <details className="all-accounts">
            <summary>All demo accounts</summary>
            <div className="demo-users">
              {demo.map((u) => (
                <button type="button" key={u.user_id} disabled={!!busy} aria-busy={busy === u.user_id}
                  onClick={() => submit(u.user_id, u.email, 'password')}>
                  <b>{busy === u.user_id ? 'Logging in…' : u.name}</b>
                  <span className="small muted">{u.roles.join(', ').replaceAll('_', ' ')}</span>
                  <span className="small muted">{u.organisation}</span>
                </button>
              ))}
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
