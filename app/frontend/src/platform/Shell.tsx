// Platform shell: slim collapsible navy sidebar + context top bar (workspace › project › page) + the independent
// workflow widget. Both navigation systems read the same workspace/project state (platform/store).
import React, { useCallback, useEffect, useState } from 'react';
import {
  LuChevronsLeft, LuChevronsRight, LuChevronDown, LuChevronRight, LuSearch, LuCommand, LuMenu, LuX, LuCheck, LuPlus, LuGlobe, LuBriefcase,
  LuLoader, LuActivity, LuCircleCheck, LuLogOut, LuShieldCheck,
} from 'react-icons/lu';
import { api, cn, invalidate, navigate, useHotkey, useLocation, useQuery } from '../lib/core';
import { app, signOut, toggleSidebar, useCan } from '../lib/app';
import { Kbd, MenuItem, MenuSep, Popover } from '../components/ui';
import { Avatar, CommandPalette, LogoMark, Notifications, ProfileMenu, ThemeSettings, roleLabel } from '../shell/AppShell';
import { setActive } from '../earth/data';
import { plat, selectProject, useActiveProject, useProjectSync, useWorkspaces } from './store';
import { ADMIN, INTEL_MODULES, PRIMARY, findPNav } from './nav';
import { CAT_ICONS } from './ui';
import { WorkflowWidget } from './WorkflowWidget';

