// Core client utilities: className merge, tiny global store, hash router, API client, query cache.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...v: ClassValue[]) => twMerge(clsx(v));

// ------------------------------------------------------------------ store
export function createStore<T extends object>(initial: T) {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<T> | ((s: T) => Partial<T>)) {
      const p = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...p };
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) { subs.add(f); return () => subs.delete(f); },
    use<S>(sel: (s: T) => S): S { return useSyncExternalStore(this.subscribe, () => sel(state), () => sel(state)); },
  };
}

// ------------------------------------------------------------------ router (hash based: works behind any static host)
type Loc = { path: string; query: URLSearchParams };
function readLoc(): Loc {
  const h = window.location.hash.replace(/^#/, '') || '/';
  const [p, q] = h.split('?');
  return { path: p || '/', query: new URLSearchParams(q || '') };
}
const locSubs = new Set<() => void>();
let loc = readLoc();
window.addEventListener('hashchange', () => { loc = readLoc(); locSubs.forEach((f) => f()); });
export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const target = '#' + to;
  if (opts.replace) history.replaceState(null, '', target); else history.pushState(null, '', target);
  loc = readLoc();
  locSubs.forEach((f) => f());
}
export function useLocation(): Loc {
  return useSyncExternalStore((f) => { locSubs.add(f); return () => locSubs.delete(f); }, () => loc, () => loc);
}
export function setQuery(patch: Record<string, string | null | undefined>, replace = true) {
  const q = new URLSearchParams(loc.query);
  for (const [k, v] of Object.entries(patch)) { if (v === null || v === undefined || v === '') q.delete(k); else q.set(k, v); }
  const s = q.toString();
  navigate(loc.path + (s ? '?' + s : ''), { replace });
}

// ------------------------------------------------------------------ API
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) { super(message); }
}
let csrfToken = '';
export const setCsrf = (t: string) => { csrfToken = t; };
export const getCsrf = () => csrfToken;
/** Active project: sent with every request so workspace-level data endpoints return that project's data only. */
let projectScope = '';
export const setProjectScope = (p: string | null) => { projectScope = p || ''; };
export const getProjectScope = () => projectScope;
const authListeners = new Set<() => void>();
export const onUnauthenticated = (f: () => void) => { authListeners.add(f); return () => authListeners.delete(f); };

export async function api<T = any>(path: string, opts: { method?: string; body?: any; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method || 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken;
  if (projectScope) headers['X-Project-Id'] = projectScope;
  let res: Response;
  try {
    res = await fetch('/api/v1' + path, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin', signal: opts.signal });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'network', 'Cannot reach the FasalVerify server. Check your connection.');
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = data?.error || {};
    if (res.status === 401 && !path.startsWith('/auth/')) authListeners.forEach((f) => f());
    throw new ApiError(res.status, err.code || 'error', err.message || `Request failed (${res.status})`, err.details);
  }
  return data as T;
}

// ------------------------------------------------------------------ query cache (minimal TanStack-style)
type Entry = { data?: any; error?: ApiError; status: 'idle' | 'loading' | 'success' | 'error'; updatedAt: number; promise?: Promise<any>; subs: Set<() => void> };
const cache = new Map<string, Entry>();
function entry(k: string): Entry { let e = cache.get(k); if (!e) { e = { status: 'idle', updatedAt: 0, subs: new Set() }; cache.set(k, e); } return e; }
function notify(k: string) { entry(k).subs.forEach((f) => f()); }
export function fetchQuery(key: string, fn: () => Promise<any>) {
  const e = entry(key);
  if (e.promise) return e.promise;
  e.status = e.data !== undefined ? 'success' : 'loading';
  e.error = undefined;
  notify(key);
  e.promise = fn().then((d) => { e.data = d; e.status = 'success'; e.updatedAt = Date.now(); return d; })
    .catch((err) => { e.error = err instanceof ApiError ? err : new ApiError(0, 'error', String(err?.message || err)); e.status = 'error'; })
    .finally(() => { e.promise = undefined; notify(key); });
  notify(key);
  return e.promise;
}
export function invalidate(prefix: string) {
  for (const [k, e] of cache) if (k.startsWith(prefix)) { e.updatedAt = 0; if (e.subs.size) fetchQuery(k, (e as any).fn); }
}
export function setQueryData(key: string, data: any) { const e = entry(key); e.data = data; e.status = 'success'; e.updatedAt = Date.now(); notify(key); }

export function useQuery<T = any>(key: string | null, fn: () => Promise<T>, opts: { staleMs?: number; refetchMs?: number } = {}) {
  const fnRef = useRef(fn); fnRef.current = fn;
  const [, force] = useState(0);
  useEffect(() => {
    if (!key) return;
    const e = entry(key) as any;
    e.fn = () => fnRef.current();
    const f = () => force((x) => x + 1);
    e.subs.add(f);
    if (!e.promise && (e.status === 'idle' || Date.now() - e.updatedAt > (opts.staleMs ?? 15000) || e.status === 'error')) fetchQuery(key, () => fnRef.current());
    const iv = opts.refetchMs ? setInterval(() => fetchQuery(key, () => fnRef.current()), opts.refetchMs) : undefined;
    return () => { e.subs.delete(f); if (iv) clearInterval(iv); };
  }, [key]);
  const e = key ? entry(key) : undefined;
  const refetch = useCallback(() => (key ? fetchQuery(key, () => fnRef.current()) : Promise.resolve()), [key]);
  return { data: e?.data as T | undefined, error: e?.error, loading: !!e && (e.status === 'loading' || (e.status === 'idle' && !!key)), fetching: !!e?.promise, updatedAt: e?.updatedAt || 0, refetch };
}

export function useMutation<A, R>(fn: (a: A) => Promise<R>) {
  const [state, setState] = useState<{ loading: boolean; error?: ApiError }>({ loading: false });
  const run = useCallback(async (a: A) => {
    setState({ loading: true });
    try { const r = await fn(a); setState({ loading: false }); return r; }
    catch (e: any) { setState({ loading: false, error: e }); throw e; }
  }, [fn]);
  return { ...state, run };
}

export function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

export function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function useHotkey(combo: (e: KeyboardEvent) => boolean, handler: (e: KeyboardEvent) => void) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (combo(e)) handler(e); };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [combo, handler]);
}

// ------------------------------------------------------------------ formatting
export const fmtInt = (n?: number | null) => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-IN'));
export const fmtNum = (n?: number | null, d = 1) => (n === null || n === undefined ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d }));
export const fmtPct = (n?: number | null, d = 1) => (n === null || n === undefined ? '—' : `${n.toFixed(d)}%`);
export function fmtDate(s?: string | null, withTime = false) {
  if (!s) return '—';
  const d = new Date(s);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
}
export function timeAgo(s?: string | null) {
  if (!s) return '—';
  const diff = (Date.now() - new Date(s).getTime()) / 1000;
  const abs = Math.abs(diff);
  const r = abs < 60 ? `${Math.round(abs)}s` : abs < 3600 ? `${Math.round(abs / 60)}m` : abs < 86400 ? `${Math.round(abs / 3600)}h` : `${Math.round(abs / 86400)}d`;
  return diff >= 0 ? `${r} ago` : `in ${r}`;
}
export const titleCase = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const useStableMemo = useMemo;
