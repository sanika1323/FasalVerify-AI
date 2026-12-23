// Studio: the guided product experience. Shared shell, journey stepper, motion helpers and the shared vocabulary
// (crop colours, verification categories) used by every studio screen.
import React, { useEffect, useState } from 'react';
import { LuChevronDown, LuCompass, LuFolderOpen, LuGlobe, LuLogOut, LuPlay, LuRotateCcw, LuSettings2, LuSlidersHorizontal } from 'react-icons/lu';
import { api, cn, navigate, useLocation, useQuery } from '../lib/core';
import { app, signOut } from '../lib/app';
import { MenuItem, MenuLabel, MenuSep, Popover } from '../components/ui';
import { earth, setActive } from '../earth/data';
import { selectProject, useActiveProject, useProjectSync, useWorkspaces } from '../platform/store';

// ------------------------------------------------------------------------------------------------ vocabulary
/** One colour per crop, everywhere in the product. Matched by name, so "Tur (Pigeon pea)" and "tur" agree. */
export const CROP_COLORS: [RegExp, string][] = [
  [/fallow|not sown|harvest|bare/i, '#9AA3AD'], [/cotton/i, '#2F6FD0'], [/tur|pigeon/i, '#E8833A'], [/gram|chana|chickpea/i, '#8E5CC7'],
  [/orange|citrus|mandarin|orchard/i, '#3FA55B'], [/soy/i, '#B9A52E'], [/wheat/i, '#C9A227'], [/sugar/i, '#2BA59A'], [/jowar|sorghum/i, '#B55D7A'],
];
const EXTRA = ['#0E8A9A', '#B4572E', '#5B6B7F', '#A07D2E', '#6D5BD0'];
export function cropColor(name: string, all: string[] = []) {
  const hit = CROP_COLORS.find(([re]) => re.test(name || ''));
  if (hit) return hit[1];
  const i = Math.max(0, all.indexOf(name));
  return EXTRA[i % EXTRA.length];
}
/** Verification categories as the product names them. "Insufficient evidence" = a parcel with no declaration to compare. */
export const VERDICT: Record<string, { label: string; color: string; hint: string }> = {
  match: { label: 'Consistent', color: '#1F8A5B', hint: 'The estimate agrees with the declaration.' },
  discrepancy: { label: 'Potential discrepancy', color: '#C8434F', hint: 'The estimate and the declaration differ. A person should review it.' },
  inconclusive: { label: 'Inconclusive', color: '#C98A1B', hint: 'Low model confidence or a mixed crop: the evidence does not decide.' },
  no_record: { label: 'Insufficient evidence', color: '#7B8794', hint: 'No declaration exists for this parcel, so nothing is compared.' },
  not_assessable: { label: 'Not assessable', color: '#B4BCC6', hint: 'Too small, too cloudy or outside the imagery.' },
};