function Sidebar({ mobileOpen, onClose }: { mobileOpen: boolean; onClose: () => void }) {
  const collapsedPref = app.use((s) => s.sidebarCollapsed);
  const { path, query } = useLocation();
  const can = useCan();
  const { project } = useActiveProject();
  const user = app.use((s) => s.user)!;
  const [tip, setTip] = useState<{ text: string; y: number; x: number } | null>(null);
  const onTip = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest('[data-tip]') as HTMLElement | null;
    if (!el) { setTip(null); return; }
    const r = el.getBoundingClientRect();
    setTip({ text: el.dataset.tip!, y: r.top + r.height / 2, x: r.right + 12 });
  };
  const intel = (project?.config.modules.intelligence || []).map((m) => INTEL_MODULES[m]).filter((m, i, a) => m && a.findIndex((x) => x?.tab === m.tab) === i);
  const admin = ADMIN.filter((a) => !a.perm || can(a.perm));
  const content = (isMobile: boolean) => {
    const c = collapsedPref && !isMobile;
    const Item = ({ to, label, icon: I, active, sub }: { to: string; label: string; icon: any; active: boolean; sub?: boolean }) => (
      <button onClick={() => { navigate(to); onClose(); }} aria-current={active ? 'page' : undefined} data-tip={c ? label : undefined}
        className={cn('fv-nav-item group relative flex w-full items-center gap-3 rounded-xl text-left font-medium transition-all duration-200',
          c ? 'h-11 justify-center' : sub ? 'h-8 pl-10 pr-3 text-[12.5px]' : 'h-10 px-3 text-[13.5px]',
          active ? (sub ? 'bg-white/[0.08] text-white' : 'fv-nav-active text-white') : 'text-[#C3D0E2] hover:bg-white/[0.07] hover:text-white')}>
        {!sub && <I className={cn('relative h-[18px] w-[18px] shrink-0 transition-transform duration-200 group-hover:scale-110', active ? 'text-white' : 'text-[#8FA3BF] group-hover:text-[#D5E3F5]')} />}
        {sub && <span className={cn('absolute left-[22px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full', active ? 'bg-[#8DB8EC]' : 'bg-white/25')} />}
        <span className={cn('relative flex-1 truncate', c && 'sr-only')}>{label}</span>
      </button>);
    return (
      <nav onMouseOver={c ? onTip : undefined} onMouseLeave={() => setTip(null)} onClick={() => setTip(null)}
        className={cn('fv-sidebar relative flex h-full flex-col overflow-hidden text-white transition-[width] duration-300 ease-[cubic-bezier(.2,.8,.2,1)]', c ? 'w-[72px]' : 'w-[252px]')} aria-label="Main navigation">
        <div className="fv-sidebar-aurora" aria-hidden />
        <div className={cn('relative flex h-[60px] shrink-0 items-center', c ? 'justify-center' : 'justify-between px-4')}>
          <button onClick={() => { navigate('/overview'); onClose(); }} className="flex items-center gap-2.5" aria-label="Home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-white shadow-[0_8px_24px_-10px_rgba(71,121,184,.8)]"><LogoMark className="h-7 w-7" /></span>
            {!c && <span className="text-left leading-none"><span className="fv-wordmark block text-[16px] text-white">FasalVerify <span className="fv-ai">AI</span></span><span className="mt-1 block text-[9px] font-semibold uppercase tracking-[.22em] text-[#8FA3BF]">Geospatial Intelligence</span></span>}
          </button>
          {isMobile && <button onClick={onClose} aria-label="Close menu" className="rounded-lg p-2 text-[#C3D0E2] hover:bg-white/10 hover:text-white"><LuX className="h-4 w-4" /></button>}
        </div>
        <div className="fv-sidebar-scroll relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3 pt-2">
          <div className="space-y-0.5">
            {PRIMARY.map((n) => {
              const active = path === n.path || path.startsWith(n.path + '/');
              return (
                <React.Fragment key={n.path}>
                  <Item to={n.path} label={n.label} icon={n.icon} active={active} />
                  {n.path === '/intelligence' && !c && intel.length > 0 && (
                    <div className="space-y-0.5 py-0.5">{intel.map((m) => <Item key={m.tab} sub to={`/intelligence?tab=${m.tab}`} label={m.label} icon={null} active={path === '/intelligence' && (query.get('tab') || intel[0].tab) === m.tab} />)}</div>
                  )}
                </React.Fragment>);
            })}
          </div>
          {admin.length > 0 && <>
            {c ? <div className="mx-auto my-3 h-px w-8 bg-white/10" /> : <div className="mb-1.5 mt-5 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-[#7489A8]">Platform</div>}
            <div className="space-y-0.5">{admin.map((n) => <Item key={n.path} to={n.path} label={n.label} icon={n.icon} active={path === n.path} />)}</div>
          </>}
        </div>
        <div className="relative space-y-2 border-t border-white/[0.07] p-3">
          {!c ? (
            <div className="flex items-center gap-2.5 rounded-xl bg-white/[0.05] p-2">
              <Avatar user={user} size={32} />
              <div className="min-w-0 flex-1"><div className="truncate text-[12.5px] font-semibold text-white">{user.full_name}</div><div className="truncate text-[11px] text-[#A5B6CC]">{project?.my_role_label || roleLabel(user)}</div></div>
              <button onClick={() => signOut()} aria-label="Sign out" title="Sign out" className="grid h-8 w-8 place-items-center rounded-lg text-[#A5B6CC] hover:bg-white/10 hover:text-white"><LuLogOut className="h-4 w-4" /></button>
            </div>
          ) : <button onClick={() => navigate('/settings')} data-tip={user.full_name} aria-label="Profile" className="mx-auto block rounded-full"><Avatar user={user} size={32} ring /></button>}
          {!isMobile && <button onClick={toggleSidebar} aria-label={c ? 'Expand sidebar' : 'Collapse sidebar'} data-tip={c ? 'Expand' : undefined}
            className={cn('fv-nav-item flex h-8 w-full items-center gap-2 rounded-lg text-[12px] font-medium text-[#8FA3BF] transition hover:bg-white/[0.07] hover:text-white', c ? 'justify-center' : 'px-3')}>
            {c ? <LuChevronsRight className="h-4 w-4" /> : <><LuChevronsLeft className="h-4 w-4" />Collapse</>}
          </button>}
        </div>
      </nav>
    );
  };
  return (
    <>
      <div className="sticky top-0 z-50 hidden h-dvh shrink-0 lg:block">{content(false)}</div>
      {tip && collapsedPref && <div role="tooltip" className="fv-tip pointer-events-none fixed z-[120] -translate-y-1/2 whitespace-nowrap rounded-lg bg-[#0E2039] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-[0_10px_30px_-10px_rgba(0,0,0,.5)]" style={{ top: tip.y, left: tip.x }}>{tip.text}</div>}
      {mobileOpen && <div className="fixed inset-0 z-[80] lg:hidden"><div className="absolute inset-0 bg-[#0E2039]/55 backdrop-blur-sm animate-fade-in" onClick={onClose} /><div className="absolute left-0 top-0 h-full animate-slide-in">{content(true)}</div></div>}
    </>
  );
}

