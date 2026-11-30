import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, ArrowUpRight, CheckCircle2, CircleHelp, Clock3, Cpu, HardDrive, LockKeyhole, RefreshCw, Server, Terminal, Wifi, XCircle } from 'lucide-react';
import { apiUrl } from '../api';
import { readRexConsoleLogs, type RexConsoleEntry } from '../lib/console-buffer';
import './admin.css';

type AdminStatus = {
  ok: boolean; service: string; database: string; streaming: string; engine: string;
  uptime_seconds: number | null; load_average: number[] | null;
  memory: { total_mb: number; available_mb: number; used_percent: number } | null;
  disk: { total_gb: number; free_gb: number; used_percent: number } | null;
};
type ServerLog = { time: string; message: string };
type AdminMetrics = { active_listeners: number; listeners: { id: string; username: string; display_name: string; avatar: string; last_seen: number }[]; streams_running: number; streams: { video_id: string; started_at: number; elapsed_seconds: number }[]; registered_users: number; users: { id: string; username: string; display_name: string; created_at?: string; last_sign_in_at?: string; confirmed: boolean }[]; users_notice?: string | null };
type Tab = 'server' | 'browser';
const TOKEN_KEY = 'rex.admin.token.session';

function formatUptime(seconds: number | null) {
  if (seconds == null) return 'Unavailable';
  const days = Math.floor(seconds / 86400); const hours = Math.floor(seconds % 86400 / 3600); const minutes = Math.floor(seconds % 3600 / 60);
  return [days ? `${days}d` : '', hours ? `${hours}h` : '', `${minutes}m`].filter(Boolean).join(' ');
}
function formatTime(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString(); }

