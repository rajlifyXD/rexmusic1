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
type Tab = 'server' | 'browser';
const TOKEN_KEY = 'rex.admin.token.session';

function formatUptime(seconds: number | null) {
  if (seconds == null) return 'Unavailable';
  const days = Math.floor(seconds / 86400); const hours = Math.floor(seconds % 86400 / 3600); const minutes = Math.floor(seconds % 3600 / 60);
  return [days ? `${days}d` : '', hours ? `${hours}h` : '', `${minutes}m`].filter(Boolean).join(' ');
}
function formatTime(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString(); }

export default function AdminApp() {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) || '');
  const [draft, setDraft] = useState('');
  const [authenticated, setAuthenticated] = useState(false);
  const [status, setStatus] = useState<AdminStatus | null>(null);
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
  }, []); // Restore a session-scoped admin token once on page load.
  useEffect(() => {
    if (!authenticated) return;
    const timer = window.setInterval(() => void refresh(false), 5000);
    const browserTimer = window.setInterval(() => setBrowserLogs(readRexConsoleLogs()), 2000);
    return () => { window.clearInterval(timer); window.clearInterval(browserTimer); };
  }, [authenticated, refresh]);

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
    window.setTimeout(() => void refresh(true), 0);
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
        <label htmlFor="rex-admin-token">Admin access token</label>
        <input id="rex-admin-token" type="password" autoComplete="current-password" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Enter your server admin token"/>
        <button type="submit" disabled={!draft.trim() || loading}>{loading ? 'Connecting…' : 'Unlock dashboard'} <ArrowUpRight size={16}/></button>
      </form>
      {error && <div className="rex-admin-error"><AlertTriangle size={15}/>{error}</div>}
      <small>Access is verified by the REX backend. The token stays in this browser tab only.</small>
      <a href="https://rexmusic.site">← Back to REX Music</a>
    </div>
  </main>;

  return <main className="rex-admin">
    <header className="rex-admin-topbar">
      <a className="rex-admin-brand" href="https://rexmusic.site">REX<span> / CONTROL</span></a>
      <div className="rex-admin-top-actions"><span className="rex-admin-live"><i/> LIVE MONITOR</span><button onClick={() => void refresh(true)} title="Refresh"><RefreshCw size={16}/></button><button onClick={signOut} title="Lock admin"><LockKeyhole size={16}/></button></div>
    </header>
    <section className="rex-admin-heading"><div><span className="rex-admin-eyebrow">OPERATIONS / OVERVIEW</span><h1>Control room<span>.</span></h1><p>Live health, server output and browser diagnostics for REX.</p></div><div className="rex-admin-updated"><Clock3 size={14}/> {lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : 'Connecting…'}</div></section>
    {error && <div className="rex-admin-error rex-admin-banner"><AlertTriangle size={16}/>{error}</div>}
    <section className="rex-admin-stats">
      <article><div className="rex-admin-stat-icon"><Server size={18}/></div><span>API SERVICE</span><strong className={status?.ok ? 'is-good' : 'is-bad'}>{status?.ok ? 'Operational' : 'Checking'}</strong><small>{status?.service || 'Waiting for backend'}</small></article>
      <article><div className="rex-admin-stat-icon"><Wifi size={18}/></div><span>STREAM ENGINE</span><strong className={status?.streaming === 'ready' ? 'is-good' : 'is-bad'}>{status?.streaming || 'Checking'}</strong><small>{status?.engine || 'ytdl-core'}</small></article>
      <article><div className="rex-admin-stat-icon"><Cpu size={18}/></div><span>MEMORY</span><strong>{status?.memory ? `${status.memory.used_percent}%` : '—'}</strong><small>{status?.memory ? `${status.memory.available_mb} MB available` : 'Unavailable'}</small><div className="rex-admin-meter"><i style={{width:`${status?.memory?.used_percent || 0}%`}}/></div></article>
      <article><div className="rex-admin-stat-icon"><HardDrive size={18}/></div><span>DISK</span><strong>{status?.disk ? `${status.disk.used_percent}%` : '—'}</strong><small>{status?.disk ? `${status.disk.free_gb} GB free` : 'Unavailable'}</small><div className="rex-admin-meter"><i style={{width:`${status?.disk?.used_percent || 0}%`}}/></div></article>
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
          const level = 'level' in log ? log.level : /error|exception|traceback|critical/i.test(log.message) ? 'error' : /warn/i.test(log.message) ? 'warn' : 'info';
          const time = 'time' in log ? formatTime(log.time) : '';
          return <div className="rex-admin-log-row" key={'id' in log ? log.id : `${time}-${index}`}><time>{time}</time><span className={`rex-log-level level-${level}`}>{level}</span><pre>{log.message}</pre></div>;
        }) : <div className="rex-admin-empty"><CircleHelp size={22}/><span>No matching logs in this window.</span></div>}
      </div>
      <footer><span>{filtered.length} entries shown · {tab==='server'?'systemd journal':'this browser session'}</span><span>REX ADMIN / PRIVATE</span></footer>
    </section>
    <div className="rex-admin-footnote"><Activity size={14}/> Monitoring refreshes automatically. Browser console logs are collected locally on this device; server logs come from the Oracle systemd journal.</div>
  </main>;
}