function WorkspaceSwitch() {
  const { w, items, loading } = useWorkspaces();
  return (
    <Popover align="start" className="w-[320px] p-1.5" trigger={({ toggle, ref, open }) => (
      <button ref={ref} onClick={toggle} aria-label="Workspace" aria-expanded={open} className={cn('flex h-9 min-w-0 max-w-[230px] items-center gap-2 rounded-lg px-2 text-left transition hover:bg-surface-2', open && 'bg-surface-2')}>
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-[var(--fv-accent-soft)] text-indigo"><LuGlobe className="h-3.5 w-3.5" /></span>
        <span className="min-w-0"><span className="block text-[10px] font-semibold uppercase leading-none tracking-[.12em] text-faint">Workspace</span><span className="mt-0.5 block truncate text-[13px] font-semibold leading-tight text-fg">{loading ? 'Loading…' : w?.name || 'Choose a workspace'}</span></span>
        <LuChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
      </button>)}>
      {(close) => <>
        <div className="px-2 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[.14em] text-muted">Switch workspace</div>
        <div className="max-h-[300px] overflow-y-auto">
          {!items.length && <p className="px-2 py-3 text-[12.5px] text-muted">No workspaces yet.</p>}
          {items.map((x) => (
            <button key={x.id} onClick={() => { close(); if (x.id !== w?.id) { setActive(x.id); } }} className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2', x.id === w?.id && 'bg-indigo/[0.06]')}>
              <LuGlobe className={cn('h-4 w-4 shrink-0', x.id === w?.id ? 'text-indigo' : 'text-muted')} />
              <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium text-fg">{x.name}</span><span className="block truncate text-[11px] text-muted">{x.study_region || x.coverage?.districts.join(', ') || x.coverage?.states.join(', ') || 'Workspace'}</span></span>
              {x.id === w?.id && <LuCheck className="h-4 w-4 text-indigo" />}
            </button>))}
        </div>
        <MenuSep />
        <MenuItem icon={LuPlus} onClick={() => { close(); navigate('/workspaces?new=1'); }}>New workspace</MenuItem>
      </>}
    </Popover>
  );
}

function ProjectSwitch() {
  const { w, project, projects } = useActiveProject();
  if (!w) return null;
  const CI = project ? CAT_ICONS[project.category] || LuBriefcase : LuBriefcase;
  return (
    <Popover align="start" className="w-[340px] p-1.5" trigger={({ toggle, ref, open }) => (
      <button ref={ref} onClick={toggle} aria-label="Project" aria-expanded={open} className={cn('flex h-9 min-w-0 max-w-[260px] items-center gap-2 rounded-lg px-2 text-left transition hover:bg-surface-2', open && 'bg-surface-2')}>
        <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-md', project ? 'bg-indigo text-white' : 'bg-surface-2 text-muted ring-1 ring-line')}><CI className="h-3.5 w-3.5" /></span>
        <span className="min-w-0"><span className="block text-[10px] font-semibold uppercase leading-none tracking-[.12em] text-faint">Project</span><span className="mt-0.5 block truncate text-[13px] font-semibold leading-tight text-fg">{project?.name || 'No project selected'}</span></span>
        <LuChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" />
      </button>)}>
      {(close) => <>
        <div className="px-2 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[.14em] text-muted">Projects in {w.name}</div>
        <div className="max-h-[320px] overflow-y-auto">
          {!projects.length && <p className="px-2 py-3 text-[12.5px] text-muted">No projects in this workspace yet.</p>}
          {projects.map((p) => { const I = CAT_ICONS[p.category] || LuBriefcase; return (
            <button key={p.id} onClick={() => { close(); if (p.id !== project?.id) selectProject(w.id, p.id); }} className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2', p.id === project?.id && 'bg-indigo/[0.06]', p.status === 'archived' && 'opacity-60')}>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--fv-accent-soft)] text-indigo"><I className="h-3.5 w-3.5" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium text-fg">{p.name}</span><span className="block truncate text-[11px] text-muted">{p.category_label}{p.status === 'archived' ? ' · archived' : ''}</span></span>
              {p.id === project?.id && <LuCheck className="h-4 w-4 text-indigo" />}
            </button>); })}
        </div>
        <MenuSep />
        <MenuItem icon={LuPlus} onClick={() => { close(); navigate('/projects?new=1'); }}>New project</MenuItem>
        <MenuItem icon={LuBriefcase} onClick={() => { close(); navigate('/projects'); }}>Manage projects</MenuItem>
      </>}
    </Popover>
  );
}

