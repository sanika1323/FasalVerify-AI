import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LuBell, LuSearch, LuSun, LuMoon, LuMonitor, LuLanguages, LuPanelLeftClose, LuPanelLeftOpen, LuLogOut, LuSettings, LuUser, LuMenu,
  LuCircleCheck, LuDatabase, LuChevronRight, LuCommand, LuCornerDownLeft, LuMapPin, LuFolderSearch, LuUsers, LuCalendar, LuCheck, LuX, LuArrowRight,
} from 'react-icons/lu';
import { api, cn, fetchQuery, navigate, timeAgo, titleCase, useDebounced, useHotkey, useLocation, useQuery } from '../lib/core';
import { app, setLang, setSeason, setTheme, signOut, toggleSidebar, useCan } from '../lib/app';
import { NAV, findNav } from '../lib/nav';
import { useT } from '../lib/i18n';
import { Badge, Button, DemoBadge, Kbd, MenuItem, MenuLabel, MenuSep, Popover, Spinner, Tabs, toastError } from '../components/ui';

export function LogoMark({ className }: { className?: string }) {
  return <img src="/assets/logo-192.png" alt="" aria-hidden draggable={false} className={cn('shrink-0 select-none object-contain', className)} />;
}

export function Wordmark({ className, tagline = true }: { className?: string; tagline?: boolean }) {
  return (
    <div className={cn('fv-shine leading-none', className)}>
      <div className="fv-wordmark text-[17px] text-fg">FasalVerify <span className="fv-ai">AI</span></div>
      {tagline && <div className="mt-1 text-[9.5px] font-semibold uppercase tracking-[.22em] text-faint">Agri Intelligence</div>}
    </div>
  );
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark className="h-9 w-9" />
      {!compact && <Wordmark />}
    </div>
  );
}

