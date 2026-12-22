import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LuBell, LuSearch, LuSun, LuMoon, LuMonitor, LuLanguages, LuChevronsLeft, LuChevronsRight, LuLogOut, LuSettings, LuUser, LuMenu,
  LuCircleCheck, LuChevronRight, LuCommand, LuCornerDownLeft, LuMapPin, LuFolderSearch, LuUsers, LuCheck, LuX, LuArrowRight,
  LuBuilding2, LuSettings2, LuSparkles, LuWind, LuHouse,
} from 'react-icons/lu';
import { api, cn, createStore, fetchQuery, navigate, timeAgo, titleCase, useDebounced, useHotkey, useLocation, useQuery } from '../lib/core';
import { app, applyReducedMotion, savePreference, setLang, setTheme, signOut, toggleSidebar, useCan, type User } from '../lib/app';
import { NAV, findNav } from '../lib/nav';
import { useT } from '../lib/i18n';
import { Badge, Button, Kbd, MenuItem, MenuLabel, MenuSep, Popover, Spinner, Switch, Tabs, toastError } from '../components/ui';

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


// ------------------------------------------------------------------ visual effects preference
const fx = createStore({ ambient: localStorage.getItem('fv.ambient') !== '0', reduced: localStorage.getItem('fv.reducedMotion') === '1' });
export const useAmbient = () => fx.use((s) => s.ambient && !s.reduced);
function setAmbient(on: boolean) { fx.set({ ambient: on }); localStorage.setItem('fv.ambient', on ? '1' : '0'); savePreference({ ambient_effects: on }); }
function setReduced(on: boolean) { fx.set({ reduced: on }); applyReducedMotion(on); savePreference({ reduced_motion: on }); }

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase() || '?';
export const roleLabel = (u: User) => u.designation || u.roles.map((r) => r.name).join(', ') || 'Member';

export function Avatar({ user, size = 36, ring }: { user: User; size?: number; ring?: boolean }) {
  return <span className={cn('relative grid shrink-0 place-items-center rounded-full bg-[conic-gradient(from_210deg,#203F66,#4779B8,#5E6FA8,#203F66)] font-semibold text-white', ring && 'fv-avatar-ring')}
    style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials(user.full_name)}</span>;
}

// ------------------------------------------------------------------ sidebar
function NavButton({ item, active, collapsed, onGo }: { item: (typeof NAV)[number]['items'][number]; active: boolean; collapsed: boolean; onGo: () => void }) {
  const t = useT();
  const Icon = item.icon;
  return (
    <button onClick={onGo} aria-current={active ? 'page' : undefined} data-tip={collapsed ? t(item.label) : undefined}
      className={cn('fv-nav-item group relative flex w-full items-center gap-3 rounded-xl text-left text-[13.5px] font-medium transition-all duration-200',
        collapsed ? 'h-11 justify-center' : 'h-10 px-3',
        active ? 'fv-nav-active text-white' : 'text-[#C2D3C8] hover:bg-white/[0.07] hover:text-white')}>
      <Icon className={cn('relative h-[18px] w-[18px] shrink-0 transition-transform duration-200 group-hover:scale-110', active ? 'text-white' : 'text-[#93AE9E] group-hover:text-[#BFD3EC]')} />
      <span className={cn('relative flex-1 truncate transition-opacity duration-200', collapsed && 'sr-only')}>{t(item.label)}</span>
      {!collapsed && !item.built && <span className="relative rounded-full bg-white/[0.08] px-1.5 py-px text-[9.5px] font-semibold uppercase tracking-wider text-[#93AE9E]">Soon</span>}
    </button>
  );
}

