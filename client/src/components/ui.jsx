// Small reusable presentation components.
export function Card({ title, actions, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

const TONES = {
  published: 'ok', approved: 'ok', confirmed: 'ok', active: 'ok', applied: 'ok', completed: 'ok', in_progress: 'info',
  submitted: 'info', proposed: 'info', open: 'info', assigned: 'info', requested: 'warn', under_review: 'info',
  changes_requested: 'warn', done: 'ok', not_applicable: 'muted', standard: 'info', mandatory: 'bad',
  superseded: 'muted', replaced: 'muted', cancelled: 'muted', processed: 'muted', 'ignored-late': 'warn',
  suspended: 'bad', rejected: 'bad', withdrawn: 'bad', 'unknown-identifier': 'bad',
};
export const Badge = ({ children, tone }) => {
  const text = [].concat(children).filter((c) => c !== null && c !== undefined && c !== false).join('');
  return <span className={`badge ${tone || TONES[text] || 'muted'}`}>{text.replaceAll('_', ' ')}</span>;
};

export function ErrorBox({ error }) {
  if (!error) return null;
  const details = Array.isArray(error.details) ? error.details : null;
  return (
    <div className="alert bad" role="alert">
      <strong>{error.code ? `${error.code}: ` : ''}</strong>{error.message}
      {details && <ul>{details.map((d, i) => <li key={i}>{d}</li>)}</ul>}
    </div>
  );
}

export const Ok = ({ children }) => (children ? <div className="alert ok">{children}</div> : null);
export const Warn = ({ children }) => (children ? <div className="alert warn">{children}</div> : null);
export const Loading = ({ what = '' }) => <p className="muted">Loading {what}…</p>;

export function Check({ ok, label, detail }) {
  return (
    <div className={`check ${ok ? 'pass' : 'fail'}`}>
      <span className="mark">{ok ? 'Pass' : 'Fail'}</span>
      <div>{label && <strong>{label}</strong>}<div className={label ? 'small' : ''}>{detail}</div></div>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

export const fmt = (d) => (d ? String(d).replace('T', ' ').slice(0, 16) : '');
export const short = (h) => (h ? `${h.slice(0, 10)}…` : '');
