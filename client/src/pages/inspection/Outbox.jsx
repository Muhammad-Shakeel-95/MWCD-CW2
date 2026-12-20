import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Card, Badge, ErrorBox, Ok, Warn, fmt } from '../../components/ui.jsx';
import * as offline from '../../offline.js';

/** Offline outbox: Submit Inspection Record (+ Detect Duplicate Submission, Flag Record Conflict) and Check Submission Status. */
export default function Outbox() {
  const [, force] = useState(0);
  const refresh = () => force((n) => n + 1);
  const [results, setResults] = useState(null);
  const [status, setStatus] = useState({});
  const [err, setErr] = useState(null);
  const off = offline.simulatedOffline();

  useEffect(() => {
    window.addEventListener('nexus:outbox', refresh);
    return () => window.removeEventListener('nexus:outbox', refresh);
  }, []);

  const sync = async () => { setErr(null); setResults(await offline.syncOutbox()); refresh(); };
  const check = async (sid) => {
    try { const s = await api.get(`/submissions/${sid}`); setStatus({ ...status, [sid]: s }); } catch (e) { setErr(e); }
  };
  const resend = async (item) => {
    try {
      const r = await offline.resend(item);
      setStatus({ ...status, [item.submission_id]: { resent: true, duplicate: r.duplicate, record_id: r.record.record_id } });
    } catch (e) { setErr(e); }
  };

  return (
    <>
      <h1>Offline Outbox</h1>
      <p className="sub">Records stay on this device until they are sent. Each has its own submission ID, so sending twice never saves it twice. The outbox sends itself when the device is back online.</p>
      <Card title="Connection" actions={<span className={`pill-online ${off ? 'off' : 'on'}`}>{off ? 'Offline (simulated)' : 'Online'}</span>}>
        <label className="row"><input type="checkbox" checked={off} onChange={(e) => { offline.setSimulatedOffline(e.target.checked); refresh(); }} />
          Simulate no connectivity (as at a field site). Untick it to reconnect and send the outbox.</label>
      </Card>
      <Card title={`Waiting to send (${offline.outbox().length})`} actions={<button disabled={off || !offline.outbox().length} onClick={sync}>Send now</button>}>
        {off && offline.outbox().length > 0 && <Warn>Offline: records stay on the device until you reconnect.</Warn>}
        <table><tbody>{offline.outbox().map((o) => (
          <tr key={o.submission_id}><td className="mono small">{o.submission_id}</td><td>{o.observations}{o.client_signature && <div className="small">Signed by {o.client_signature}</div>}</td>
            <td className="small">{o.inspection_id}<br />based on {o.based_on_record || '—'}<br />guidance {o.version_id || '—'}{o.exception_ref ? <><br />under {o.exception_ref}</> : null}</td></tr>))}
          {offline.outbox().length === 0 && <tr><td className="muted">Outbox empty.</td></tr>}</tbody></table>
        {results && results.map((r) => (
          r.ok ? (r.duplicate ? <Warn key={r.submission_id}>{r.submission_id}: already received earlier (duplicate ignored) → {r.record_id}</Warn>
            : r.flags.length ? <Warn key={r.submission_id}>{r.submission_id} received → {r.record_id} · flagged for the project manager: {r.flags.join('; ')}</Warn>
              : <Ok key={r.submission_id}>{r.submission_id} received → {r.record_id}</Ok>)
            : <ErrorBox key={r.submission_id} error={{ code: r.code, message: `${r.submission_id}: ${r.error}` }} />))}
      </Card>
      {offline.lastUpdates().length > 0 && (
        <Card title="Updates received on reconnect">
          {offline.lastUpdates().map((n, i) => <Warn key={i}>{n.type.replaceAll('_', ' ')}: {n.message}</Warn>)}
        </Card>
      )}
      {offline.rejected().length > 0 && (
        <Card title={`Rejected by the server (${offline.rejected().length})`}>
          <p className="small muted">These records were not stored. They stay on this device until you retry or discard them.</p>
          <table><tbody>{offline.rejected().map((r) => (
            <tr key={r.submission_id}><td className="mono small">{r.submission_id}</td><td>{r.observations}<div className="small" style={{ color: 'var(--bad)' }}>{r.code}: {r.error}</div></td>
              <td><div className="row"><button className="secondary" onClick={() => { offline.retryRejected(r.submission_id); refresh(); }}>Retry</button>
                <button className="link" onClick={() => { offline.discardRejected(r.submission_id); refresh(); }}>discard</button></div></td></tr>))}</tbody></table>
        </Card>
      )}
      <Card title="Sent from this device">
        <ErrorBox error={err} />
        <table><thead><tr><th>Submission</th><th>Record</th><th>Check Submission Status</th></tr></thead>
          <tbody>{offline.sent().map((s) => (
            <tr key={s.submission_id + s.sent_at}>
              <td className="mono small">{s.submission_id}<div className="muted">{fmt(s.sent_at)}</div></td>
              <td>{s.record_id}{s.flags?.length ? <div className="small flag">Flagged: {s.flags.join('; ')}</div> : null}</td>
              <td>
                <div className="row"><button className="secondary" disabled={off} onClick={() => check(s.submission_id)}>Did it arrive?</button>
                  <button className="secondary" disabled={off} onClick={() => resend(s)}>Send again</button></div>
                {status[s.submission_id] && (status[s.submission_id].resent
                  ? <div className="small">{status[s.submission_id].duplicate ? <Badge tone="warn">duplicate recognised</Badge> : <Badge tone="ok">stored</Badge>} → {status[s.submission_id].record_id}</div>
                  : <div className="small">{status[s.submission_id].received ? <Badge tone="ok">{`received ${fmt(status[s.submission_id].received_at)}`}</Badge> : <Badge tone="bad">not received</Badge>}
                    {status[s.submission_id].resend_count ? ` · resent ×${status[s.submission_id].resend_count}` : ''}</div>)}
              </td>
            </tr>))}
            {offline.sent().length === 0 && <tr><td colSpan="3" className="muted">Nothing sent yet.</td></tr>}</tbody></table>
      </Card>
    </>
  );
}