function SidebarProfile({ collapsed }: { collapsed: boolean }) {
  const user = app.use((s) => s.user)!;
  if (collapsed) return (
    <div className="flex flex-col items-center gap-1.5 py-1">
      <button onClick={() => navigate('/settings')} data-tip="Your profile" aria-label="Your profile" className="fv-nav-item rounded-full"><Avatar user={user} size={34} ring /></button>
      <button onClick={() => signOut()} data-tip="Sign out" aria-label="Sign out" className="fv-nav-item grid h-9 w-9 place-items-center rounded-xl text-[#93AE9E] hover:bg-white/[0.07] hover:text-white"><LuLogOut className="h-4 w-4" /></button>
    </div>);
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3">
      <div className="flex items-center gap-3">
        <Avatar user={user} size={38} ring />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold text-white">{user.full_name}</div>
          <div className="truncate text-[11.5px] text-[#A3B9AB]">{roleLabel(user)}</div>
        </div>
      </div>
      <div className="mt-2.5 flex items-center gap-1.5 truncate rounded-lg bg-black/15 px-2 py-1.5 text-[11.5px] text-[#C2D3C8]"><LuBuilding2 className="h-3.5 w-3.5 shrink-0 text-[#BFD3EC]" /><span className="truncate">{user.organisation?.name || 'No organisation'}</span></div>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <button onClick={() => navigate('/settings')} className="flex h-8 items-center justify-center gap-1.5 rounded-lg bg-white/[0.06] text-[12px] font-medium text-[#D6E2DA] transition hover:bg-white/[0.12] hover:text-white"><LuUser className="h-3.5 w-3.5" />Profile</button>
        <button onClick={() => signOut()} className="flex h-8 items-center justify-center gap-1.5 rounded-lg bg-white/[0.06] text-[12px] font-medium text-[#D6E2DA] transition hover:bg-[#D9534F]/80 hover:text-white"><LuLogOut className="h-3.5 w-3.5" />Logout</button>
      </div>
    </div>
  );
}