function JobPulse() {
  const pid = plat.use((s) => s.projectId);
  const q = useQuery<{ items: any[] }>(pid ? `pjobs:${pid}:pulse` : null, () => api(`/projects/${pid}/jobs`), { staleMs: 3000, refetchMs: 5000 });
  const runs = useQuery<{ items: any[] }>(pid ? `plat:runs:${pid}:pulse` : null, () => api(`/projects/${pid}/agent-runs`), { staleMs: 3000, refetchMs: 7000 });
  const running = (q.data?.items || []).filter((j) => j.status === 'running' || j.status === 'queued');
  const agentBusy = (runs.data?.items || []).filter((r) => r.status === 'running' || r.status === 'queued').length;
  const sig = `${running.map((j) => j.id).join(',')}|${agentBusy}|${(runs.data?.items || []).map((r) => r.status).join(',')}`;
  const prev = React.useRef(sig);
  useEffect(() => {   // when a job or agent run finishes, refresh every view of this project
    if (prev.current !== sig) { invalidate('plat:'); invalidate('geo:'); invalidate('pjobs:'); }
    prev.current = sig;
  }, [sig]);
  if (!pid) return null;
  const waiting = (runs.data?.items || []).filter((r) => r.status === 'waiting_approval').length;
  const agentRunning = (runs.data?.items || []).some((r) => r.status === 'running' || r.status === 'queued');
  const latest = (q.data?.items || [])[0];
  return (
    <div className="hidden items-center gap-1.5 md:flex">
      {waiting > 0 && <button onClick={() => navigate('/agents')} className="flex h-8 items-center gap-1.5 rounded-full bg-warning/12 px-3 text-[12px] font-semibold text-[#9A6A16] ring-1 ring-warning/30"><LuShieldCheck className="h-3.5 w-3.5" />{waiting} approval{waiting > 1 ? 's' : ''} waiting</button>}
      <button onClick={() => navigate(agentRunning ? '/agents' : '/processing')} title="Processing activity in this project"
        className={cn('flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ring-1 transition', running.length || agentRunning ? 'bg-[var(--fv-accent-soft)] text-indigo ring-indigo/20' : 'text-muted ring-line hover:bg-surface-2')}>
        {running.length || agentRunning ? <LuLoader className="h-3.5 w-3.5 animate-spin" /> : latest?.status === 'succeeded' ? <LuCircleCheck className="h-3.5 w-3.5 text-success" /> : <LuActivity className="h-3.5 w-3.5" />}
        {running.length ? `${running[0].label || running[0].kind} · ${Math.round(running[0].progress)}%` : agentRunning ? 'Agents working' : latest ? 'Idle' : 'No jobs yet'}
      </button>
    </div>
  );
}

export function PlatformShell({ children, bleed }: { children: React.ReactNode; bleed?: boolean }) {
  useProjectSync();
  const [palette, setPalette] = useState(false);
  const [mobile, setMobile] = useState(false);
  const { path } = useLocation();
  const nav = findPNav(path);
  useHotkey(useCallback((e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k', []), useCallback((e) => { e.preventDefault(); setPalette((p) => !p); }, []));
  useEffect(() => { document.getElementById('main')?.scrollTo({ top: 0 }); }, [path]);
  return (
    <div className="fv-platform flex h-dvh overflow-hidden bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[200] focus:rounded-md focus:bg-indigo focus:px-3 focus:py-1.5 focus:text-white">Skip to content</a>
      <Sidebar mobileOpen={mobile} onClose={() => setMobile(false)} />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <header className="fv-topbar relative z-40 flex h-[58px] shrink-0 items-center gap-1 border-b border-line bg-surface/85 px-2 backdrop-blur sm:px-4">
          <button className="grid h-9 w-9 place-items-center rounded-lg text-fg-2 hover:bg-surface-2 lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><LuMenu className="h-5 w-5" /></button>
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-0.5">
            <WorkspaceSwitch />
            <LuChevronRight className="h-3.5 w-3.5 shrink-0 text-faint" />
            <ProjectSwitch />
            {nav && <><LuChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-faint md:block" /><span className="hidden truncate px-1.5 text-[13px] font-semibold text-fg md:block">{nav.label}</span></>}
          </nav>
          <div className="flex-1" />
          <JobPulse />
          <button onClick={() => setPalette(true)} className="mx-1 hidden h-8 w-[200px] items-center gap-2 rounded-full border border-line bg-surface px-3 text-[12.5px] text-faint transition hover:border-indigo/40 hover:text-muted xl:flex" aria-label="Search">
            <LuSearch className="h-3.5 w-3.5" /><span className="flex-1 truncate text-left">Search…</span><span className="flex items-center gap-0.5"><Kbd><LuCommand className="h-2.5 w-2.5" /></Kbd><Kbd>K</Kbd></span>
          </button>
          <Notifications />
          <ThemeSettings />
          <div className="mx-1 h-6 w-px bg-line" />
          <ProfileMenu />
        </header>
        <main id="main" className={cn('relative min-w-0 flex-1', bleed ? 'overflow-hidden' : 'overflow-y-auto px-3 py-6 sm:px-6 lg:px-8')}>
          {bleed ? children : <div key={path} className="fv-page mx-auto max-w-[1400px] pb-24">{children}</div>}
        </main>
        <WorkflowWidget />
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}
