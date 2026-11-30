export type RexConsoleEntry = { id: string; time: string; level: 'log' | 'info' | 'warn' | 'error' | 'debug'; message: string };
const KEY = 'rex.admin.console.v1';
const LIMIT = 300;
let installed = false;

function safeValue(value: unknown): string {
  let output = '';
  try {
    if (value instanceof Error) output = value.stack || `${value.name}: ${value.message}`;
    else if (typeof value === 'string') output = value;
    else output = JSON.stringify(value, (_key, item) => {
      if (typeof item === 'string' && /^(authorization|cookie|set-cookie|password|access_token|refresh_token|service_role)$/i.test(_key)) return '[redacted]';
      return item;
    }) ?? String(value);
  } catch { output = String(value); }
  return output
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer [redacted]')
    .replace(/(access_token|refresh_token|service_role|password|cookie)(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[redacted]')
    .slice(0, 4000);
}

export function readRexConsoleLogs(): RexConsoleEntry[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]') as RexConsoleEntry[]; }
  catch { return []; }
}
function append(level: RexConsoleEntry['level'], args: unknown[]) {
  const entry: RexConsoleEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    time: new Date().toISOString(),
    level,
    message: args.map(safeValue).join(' '),
  };
  try {
    const entries = readRexConsoleLogs();
    entries.push(entry);
    localStorage.setItem(KEY, JSON.stringify(entries.slice(-LIMIT)));
  } catch { /* Keep the app working if storage is unavailable or full. */ }
}
export function installRexConsoleCapture() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  (['log', 'info', 'warn', 'error', 'debug'] as const).forEach(level => {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      append(level, args);
    };
  });
  window.addEventListener('error', event => append('error', ['window.error', event.message, event.filename, event.lineno, event.colno]));
  window.addEventListener('unhandledrejection', event => append('error', ['unhandledrejection', event.reason]));
}