function Sidebar({ mobileOpen, onClose }: { mobileOpen: boolean; onClose: () => void }) {
  const collapsedPref = app.use((s) => s.sidebarCollapsed);
  const { path } = useLocation();
  const can = useCan();
  const t = useT();
  const [tip, setTip] = useState<{ text: string; y: number; x: number } | null>(null);
  const onTip = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest('[data-tip]') as HTMLElement | null;
    if (!el) { setTip(null); return; }
    const r = el.getBoundingClientRect();
    setTip({ text: el.dataset.tip!, y: r.top + r.height / 2, x: r.right + 12 });
  };
  const sections = NAV.filter((s) => !s.hideInSidebar).map((s) => ({ ...s, items: s.items.filter((i) => can(i.perm)) })).filter((s) => s.items.length);
  const content = (isMobile: boolean) => {
    const c = collapsedPref && !isMobile;
    return (
      <nav onMouseOver={c ? onTip : undefined} onMouseLeave={() => setTip(null)} onClick={() => setTip(null)} className={cn('fv-sidebar relative flex h-full flex-col overflow-hidden text-white transition-[width] duration-300 ease-[cubic-bezier(.2,.8,.2,1)]', c ? 'w-[76px]' : 'w-[268px]')} aria-label="Main navigation">
        <div className="fv-sidebar-aurora" aria-hidden />
        <div className={cn('relative flex h-[64px] shrink-0 items-center', c ? 'justify-center' : 'justify-between px-4')}>
          <button onClick={() => { navigate('/map'); onClose(); }} className="flex items-center gap-2.5" aria-label="FasalVerify AI home">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-white shadow-[0_8px_24px_-8px_rgba(36,185,208,.6)]"><LogoMark className="h-8 w-8" /></span>
            {!c && <span className="fv-shine text-left leading-none"><span className="fv-wordmark block text-[17px] text-white">FasalVerify <span className="fv-ai">AI</span></span><span className="mt-1 block text-[9.5px] font-semibold uppercase tracking-[.24em] text-[#93AE9E]">Agri Intelligence</span></span>}
          </button>
          {isMobile && <button onClick={onClose} aria-label="Close menu" className="rounded-lg p-2 text-[#C2D3C8] hover:bg-white/10 hover:text-white"><LuX className="h-4 w-4" /></button>}
        </div>
        <div className="fv-sidebar-scroll relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3 pt-1">
          {sections.map((s, si) => (
            <div key={s.label} className="mb-4" style={{ animationDelay: `${si * 40}ms` }}>
              {c ? <div className="mx-auto mb-2 mt-1 h-px w-8 bg-white/10" /> : <div className="mb-1.5 px-3 text-[10.5px] font-bold uppercase tracking-[.16em] text-[#7C9888]">{t(s.label)}</div>}
              <div className="space-y-0.5">
                {s.items.map((i) => <NavButton key={i.path} item={i} collapsed={c} active={path === i.path || path.startsWith(i.path + '/')} onGo={() => { navigate(i.path); onClose(); }} />)}
              </div>
            </div>
          ))}
        </div>
        <div className="relative space-y-2 border-t border-white/[0.07] p-3">
          <SidebarProfile collapsed={c} />
          {!isMobile && <button onClick={toggleSidebar} aria-label={c ? 'Expand sidebar' : 'Collapse sidebar'} data-tip={c ? 'Expand' : undefined}
            className={cn('fv-nav-item flex h-9 w-full items-center gap-2 rounded-xl text-[12.5px] font-medium text-[#93AE9E] transition hover:bg-white/[0.07] hover:text-white', c ? 'justify-center' : 'px-3')}>
            {c ? <LuChevronsRight className="h-4 w-4" /> : <><LuChevronsLeft className="h-4 w-4" />Collapse sidebar</>}
          </button>}
        </div>
      </nav>
    );
  };
  return (
    <>
      <div className="sticky top-0 z-50 hidden h-dvh shrink-0 lg:block">{content(false)}</div>
      {tip && collapsedPref && <div role="tooltip" className="fv-tip pointer-events-none fixed z-[120] -translate-y-1/2 whitespace-nowrap rounded-lg bg-[#0F2B1F] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-[0_10px_30px_-10px_rgba(0,0,0,.5)]" style={{ top: tip.y, left: tip.x }}>{tip.text}</div>}
      {mobileOpen && <div className="fixed inset-0 z-[80] lg:hidden"><div className="absolute inset-0 bg-[#0F2B1F]/55 backdrop-blur-sm animate-fade-in" onClick={onClose} /><div className="absolute left-0 top-0 h-full animate-slide-in">{content(true)}</div></div>}
    </>
  );
}

// ------------------------------------------------------------------ header parts
function Breadcrumb() {
  const { path } = useLocation();
  const nav = findNav(path);
  const t = useT();
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
      <button onClick={() => navigate('/map')} className="flex items-center gap-1.5 text-muted transition hover:text-indigo"><LuHouse className="h-3.5 w-3.5" /><span className="hidden sm:inline">Home</span></button>
      <LuChevronRight className="h-3.5 w-3.5 shrink-0 text-faint" />
      {nav && nav.section !== 'Account' && nav.section !== 'Workspace' && <><span className="hidden truncate text-muted md:inline">{t(nav.section)}</span><LuChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-faint md:inline" /></>}
      <span className="truncate font-semibold text-fg">{nav ? t(nav.label) : 'Not found'}</span>
    </nav>
  );
}

function OrgContext() {
  const user = app.use((s) => s.user)!;
  if (!user.organisation?.name) return null;
  return <div className="hidden h-9 max-w-[220px] items-center gap-2 rounded-full border border-line bg-surface/70 pl-1.5 pr-3 text-[12.5px] xl:flex" title="Organisation">
    <span className="grid h-6 w-6 place-items-center rounded-full bg-gradient-to-br from-indigo/15 to-cyan/15"><LuBuilding2 className="h-3.5 w-3.5 text-indigo" /></span>
    <span className="truncate font-medium text-fg-2">{user.organisation.name}</span>
  </div>;
}