function Sidebar({ mobileOpen, onClose }: { mobileOpen: boolean; onClose: () => void }) {
  const collapsed = app.use((s) => s.sidebarCollapsed);
  const { path } = useLocation();
  const can = useCan();
  const t = useT();
  const sections = NAV.map((s) => ({ ...s, items: s.items.filter((i) => can(i.perm)) })).filter((s) => s.items.length);
  const content = (isMobile: boolean) => {
    const c = collapsed && !isMobile;
    return (
      <nav className={cn('flex h-full flex-col border-r border-line bg-bg-2', c ? 'w-[60px]' : 'w-[248px]')} aria-label="Main navigation">
        <div className={cn('flex h-[52px] shrink-0 items-center border-b border-line', c ? 'justify-center' : 'justify-between px-3.5')}>
          <button onClick={() => navigate('/earth')} aria-label="FasalVerify AI home"><Logo compact={c} /></button>
          {isMobile && <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close menu"><LuX className="h-4 w-4" /></Button>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 py-3">
          {sections.map((s) => (
            <div key={s.label} className="mb-3">
              {!c && <div className="mb-1 px-2 text-[10.5px] font-semibold uppercase tracking-[.11em] text-faint">{t(s.label)}</div>}
              {c && <div className="mx-auto mb-1.5 h-px w-6 bg-line" />}
              {s.items.map((i) => {
                const active = path === i.path || path.startsWith(i.path + '/');
                const Icon = i.icon;
                return (
                  <button key={i.path} onClick={() => { navigate(i.path); onClose(); }} title={c ? `${t(i.label)}${i.built ? '' : ` · Phase ${i.phase}`}` : undefined}
                    className={cn('group relative mb-px flex w-full items-center gap-2.5 rounded-md text-left text-[12.75px] transition-colors', c ? 'h-9 justify-center' : 'h-8 px-2',
                      active ? 'bg-surface-2 text-fg' : 'text-fg-2/80 hover:bg-surface hover:text-fg')}
                    aria-current={active ? 'page' : undefined}>
                    {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-indigo" />}
                    <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-indigo-2' : 'text-muted group-hover:text-fg-2')} />
                    {!c && <span className="flex-1 truncate">{t(i.label)}</span>}
                    {!c && !i.built && <span className="rounded-[3px] px-1 text-[9.5px] font-semibold text-faint ring-1 ring-line-strong" title={`Planned for Phase ${i.phase}`}>P{i.phase}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        {!isMobile && (
          <div className="border-t border-line p-2">
            <button onClick={toggleSidebar} className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] text-muted hover:bg-surface hover:text-fg', c && 'justify-center')} aria-label={c ? 'Expand sidebar' : 'Collapse sidebar'}>
              {c ? <LuPanelLeftOpen className="h-4 w-4" /> : <><LuPanelLeftClose className="h-4 w-4" />{t('Collapse')}</>}
            </button>
          </div>
        )}
      </nav>
    );
  };
  return (
    <>
      <div className="sticky top-0 hidden h-screen shrink-0 transition-[width] duration-200 lg:block">{content(false)}</div>
      {mobileOpen && <div className="fixed inset-0 z-[60] lg:hidden"><div className="absolute inset-0 bg-black/50 animate-fade-in" onClick={onClose} /><div className="absolute left-0 top-0 h-full animate-slide-in">{content(true)}</div></div>}
    </>
  );
}

// ------------------------------------------------------------------ top bar parts
function Breadcrumb() {
  const { path, query } = useLocation();
  const nav = findNav(path);
  const g = useQuery('geography', () => api('/geography'), { staleMs: 300000 });
  const t = useT();
  const geo = useMemo(() => {
    const d = g.data;
    if (!d) return [];
    if (!d.state) return [];                      // no organisation geography configured
    const parts = [d.state.name];
    const dist = query.get('district'), tk = query.get('taluka'), v = query.get('village');
    if (dist) parts.push(d.districts.find((x: any) => x.code === dist)?.name || dist);
    if (tk) parts.push(d.talukas.find((x: any) => x.code === tk)?.name || tk);
    if (v) parts.push(d.villages.find((x: any) => x.code === v)?.name || v);
    if (parts.length === 1 && d.restricted) parts.push(d.districts.map((x: any) => x.name).join(', '));
    return parts;
  }, [g.data, query.toString()]);
  return (
    <div className="hidden min-w-0 items-center gap-1.5 text-[12.5px] md:flex">
      <span className="truncate font-medium text-fg">{nav ? t(nav.label) : 'FasalVerify AI'}</span>
      {geo.length > 0 && <><span className="text-faint">·</span><LuMapPin className="h-3.5 w-3.5 shrink-0 text-muted" />
        {geo.map((p, i) => <React.Fragment key={i}>{i > 0 && <LuChevronRight className="h-3 w-3 shrink-0 text-faint" />}<span className={cn('truncate', i === geo.length - 1 ? 'text-fg-2' : 'text-muted')}>{p}</span></React.Fragment>)}</>}
    </div>
  );
}

function SeasonSelect() {
  const seasons = app.use((s) => s.seasons);
  const season = app.use((s) => s.season);
  const t = useT();
  return (
    <Popover trigger={({ toggle, ref }) => <Button ref={ref} variant="ghost" size="sm" onClick={toggle} aria-label={t('Season')}><LuCalendar className="h-3.5 w-3.5" /><span className="hidden sm:inline">{seasons.find((s) => s.code === season)?.name || t('Season')}</span></Button>}>
      {(close) => <><MenuLabel>{t('Season')}</MenuLabel>{seasons.map((s) => <MenuItem key={s.code} active={s.code === season} onClick={() => { close(); setSeason(s.code); }}>{s.name}{s.is_current ? <span className="ml-1.5 text-[10.5px] text-faint">current</span> : null}</MenuItem>)}</>}
    </Popover>
  );
}

function PipelineStatus() {
  const can = useCan();
  const q = useQuery(can('system.view') ? 'data-sources' : null, () => api('/data-sources'), { staleMs: 60000 });
  const demo = app.use((s) => s.demo);
  if (!can('system.view')) return null;
  const items = q.data?.items || [];
  const sat = items.filter((s: any) => s.kind === 'satellite');
  const connected = items.filter((s: any) => s.status === 'connected').length;
  return (
    <Popover trigger={({ toggle, ref }) => (
      <button ref={ref} onClick={toggle} className="hidden h-7 items-center gap-1.5 rounded-md px-2 text-[11.5px] text-muted hover:bg-surface-2 md:flex" aria-label="Data pipeline status">
        <span className={cn('h-1.5 w-1.5 rounded-full', connected ? 'bg-success' : 'bg-gold')} />{demo ? 'Sample data' : 'Pipeline'}
        <span className="text-faint">· {sat.filter((s: any) => s.status === 'connected').length}/{sat.length} satellite</span>
      </button>)} className="w-80">
      {(close) => <div className="p-1.5">
        <div className="mb-2 px-1 text-[12px] text-fg-2">Integration status is reported honestly: “not configured” means no connection has been attempted.</div>
        {items.map((s: any) => <div key={s.id} className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-[12px]"><span className="truncate text-fg-2">{s.name}</span><Badge tone={({ connected: 'success', configured: 'cyan', demo: 'gold', error: 'critical' } as any)[s.status] || 'neutral'}>{s.status === 'demo' ? 'Sample data' : titleCase(s.status)}</Badge></div>)}
        <MenuSep /><MenuItem icon={LuDatabase} onClick={() => { close(); navigate('/admin/data-sources'); }}>Manage data sources</MenuItem>
      </div>}
    </Popover>
  );
}

function Notifications() {
  const q = useQuery<{ items: any[]; unread: number }>('notifications', () => api('/notifications'), { refetchMs: 60000, staleMs: 20000 });
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const t = useT();
  const items = (q.data?.items || []).filter((n) => tab === 'all' || !n.read_at);
  const mark = async (id: string, read: boolean) => { try { await api(`/notifications/${id}`, { method: 'PATCH', body: { read } }); fetchQuery('notifications', () => api('/notifications')); } catch (e) { toastError(e); } };
  const sev: Record<string, string> = { action: 'bg-indigo', warning: 'bg-gold', info: 'bg-cyan', critical: 'bg-critical' };
  return (
    <Popover className="w-[380px] p-0" trigger={({ toggle, ref }) => (
      <Button ref={ref} variant="ghost" size="icon-sm" onClick={toggle} aria-label={`${t('Notifications')}${q.data?.unread ? `, ${q.data.unread} unread` : ''}`} className="relative">
        <LuBell className="h-4 w-4" />{!!q.data?.unread && <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-critical px-1 text-[9.5px] font-bold text-white tabular">{q.data.unread}</span>}
      </Button>)}>
      {(close) => <div>
        <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
          <Tabs value={tab} onChange={setTab} items={[{ value: 'all', label: t('All') }, { value: 'unread', label: t('Unread'), count: q.data?.unread }]} />
          <Button variant="ghost" size="xs" disabled={!q.data?.unread} onClick={async () => { await api('/notifications/mark-all-read', { method: 'POST' }); fetchQuery('notifications', () => api('/notifications')); }}><LuCheck className="h-3 w-3" />{t('Mark all read')}</Button>
        </div>
        <div className="max-h-[420px] overflow-y-auto p-1.5">
          {!items.length && <div className="py-10 text-center text-[12.5px] text-muted"><LuCircleCheck className="mx-auto mb-2 h-5 w-5" />You're all caught up.</div>}
          {items.map((n) => (
            <div key={n.id} className={cn('group flex gap-2.5 rounded-md p-2 hover:bg-surface-2', !n.read_at && 'bg-indigo/[0.05]')}>
              <span className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', n.read_at ? 'bg-line-strong' : sev[n.severity] || 'bg-cyan')} />
              <button className="min-w-0 flex-1 text-left" onClick={() => { if (!n.read_at) mark(n.id, true); close(); n.link && navigate(n.link); }}>
                <div className="text-[12.5px] font-medium text-fg">{n.title}</div>
                {n.body && <div className="mt-0.5 text-[11.5px] text-muted">{n.body}</div>}
                <div className="mt-1 text-[10.5px] text-faint">{titleCase(n.kind)} · {timeAgo(n.created_at)}</div>
              </button>
              <button onClick={() => mark(n.id, !n.read_at)} className="h-6 shrink-0 self-start rounded px-1.5 text-[10.5px] text-faint opacity-0 hover:bg-surface hover:text-fg group-hover:opacity-100">{n.read_at ? 'Mark unread' : 'Mark read'}</button>
            </div>))}
        </div>
      </div>}
    </Popover>
  );
}

function ProfileMenu() {
  const user = app.use((s) => s.user)!;
  const theme = app.use((s) => s.theme);
  const lang = app.use((s) => s.lang);
  const t = useT();
  const initials = user.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('');
  return (
    <Popover className="w-64" trigger={({ toggle, ref }) => <button ref={ref} onClick={toggle} aria-label={t('Profile')} className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-indigo to-violet text-[11px] font-semibold text-white">{initials}</button>}>
      {(close) => <>
        <div className="px-2 py-2"><div className="text-[13px] font-medium">{user.full_name}</div><div className="text-[11.5px] text-muted">{user.email}</div><div className="mt-1 flex flex-wrap gap-1">{user.roles.map((r) => <Badge key={r.id} tone="indigo">{r.name}</Badge>)}</div></div>
        <MenuSep /><MenuLabel>{t('Theme')}</MenuLabel>
        <div className="grid grid-cols-3 gap-1 px-1 pb-1">{([['dark', LuMoon, 'Dark'], ['light', LuSun, 'Light'], ['system', LuMonitor, 'System']] as const).map(([v, I, l]) => <button key={v} onClick={() => setTheme(v)} className={cn('flex flex-col items-center gap-1 rounded-md py-1.5 text-[11px] hairline', theme === v ? 'bg-indigo/12 text-fg ring-1 ring-indigo/50' : 'text-muted hover:bg-surface-2')}><I className="h-3.5 w-3.5" />{l}</button>)}</div>
        <MenuLabel>{t('Language')}</MenuLabel>
        <MenuItem icon={LuLanguages} active={lang === 'en'} onClick={() => setLang('en')}>English</MenuItem>
        <MenuItem icon={LuLanguages} active={lang === 'mr'} onClick={() => setLang('mr')}>मराठी (Marathi)</MenuItem>
        <MenuSep />
        <MenuItem icon={LuSettings} onClick={() => { close(); navigate('/settings'); }}>{t('Settings')}</MenuItem>
        <MenuItem icon={LuLogOut} danger onClick={() => { close(); signOut(); }}>{t('Sign out')}</MenuItem>
      </>}
    </Popover>
  );
}

// ------------------------------------------------------------------ command palette
type Cmd = { id: string; group: string; title: string; subtitle?: string; icon?: any; run: () => void };
const ICONS: Record<string, any> = { parcel: LuMapPin, village: LuMapPin, taluka: LuMapPin, district: LuMapPin, case: LuFolderSearch, user: LuUsers };

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const dq = useDebounced(q.trim(), 200);
  const can = useCan();
  const t = useT();
  const search = useQuery(open && dq.length >= 2 ? `search:${dq}` : null, () => api(`/search?q=${encodeURIComponent(dq)}`));
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setQ(''); setIdx(0); setTimeout(() => inputRef.current?.focus(), 20); } }, [open]);
  const cmds: Cmd[] = useMemo(() => {
    const nav = NAV.flatMap((s) => s.items).filter((i) => can(i.perm)).map((i) => ({ id: 'n' + i.path, group: 'Go to', title: t(i.label), subtitle: i.built ? undefined : `Phase ${i.phase}`, icon: i.icon, run: () => navigate(i.path) }));
    const actions: Cmd[] = [
      { id: 'a-theme', group: 'Actions', title: 'Toggle dark / light theme', icon: LuMoon, run: () => setTheme(app.get().theme === 'light' ? 'dark' : 'light') },
      { id: 'a-lang', group: 'Actions', title: app.get().lang === 'en' ? 'Switch language to मराठी' : 'Switch language to English', icon: LuLanguages, run: () => setLang(app.get().lang === 'en' ? 'mr' : 'en') },
      ...app.get().seasons.map((s) => ({ id: 'season' + s.code, group: 'Actions', title: `Switch season to ${s.name}`, icon: LuCalendar, run: () => setSeason(s.code) })),
      { id: 'a-out', group: 'Actions', title: 'Sign out', icon: LuLogOut, run: () => signOut() },
    ];
    const res: Cmd[] = (search.data?.items || []).map((r: any) => ({ id: 'r' + r.type + r.id, group: 'Results', title: r.title, subtitle: r.subtitle, icon: ICONS[r.type], run: () => navigate(r.link) }));
    const ql = q.toLowerCase();
    return [...res, ...[...nav, ...actions].filter((c) => !ql || c.title.toLowerCase().includes(ql))];
  }, [q, search.data, can]);
  useEffect(() => setIdx(0), [q, search.data]);
  if (!open) return null;
  const groups = Array.from(new Set(cmds.map((c) => c.group)));
  const runAt = (i: number) => { const c = cmds[i]; if (c) { onClose(); c.run(); } };
  return (
    <div className="fixed inset-0 z-[95] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Command palette">
      <div className="absolute inset-0 bg-black/50 animate-fade-in" onClick={onClose} />
      <div className="relative w-full max-w-[620px] overflow-hidden rounded-xl bg-raised shadow-[var(--shadow-pop)] hairline animate-rise">
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <LuSearch className="h-4 w-4 text-muted" />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search parcels, villages, cases, users — or type a command"
            onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(cmds.length - 1, i + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); } if (e.key === 'Enter') runAt(idx); if (e.key === 'Escape') onClose(); }}
            className="h-12 flex-1 bg-transparent text-[14px] outline-none placeholder:text-faint" aria-label="Command or search" />
          {search.fetching && <Spinner className="h-3.5 w-3.5 text-muted" />}<Kbd>Esc</Kbd>
        </div>
        <div className="max-h-[420px] overflow-y-auto p-1.5">
          {dq.length >= 2 && search.data && !search.data.items.length && <div className="px-3 py-2 text-[12px] text-muted">No records match “{dq}” within your jurisdiction.</div>}
          {groups.map((g) => (
            <div key={g} className="mb-1">
              <div className="px-2.5 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[.1em] text-faint">{g}</div>
              {cmds.map((c, i) => c.group !== g ? null : (
                <button key={c.id} onMouseEnter={() => setIdx(i)} onClick={() => runAt(i)} className={cn('flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px]', i === idx ? 'bg-indigo/14 text-fg' : 'text-fg-2')}>
                  {c.icon ? <c.icon className="h-4 w-4 shrink-0 text-muted" /> : <LuArrowRight className="h-4 w-4 text-muted" />}
                  <span className="flex-1 truncate">{c.title}</span>{c.subtitle && <span className="truncate text-[11.5px] text-muted">{c.subtitle}</span>}
                  {i === idx && <LuCornerDownLeft className="h-3.5 w-3.5 text-muted" />}
                </button>))}
            </div>))}
        </div>
        <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-[11px] text-faint"><span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span><span className="flex items-center gap-1"><Kbd>↵</Kbd> open</span><span className="ml-auto">Results respect your role and jurisdiction</span></div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [palette, setPalette] = useState(false);
  const [mobile, setMobile] = useState(false);
  const t = useT();
  useHotkey(useCallback((e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k', []), useCallback((e) => { e.preventDefault(); setPalette((p) => !p); }, []));
  useHotkey(useCallback((e) => e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,select,[contenteditable]'), []), useCallback((e) => { e.preventDefault(); setPalette(true); }, []));
  const { path } = useLocation();
  useEffect(() => { document.querySelector('main')?.scrollTo({ top: 0 }); }, [path]);
  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[200] focus:rounded-md focus:bg-indigo focus:px-3 focus:py-1.5 focus:text-white">Skip to content</a>
      <Sidebar mobileOpen={mobile} onClose={() => setMobile(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-40 flex h-[52px] shrink-0 items-center gap-2 border-b border-line px-3 sm:px-4">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><LuMenu className="h-4 w-4" /></Button>
          <Breadcrumb />
          <div className="flex-1" />
          <button onClick={() => setPalette(true)} className="flex h-8 w-full max-w-[280px] items-center gap-2 rounded-md bg-bg-2 px-2.5 text-[12.5px] text-faint hairline hover:text-muted" aria-label={t('Search')}>
            <LuSearch className="h-3.5 w-3.5" /><span className="flex-1 truncate text-left">{t('Search')} parcels, villages, cases…</span><span className="hidden items-center gap-0.5 sm:flex"><Kbd><LuCommand className="h-2.5 w-2.5" /></Kbd><Kbd>K</Kbd></span>
          </button>
          <Notifications />
          <ProfileMenu />
        </header>
        <main id="main" className="min-w-0 flex-1 px-3 py-5 sm:px-5 lg:px-6"><div key={path} className="mx-auto max-w-[1680px] animate-rise">{children}</div></main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}