// ------------------------------------------------------------------------------------------------ motion
export const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Words that rise in one after another. */
export function Words({ text, delay = 0, step = 70, className }: { text: string; delay?: number; step?: number; className?: string }) {
  return <span className={className} aria-label={text}>{text.split(' ').map((w, i) => <React.Fragment key={i}><span aria-hidden className="st-word" style={{ animationDelay: `${delay + i * step}ms` }}>{w}</span>{' '}</React.Fragment>)}</span>;
}
/** Counts up to a number. */
export function Count({ to, decimals = 0, ms = 1100, suffix = '' }: { to: number | null | undefined; decimals?: number; ms?: number; suffix?: string }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (to === null || to === undefined || !Number.isFinite(to)) return;
    if (reducedMotion()) { setV(to); return; }
    const t0 = performance.now(); let raf = 0;
    const tick = (t: number) => { const u = Math.min(1, (t - t0) / ms); setV(to * (1 - (1 - u) ** 3)); if (u < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [to]);
  if (to === null || to === undefined || !Number.isFinite(to)) return <>—</>;
  return <span className="st-num">{v.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</span>;
}

// ------------------------------------------------------------------------------------------------ context
export type RunJob = { id: string; status: string; progress: number; stages: { key: string; label: string; status: string; detail?: string | null }[]; summary: any; error?: string | null; created_at: string; finished_at?: string | null; warnings?: string[]; logs?: any[] };
export function useLatestRun(pid: string | null, live = false) {
  return useQuery<{ job: RunJob | null }>(pid ? `st:run:${pid}` : null, () => api(`/projects/${pid}/run-model/latest`), { staleMs: 1500, refetchMs: live ? 1500 : 0 });
}
export const introSeen = () => { try { return localStorage.getItem(`fv.intro.${app.get().user?.id}`) === '1'; } catch { return true; } };
export const markIntroSeen = () => { try { localStorage.setItem(`fv.intro.${app.get().user?.id}`, '1'); } catch { /* ignore */ } };

// ------------------------------------------------------------------------------------------------ shell
export const STEPS: { path: string; label: string }[] = [
  { path: '/earth', label: 'Workspace' }, { path: '/project', label: 'Project' }, { path: '/upload', label: 'Data' },
  { path: '/run', label: 'Run model' }, { path: '/results', label: 'Results' }, { path: '/report', label: 'Report' },
];

export function StudioShell({ children, bleed }: { children: React.ReactNode; bleed?: boolean }) {
  useProjectSync();
  const { path } = useLocation();
  const { w, project, projects } = useActiveProject();
  const { items: workspaces } = useWorkspaces();
  const run = useLatestRun(project?.id || null);
  const user = app.use((s) => s.user);
  const hasRun = run.data?.job?.status === 'succeeded';
  const done: Record<string, boolean> = { '/earth': !!w, '/project': !!project, '/upload': !!project && (project.counts?.datasets || 0) > 0, '/run': hasRun, '/results': hasRun, '/report': (project?.counts?.reports || 0) > 0 };
  return (
    <div className="st flex h-screen flex-col overflow-hidden">
      <header className="relative z-30 flex h-[60px] shrink-0 items-center gap-3 border-b border-[var(--st-line)] bg-white/85 px-4 backdrop-blur-xl">
        <button onClick={() => navigate('/start')} className="flex items-center gap-2.5 pr-2" aria-label="FasalVerify AI home">
          <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-[var(--st-ink)] text-white"><LuCompass className="h-[18px] w-[18px]" /></span>
          <span className="hidden text-[15px] font-semibold tracking-[-0.01em] text-[var(--st-ink)] lg:block">FasalVerify <span className="text-[var(--st-accent)]">AI</span></span>
        </button>
        <span className="h-6 w-px bg-[var(--st-line)]" />
        <Popover align="start" trigger={({ toggle, ref }) => (
          <button ref={ref} onClick={toggle} className="flex min-w-0 max-w-[340px] items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-black/[.03]">
            <span className="min-w-0"><span className="block text-[11px] font-medium text-[var(--st-muted)]">{w ? 'Workspace · project' : 'No workspace yet'}</span>
              <span className="block truncate text-[13.5px] font-semibold text-[var(--st-ink)]">{w ? `${w.name}${project ? ' · ' + project.name : ''}` : 'Choose a place on the Earth'}</span></span>
            <LuChevronDown className="h-4 w-4 shrink-0 text-[var(--st-muted)]" />
          </button>)}>
          {(close) => <div className="w-[300px] p-1" onClick={close}>
            <MenuLabel>Workspaces</MenuLabel>
            {workspaces.map((x) => <MenuItem key={x.id} icon={LuGlobe} active={x.id === w?.id} onClick={() => { setActive(x.id); navigate('/earth'); }}>{x.name}</MenuItem>)}
            <MenuItem icon={LuGlobe} onClick={() => navigate('/earth?new=1')}>New workspace on the Earth…</MenuItem>
            {w && <><MenuSep /><MenuLabel>Projects in {w.name}</MenuLabel>
              {projects.map((p) => <MenuItem key={p.id} icon={LuFolderOpen} active={p.id === project?.id} onClick={() => { selectProject(w.id, p.id); navigate('/results'); }}>{p.name}</MenuItem>)}
              <MenuItem icon={LuFolderOpen} onClick={() => navigate('/project?new=1')}>New project…</MenuItem></>}
          </div>}
        </Popover>
        <nav aria-label="Journey" className="mx-auto hidden items-center gap-1 rounded-xl bg-[#EEF2F6] p-1 md:flex">
          {STEPS.map((s, i) => (
            <button key={s.path} className="st-step" aria-current={path === s.path ? 'step' : undefined} data-done={done[s.path] && path !== s.path ? '1' : '0'} onClick={() => navigate(s.path)}>
              <span className="dot">{done[s.path] && path !== s.path ? '✓' : i + 1}</span><span className="hidden xl:inline">{s.label}</span>
            </button>))}
        </nav>
        <Popover trigger={({ toggle, ref }) => (
          <button ref={ref} onClick={toggle} className="st-btn st-btn-quiet h-9 px-3" aria-label="Advanced tools and account"><LuSlidersHorizontal className="h-4 w-4" /><span className="hidden lg:inline">Advanced</span></button>)}>
          {(close) => <div className="w-[260px] p-1" onClick={close}>
            <MenuLabel>Analyst tools</MenuLabel>
            <MenuItem onClick={() => navigate('/overview')}>Project overview</MenuItem>
            <MenuItem onClick={() => navigate('/data')}>Data inventory and roles</MenuItem>
            <MenuItem onClick={() => navigate('/processing')}>Processing pipelines</MenuItem>
            <MenuItem onClick={() => navigate('/models')}>AI Model Studio (train, approve)</MenuItem>
            <MenuItem onClick={() => navigate('/agents')}>Agentic AI runs</MenuItem>
            <MenuItem onClick={() => navigate('/map')}>Full GIS workspace</MenuItem>
            <MenuSep />
            <MenuItem icon={LuPlay} onClick={() => navigate('/welcome')}>Replay introduction</MenuItem>
            <MenuItem icon={LuSettings2} onClick={() => navigate('/settings')}>Settings</MenuItem>
            <MenuItem icon={LuLogOut} onClick={() => signOut()}>Sign out {user ? `(${user.full_name.split(' ')[0]})` : ''}</MenuItem>
          </div>}
        </Popover>
      </header>
      <main className={cn('relative min-h-0 flex-1', bleed ? 'overflow-hidden' : 'overflow-y-auto')}>{children}</main>
    </div>
  );
}

/** Centred page frame for the non-map studio screens. */
export function Page({ eyebrow, title, lede, children, actions, wide }: { eyebrow?: string; title: string; lede?: React.ReactNode; children: React.ReactNode; actions?: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn('mx-auto w-full px-6 pb-16 pt-10', wide ? 'max-w-[1280px]' : 'max-w-[1080px]')}>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {eyebrow && <div className="st-eyebrow st-in">{eyebrow}</div>}
          <h1 className="st-in mt-2 text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--st-ink)]" style={{ animationDelay: '60ms' }}>{title}</h1>
          {lede && <p className="st-in mt-2 max-w-[640px] text-[16px] leading-relaxed text-[var(--st-muted)]" style={{ animationDelay: '120ms' }}>{lede}</p>}
        </div>
        {actions && <div className="st-in flex items-center gap-2" style={{ animationDelay: '160ms' }}>{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body?: React.ReactNode; action?: React.ReactNode }) {
  return <div className="st-panel st-in grid place-items-center px-6 py-16 text-center"><div className="max-w-[440px]"><h3 className="text-[18px] font-semibold text-[var(--st-ink)]">{title}</h3>{body && <p className="mt-2 text-[14.5px] leading-relaxed text-[var(--st-muted)]">{body}</p>}{action && <div className="mt-5 flex justify-center gap-2">{action}</div>}</div></div>;
}

/** Where should a returning person land? Results when a run exists, else the next unfinished step. */
export function StartRouter() {
  const { w, project, loading } = useActiveProject();
  useProjectSync();
  const run = useLatestRun(project?.id || null);
  const wsList = earth.use((s) => s.activeId);
  useEffect(() => {
    if (!introSeen()) { navigate('/welcome', { replace: true }); return; }
    if (loading) return;
    if (!w) { navigate('/earth', { replace: true }); return; }
    if (!project) { navigate('/project?new=1', { replace: true }); return; }
    if (run.data === undefined) return;
    navigate(run.data?.job?.status === 'succeeded' ? '/results' : (project.counts?.datasets || 0) > 0 ? '/run' : '/upload', { replace: true });
  }, [w?.id, project?.id, loading, run.data, wsList]);
  return <div className="st grid h-screen place-items-center"><span className="h-6 w-6 rounded-full border-2 border-[var(--st-line-2)] border-t-[var(--st-accent)] st-spin" /></div>;
}
export { LuRotateCcw };