const IconBtn = React.forwardRef<HTMLButtonElement, { children: React.ReactNode; label: string; active?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>>(({ children, label, active, className, ...p }, ref) => (
  <button ref={ref} {...p} aria-label={label} title={label}
    className={cn('fv-icon-btn relative grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-fg-2 transition hover:-translate-y-px hover:border-indigo/40 hover:text-indigo', active && 'border-indigo/40 text-indigo', className)}>{children}</button>));

const ThemePreview = ({ mode }: { mode: 'light' | 'dark' | 'system' }) => {
  const L = <svg viewBox="0 0 60 40" className="h-full w-full"><rect width="60" height="40" fill="#F4F7FB" /><rect width="15" height="40" fill="#142B4A" /><rect x="19" y="5" width="37" height="5" rx="2" fill="#fff" /><rect x="19" y="14" width="17" height="11" rx="2" fill="#fff" /><rect x="39" y="14" width="17" height="11" rx="2" fill="#fff" /><rect x="19" y="29" width="25" height="3" rx="1.5" fill="#203F66" /></svg>;
  const D = <svg viewBox="0 0 60 40" className="h-full w-full"><rect width="60" height="40" fill="#14161C" /><rect width="15" height="40" fill="#0B0D12" /><rect x="19" y="5" width="37" height="5" rx="2" fill="#22252E" /><rect x="19" y="14" width="17" height="11" rx="2" fill="#22252E" /><rect x="39" y="14" width="17" height="11" rx="2" fill="#22252E" /><rect x="19" y="29" width="25" height="3" rx="1.5" fill="#6558F5" /></svg>;
  if (mode === 'light') return L;
  if (mode === 'dark') return D;
  return <div className="relative h-full w-full">{L}<div className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">{D}</div></div>;
};

export function ThemeSettings() {
  const theme = app.use((s) => s.theme);
  const lang = app.use((s) => s.lang);
  const { ambient, reduced } = fx.use((s) => s);
  return (
    <Popover className="w-[340px] p-0" trigger={({ toggle, ref, open }) => (
      <IconBtn ref={ref} onClick={toggle} label="Theme settings" active={open}><LuSettings2 className={cn('h-[17px] w-[17px] transition-transform duration-500', open && 'rotate-90')} /></IconBtn>)}>
      {(close) => <div>
        <div className="fv-pop-head relative overflow-hidden rounded-t-[inherit] px-4 pb-3 pt-4">
          <div className="relative flex items-center gap-2 text-[14px] font-semibold text-fg"><LuSparkles className="h-4 w-4 text-violet" />Appearance</div>
          <div className="relative mt-0.5 text-[12px] text-muted">Applies on this device and is saved to your account.</div>
        </div>
        <div className="space-y-4 p-4 pt-2">
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Theme">
            {([['light', LuSun, 'Light'], ['dark', LuMoon, 'Dark'], ['system', LuMonitor, 'System']] as const).map(([v, I, l]) => (
              <button key={v} role="radio" aria-checked={theme === v} onClick={() => setTheme(v)}
                className={cn('group rounded-xl p-1.5 text-left transition', theme === v ? 'bg-indigo/[0.08] ring-2 ring-indigo' : 'ring-1 ring-line hover:ring-indigo/40')}>
                <div className="h-12 overflow-hidden rounded-lg ring-1 ring-black/5 transition-transform duration-300 group-hover:scale-[1.03]"><ThemePreview mode={v} /></div>
                <div className={cn('mt-1.5 flex items-center gap-1 px-0.5 text-[12px] font-medium', theme === v ? 'text-indigo' : 'text-fg-2')}><I className="h-3.5 w-3.5" />{l}{theme === v && <LuCheck className="ml-auto h-3.5 w-3.5" />}</div>
              </button>))}
          </div>
          <div className="space-y-1 rounded-xl bg-surface-2 p-1 ring-1 ring-line">
            <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-surface">
              <LuSparkles className="h-4 w-4 text-cyan" /><span className="flex-1"><span className="block text-[13px] font-medium text-fg">Ambient effects</span><span className="block text-[11.5px] text-muted">Animated light and glow in the background</span></span>
              <Switch checked={ambient} onChange={setAmbient} label="Ambient effects" disabled={reduced} />
            </label>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-surface">
              <LuWind className="h-4 w-4 text-violet" /><span className="flex-1"><span className="block text-[13px] font-medium text-fg">Reduce motion</span><span className="block text-[11.5px] text-muted">Turns off animations and the globe spin</span></span>
              <Switch checked={reduced} onChange={setReduced} label="Reduce motion" />
            </label>
          </div>
          <div className="flex items-center gap-2"><LuLanguages className="h-4 w-4 text-muted" /><span className="flex-1 text-[13px] font-medium text-fg">Language</span>
            <div className="flex rounded-lg bg-surface-2 p-0.5 ring-1 ring-line">{([['en', 'English'], ['mr', 'मराठी']] as const).map(([v, l]) => <button key={v} onClick={() => setLang(v)} className={cn('rounded-md px-2.5 py-1 text-[12px] font-medium transition', lang === v ? 'bg-surface text-indigo shadow-[var(--shadow-card)]' : 'text-muted hover:text-fg')}>{l}</button>)}</div>
          </div>
        </div>
        <button onClick={() => { close(); navigate('/settings'); }} className="flex w-full items-center justify-between border-t border-line px-4 py-2.5 text-[12.5px] font-medium text-indigo hover:bg-surface-2">All settings<LuArrowRight className="h-3.5 w-3.5" /></button>
      </div>}
    </Popover>
  );
}

export function Notifications() {
  const q = useQuery<{ items: any[]; unread: number }>('notifications', () => api('/notifications'), { refetchMs: 60000, staleMs: 20000 });
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const t = useT();
  const items = (q.data?.items || []).filter((n) => tab === 'all' || !n.read_at);
  const mark = async (id: string, read: boolean) => { try { await api(`/notifications/${id}`, { method: 'PATCH', body: { read } }); fetchQuery('notifications', () => api('/notifications')); } catch (e) { toastError(e); } };
  const sev: Record<string, string> = { action: 'bg-indigo', warning: 'bg-gold', info: 'bg-cyan', critical: 'bg-critical' };
  return (
    <Popover className="w-[380px] p-0" trigger={({ toggle, ref }) => (
      <IconBtn ref={ref} onClick={toggle} label={`${t('Notifications')}${q.data?.unread ? `, ${q.data.unread} unread` : ''}`}>
        <LuBell className="h-[17px] w-[17px]" />{!!q.data?.unread && <span className="fv-badge-pop absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-critical px-1 text-[10px] font-bold text-white ring-2 ring-surface tabular">{q.data.unread}</span>}
      </IconBtn>)}>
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

export function ProfileMenu() {
  const user = app.use((s) => s.user)!;
  const t = useT();
  return (
    <Popover className="w-64" trigger={({ toggle, ref }) => <button ref={ref} onClick={toggle} aria-label={t('Profile')} className="rounded-full transition hover:scale-105"><Avatar user={user} size={36} ring /></button>}>
      {(close) => <>
        <div className="flex items-center gap-3 px-2 py-2"><Avatar user={user} size={40} /><div className="min-w-0"><div className="truncate text-[13.5px] font-semibold">{user.full_name}</div><div className="truncate text-[11.5px] text-muted">{user.email}</div></div></div>
        <div className="flex flex-wrap gap-1 px-2 pb-2">{user.roles.length ? user.roles.map((r) => <Badge key={r.id} tone="indigo">{r.name}</Badge>) : <span className="text-[11.5px] text-muted">Roles are set per workspace</span>}</div>
        <MenuSep />
        <MenuItem icon={LuUser} onClick={() => { close(); navigate('/settings'); }}>Profile & security</MenuItem>
        <MenuItem icon={LuSettings} onClick={() => { close(); navigate('/settings'); }}>{t('Settings')}</MenuItem>
        <MenuSep />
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
    const nav = NAV.flatMap((s) => s.items).filter((i) => can(i.perm)).map((i) => ({ id: 'n' + i.path, group: 'Go to', title: t(i.label), subtitle: i.built ? undefined : 'Coming soon', icon: i.icon, run: () => navigate(i.path) }));
    const actions: Cmd[] = [
      { id: 'a-theme', group: 'Actions', title: 'Toggle dark / light theme', icon: LuMoon, run: () => setTheme(app.get().theme === 'light' ? 'dark' : 'light') },
      { id: 'a-lang', group: 'Actions', title: app.get().lang === 'en' ? 'Switch language to मराठी' : 'Switch language to English', icon: LuLanguages, run: () => setLang(app.get().lang === 'en' ? 'mr' : 'en') },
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
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages and records — or type a command"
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
        <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-[11px] text-faint"><span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span><span className="flex items-center gap-1"><Kbd>↵</Kbd> open</span><span className="ml-auto">Results respect your role and access</span></div>
      </div>
    </div>
  );
}

export function AppShell({ children, bleed }: { children: React.ReactNode; bleed?: boolean }) {
  const [palette, setPalette] = useState(false);
  const [mobile, setMobile] = useState(false);
  const ambient = useAmbient();
  const t = useT();
  useHotkey(useCallback((e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k', []), useCallback((e) => { e.preventDefault(); setPalette((p) => !p); }, []));
  useHotkey(useCallback((e) => e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,select,[contenteditable]'), []), useCallback((e) => { e.preventDefault(); setPalette(true); }, []));
  const { path } = useLocation();
  useEffect(() => { document.getElementById('main')?.scrollTo({ top: 0 }); }, [path]);
  return (
    <div className="flex h-dvh overflow-hidden bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[200] focus:rounded-md focus:bg-indigo focus:px-3 focus:py-1.5 focus:text-white">Skip to content</a>
      <Sidebar mobileOpen={mobile} onClose={() => setMobile(false)} />
      <div className="relative flex min-w-0 flex-1 flex-col">
        {ambient && !bleed && <div className="fv-ambient" aria-hidden><span /><span /><span /></div>}
        <header className="fv-topbar relative z-40 flex h-[64px] shrink-0 items-center gap-2.5 px-3 sm:px-5">
          <button className="grid h-9 w-9 place-items-center rounded-lg text-fg-2 hover:bg-surface-2 lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><LuMenu className="h-5 w-5" /></button>
          <Breadcrumb />
          <div className="flex-1" />
          <button onClick={() => setPalette(true)} className="hidden h-9 w-[240px] items-center gap-2 rounded-full border border-line bg-surface/80 px-3.5 text-[12.5px] text-faint transition hover:border-indigo/40 hover:text-muted md:flex" aria-label={t('Search')}>
            <LuSearch className="h-3.5 w-3.5" /><span className="flex-1 truncate text-left">{t('Search')}…</span><span className="flex items-center gap-0.5"><Kbd><LuCommand className="h-2.5 w-2.5" /></Kbd><Kbd>K</Kbd></span>
          </button>
          <OrgContext />
          <Notifications />
          <ThemeSettings />
          <div className="mx-0.5 h-6 w-px bg-line" />
          <ProfileMenu />
        </header>
        <main id="main" className={cn('relative min-w-0 flex-1', bleed ? 'overflow-hidden' : 'overflow-y-auto px-3 py-6 sm:px-6 lg:px-8')}>
          {bleed ? children : <div key={path} className="fv-page mx-auto max-w-[1440px]">{children}</div>}
        </main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}