export default function AdminApp() {
  useEffect(() => {
    document.documentElement.classList.add('rex-admin-page');
    document.body.classList.add('rex-admin-page');
    return () => {
      document.documentElement.classList.remove('rex-admin-page');
      document.body.classList.remove('rex-admin-page');
    };
  }, []);

  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) || '');
  const [draft, setDraft] = useState('');
  const [authenticated, setAuthenticated] = useState(false);
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [serverLogs, setServerLogs] = useState<ServerLog[]>([]);
  const [browserLogs, setBrowserLogs] = useState<RexConsoleEntry[]>(readRexConsoleLogs);
  const [tab, setTab] = useState<Tab>('server');
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const request = useCallback(async (path: string) => {
    const response = await fetch(apiUrl(path), { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || `Request failed (${response.status})`);
    return body;
  }, [token]);

  const refresh = useCallback(async (showLoading = false) => {
    if (!token) return;
    if (showLoading) setLoading(true);
    try {
      const [nextStatus, nextLogs] = await Promise.all([request('/api/admin/status'), request('/api/admin/logs?lines=250')]);
      setStatus(nextStatus as AdminStatus);
      setServerLogs((nextLogs.logs || []) as ServerLog[]);
      setBrowserLogs(readRexConsoleLogs());
      setError('');
      setAuthenticated(true);
      setLastUpdated(new Date());
      sessionStorage.setItem(TOKEN_KEY, token);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to connect to the admin API.';
      setError(message);
      if (/unauthorized|not configured|admin token/i.test(message)) {
        setAuthenticated(false);
        sessionStorage.removeItem(TOKEN_KEY);
      }
    } finally { if (showLoading) setLoading(false); }
  }, [request, token]);

  useEffect(() => {
    if (token) void refresh(true);
  }, [token, refresh]);
  const refreshMetrics = useCallback(async () => {
    if (!token) return;
    try { setMetrics(await request('/api/admin/metrics') as AdminMetrics); } catch { /* Retain last good snapshot. */ }
  }, [request, token]);

  useEffect(() => {
    if (!authenticated) return;
    void refreshMetrics();
    const metricsTimer = window.setInterval(() => void refreshMetrics(), 30_000);
    const timer = window.setInterval(() => void refresh(false), 5000);
    const browserTimer = window.setInterval(() => setBrowserLogs(readRexConsoleLogs()), 2000);
    return () => { window.clearInterval(timer); window.clearInterval(browserTimer); window.clearInterval(metricsTimer); };
  }, [authenticated, refresh, refreshMetrics]);

  const allLogs = tab === 'server' ? serverLogs : browserLogs;
  const filtered = useMemo(() => allLogs.filter(log => {
    if (filter === 'all') return true;
    const value = 'level' in log ? log.level : /error|exception|traceback|critical/i.test(log.message) ? 'error' : /warn/i.test(log.message) ? 'warn' : 'info';
    return value === filter;
  }), [allLogs, filter]);

  function signIn(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    setToken(draft.trim());
    sessionStorage.setItem(TOKEN_KEY, draft.trim());
    setError('');
  }
  function signOut() {
    sessionStorage.removeItem(TOKEN_KEY); setToken(''); setAuthenticated(false); setStatus(null); setServerLogs([]);
  }

  if (!authenticated) return <main className="rex-admin-login">
    <div className="rex-admin-login-card">
      <div className="rex-admin-brand">REX<span> / CONTROL</span></div>
      <div className="rex-admin-lock"><LockKeyhole size={25}/></div>
      <h1>Admin console</h1>
      <p>Private operations dashboard for rexmusic.site.</p>
      <form onSubmit={signIn}>
        <label htmlFor="rex-admin-token">Admin password</label>
        <input id="rex-admin-token" type="password" autoComplete="current-password" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Enter your private admin password"/>
        <button type="submit" disabled={!draft.trim() || loading}>{loading ? 'Connecting…' : 'Unlock dashboard'} <ArrowUpRight size={16}/></button>
      </form>
      {error && <div className="rex-admin-error"><AlertTriangle size={15}/>{error}</div>}
      <small>Access is verified by the REX backend. Your password is sent only to the REX API over HTTPS and kept in this tab session.</small>
      <a href="https://rexmusic.site">← Back to REX Music</a>
    </div>
  </main>;

  return <main className="rex-admin">
    <header className="rex-admin-topbar">
      <a className="rex-admin-brand" href="https://rexmusic.site">REX<span> / CONTROL</span></a>
      <div className="rex-admin-top-actions"><span className="rex-admin-live"><i/> LIVE MONITOR</span><button onClick={() => void refresh(true)} title="Refresh"><RefreshCw size={16}/></button><button onClick={signOut} title="Lock admin"><LockKeyhole size={16}/></button></div>
    </header>
    <section className="rex-admin-heading"><div><span className="rex-admin-eyebrow">OPERATIONS / OVERVIEW</span><h1>Control room<span>.</span></h1><p>Live listeners, playback streams, account activity and infrastructure diagnostics.</p></div><div className="rex-admin-updated"><Clock3 size={14}/> {lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : 'Connecting…'}</div></section>
    {error && <div className="rex-admin-error rex-admin-banner"><AlertTriangle size={16}/>{error}</div>}
    <section className="rex-admin-stats">
      <article><div className="rex-admin-stat-icon"><Server size={18}/></div><span>API SERVICE</span><strong className={status?.ok ? 'is-good' : 'is-bad'}>{status?.ok ? 'Operational' : 'Checking'}</strong><small>{status?.service || 'Waiting for backend'}</small></article>
      <article><div className="rex-admin-stat-icon"><Wifi size={18}/></div><span>STREAM ENGINE</span><strong className={status?.streaming === 'ready' ? 'is-good' : 'is-bad'}>{status?.streaming || 'Checking'}</strong><small>{status?.engine || 'ytdl-core'}</small></article>
      <article><div className="rex-admin-stat-icon"><Cpu size={18}/></div><span>MEMORY</span><strong>{status?.memory ? `${status.memory.used_percent}%` : '—'}</strong><small>{status?.memory ? `${status.memory.available_mb} MB available` : 'Unavailable'}</small><div className="rex-admin-meter"><i style={{width:`${status?.memory?.used_percent || 0}%`}}/></div></article>
      <article><div className="rex-admin-stat-icon"><HardDrive size={18}/></div><span>DISK</span><strong>{status?.disk ? `${status.disk.used_percent}%` : '—'}</strong><small>{status?.disk ? `${status.disk.free_gb} GB free` : 'Unavailable'}</small><div className="rex-admin-meter"><i style={{width:`${status?.disk?.used_percent || 0}%`}}/></div></article>
    </section>
    <section className="rex-admin-live-grid">
      <article className="rex-admin-live-card rex-admin-live-primary">
        <div className="rex-admin-live-card-head"><span className="rex-admin-eyebrow">LIVE AUDIENCE</span><span className="rex-admin-live"><i/> LIVE</span></div>
        <strong>{metrics?.active_listeners ?? '—'}</strong><b>Active listeners</b>
        <small>Signed-in accounts seen within the last 90 seconds</small>
        <div className="rex-admin-live-list">{(metrics?.listeners ?? []).slice(0,8).map(person => <div className="rex-admin-person" key={person.id}><span className="rex-admin-avatar">{(person.display_name || person.username).slice(0,1).toUpperCase()}</span><span><b>{person.display_name}</b><small>@{person.username}</small></span><em>ONLINE</em></div>)}{metrics && metrics.listeners.length === 0 && <div className="rex-admin-no-data">No active signed-in listeners right now.</div>}</div>
      </article>
      <article className="rex-admin-live-card">
        <div className="rex-admin-live-card-head"><span className="rex-admin-eyebrow">PLAYBACK</span><span className="rex-admin-live"><i/> LIVE</span></div>
        <strong>{metrics?.streams_running ?? '—'}</strong><b>Streams running</b>
        <small>Concurrent audio responses currently being served</small>
        <div className="rex-admin-live-list">{(metrics?.streams ?? []).slice(0,8).map((stream,index) => <div className="rex-admin-stream" key={stream.video_id + index}><span className="rex-admin-stream-wave">♫</span><span><b>{stream.video_id}</b><small>Streaming for {stream.elapsed_seconds}s</small></span><em>PLAYING</em></div>)}{metrics && metrics.streams.length === 0 && <div className="rex-admin-no-data">No audio streams running at this moment.</div>}</div>
      </article>
    </section>
    <section className="rex-admin-users">
      <div className="rex-admin-users-head"><div><span className="rex-admin-eyebrow">ACCOUNT DIRECTORY</span><h2>Everyone on REX</h2><p>{metrics?.registered_users ?? "—"} registered accounts · private admin view</p></div><span className="rex-admin-user-count">{metrics?.registered_users ?? "—"} USERS</span></div>
      {metrics?.users_notice && <div className="rex-admin-error"><AlertTriangle size={15}/>{metrics.users_notice}</div>}
      <div className="rex-admin-user-table-wrap"><table className="rex-admin-user-table"><thead><tr><th>LISTENER</th><th>USERNAME</th><th>LAST SIGN IN</th><th>ACCOUNT</th></tr></thead><tbody>{(metrics?.users ?? []).map(user => <tr key={user.id}><td><b>{user.display_name}</b></td><td>@{user.username}</td><td>{user.last_sign_in_at ? formatTime(user.last_sign_in_at) : "Never"}</td><td><span className={user.confirmed ? "rex-admin-confirmed" : "rex-admin-pending"}>{user.confirmed ? "CONFIRMED" : "PENDING"}</span></td></tr>)}{metrics && metrics.users.length === 0 && <tr><td colSpan={4} className="rex-admin-no-data">No accounts returned.</td></tr>}</tbody></table></div>
      <div className="rex-admin-directory-foot">Account details are fetched from Supabase Auth and REX profiles. No passwords or recovery codes are exposed.</div>
    </section>
    <section className="rex-admin-details">
      <div><span>DATABASE</span><strong>{status?.database === 'ready' ? <CheckCircle2/> : <XCircle/>}{status?.database || '—'}</strong></div>
      <div><span>SERVER UPTIME</span><strong>{formatUptime(status?.uptime_seconds ?? null)}</strong></div>
      <div><span>LOAD AVERAGE</span><strong>{status?.load_average?.map(n => n.toFixed(2)).join(' / ') || '—'}</strong></div>
    </section>
    <section className="rex-admin-console">
      <div className="rex-admin-console-head"><div><span className="rex-admin-eyebrow">DIAGNOSTICS</span><h2><Terminal size={19}/> Log stream</h2></div><div className="rex-admin-tabs"><button className={tab==='server'?'active':''} onClick={()=>setTab('server')}>Server logs</button><button className={tab==='browser'?'active':''} onClick={()=>setTab('browser')}>Console logs <b>{browserLogs.length}</b></button></div></div>
      <div className="rex-admin-log-toolbar"><div><span className="rex-admin-dot"/> AUTO-REFRESH · 5 SEC</div><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All levels</option><option value="error">Errors</option><option value="warn">Warnings</option><option value="info">Info</option><option value="debug">Debug</option></select><button onClick={()=>void refresh(true)}><RefreshCw size={14}/> Refresh</button></div>
      <div className="rex-admin-log-list">
        {filtered.length ? filtered.slice().reverse().map((log, index) => {
          const level = 'level' in log ? String(log.level) : /error|exception|traceback|critical/i.test(String(log.message)) ? 'error' : /warn/i.test(String(log.message)) ? 'warn' : 'info';
          const time = 'time' in log ? formatTime(log.time) : '';
          return <div className="rex-admin-log-row" key={`${time}-${index}`}><time>{time}</time><span className={`rex-log-level level-${level}`}>{level}</span><pre>{String(log.message ?? '')}</pre></div>;
        }) : <div className="rex-admin-empty"><CircleHelp size={22}/><span>No matching logs in this window.</span></div>}
      </div>
      <footer><span>{filtered.length} entries shown · {tab==='server'?'systemd journal':'this browser session'}</span><span>REX ADMIN / PRIVATE</span></footer>
    </section>
    <div className="rex-admin-footnote"><Activity size={14}/> Monitoring refreshes automatically. Browser console logs are collected locally on this device; server logs come from the Oracle systemd journal.</div>
  </main>;
}
