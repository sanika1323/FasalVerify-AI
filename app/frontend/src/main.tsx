import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { LuArrowRight, LuClock } from 'react-icons/lu';
import { navigate, onUnauthenticated, useLocation } from './lib/core';
import { app, boot, useCan } from './lib/app';
import { findNav } from './lib/nav';
import { useT } from './lib/i18n';
import { AppShell } from './shell/AppShell';
import { Button, ConfirmHost, EmptyState, PageHeader, Spinner, Toaster } from './components/ui';
import { AcceptInvitePage, ForgotPage, LoginPage, ResetPage, SignupPage } from './pages/Auth';
import EarthExplorer from './earth/EarthExplorer';
import Welcome, { introSeen } from './studio/Intro';
import { PlatformShell } from './platform/Shell';
import OverviewPage from './platform/pages/Overview';
import ProjectsPage from './platform/pages/Projects';
import DataPage from './platform/pages/Data';
import MapPage from './platform/pages/MapPage';
import ProcessingPage from './platform/pages/Processing';
import ModelsPage from './platform/pages/Models';
import IntelligencePage from './platform/pages/Intelligence';
import AgentsPage from './platform/pages/Agents';
import ReportsPage from './platform/pages/Reports';
import { findPNav } from './platform/nav';
import { MyWorkspacesPage, WorkspaceHubPage } from './pages/Workspaces';
import { AuditPage, DataSourcesPage, RolesPage, SettingsPage, SystemHealthPage, UsersPage } from './pages/Admin';

const PUBLIC = ['/login', '/signup', '/forgot-password', '/reset-password', '/accept-invite'];

const PAGES: Record<string, React.ComponentType> = {
  '/overview': OverviewPage, '/projects': ProjectsPage, '/data': DataPage, '/processing': ProcessingPage, '/models': ModelsPage,
  '/intelligence': IntelligencePage, '/agents': AgentsPage, '/reports': ReportsPage,
  '/workspace-hub': WorkspaceHubPage, '/workspaces': MyWorkspacesPage,
  '/admin/users': UsersPage, '/admin/roles': RolesPage,
  '/admin/data-sources': DataSourcesPage, '/admin/audit': AuditPage, '/admin/system-health': SystemHealthPage, '/settings': SettingsPage,
};

function Planned({ path }: { path: string }) {
  const nav = findNav(path);
  const t = useT();
  if (!nav) return <EmptyState title="Page not found" description="This address does not exist." action={<Button onClick={() => navigate('/overview')}>Go to overview</Button>} />;
  const Icon = nav.icon;
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface p-8 shadow-[var(--shadow-card)] sm:p-10">
        <div className="fv-soon-grid absolute inset-0 opacity-70" aria-hidden />
        <div className="relative flex flex-col items-start gap-6 md:flex-row md:items-center">
          <div className="relative grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-3xl bg-gradient-to-br from-indigo/15 via-cyan/10 to-violet/15 ring-1 ring-indigo/20">
            <div className="fv-scan" aria-hidden /><Icon className="relative h-10 w-10 text-indigo" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><span className="text-[11.5px] font-semibold uppercase tracking-[.14em] text-muted">{t(nav.section)}</span><span className="inline-flex items-center gap-1 rounded-full bg-violet/12 px-2 py-0.5 text-[11px] font-semibold text-violet ring-1 ring-violet/25"><LuClock className="h-3 w-3" />Coming soon</span></div>
            <h1 className="mt-1.5 text-[28px] font-bold tracking-[-0.025em] text-fg">{t(nav.label)}</h1>
            <p className="mt-1.5 max-w-2xl text-[14px] leading-relaxed text-muted">{nav.description} This module is not built yet, so there is nothing to use on this page — no sample or simulated data is shown.</p>
          </div>
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
          <h2 className="text-[14.5px] font-semibold text-fg">What this module will do</h2>
          <ul className="mt-3 space-y-2.5">{(nav.plan || []).map((p, i) => <li key={i} className="flex items-start gap-3 text-[13px] text-fg-2"><span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-indigo/10 text-[10.5px] font-bold text-indigo">{i + 1}</span>{p}</li>)}</ul>
        </section>
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]">
          <h2 className="text-[14.5px] font-semibold text-fg">Available now</h2>
          <div className="mt-2 space-y-1">{[['/map', 'GIS Workspace'], ['/workspace-hub', 'Workspace Hub'], ['/workspaces', 'My Workspaces'], ['/earth', 'Earth Explorer']].map(([p, l]) => { const n = findNav(p)!; return <button key={p} onClick={() => navigate(p)} className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition hover:bg-surface-2"><n.icon className="h-4 w-4 text-indigo" /><span className="flex-1 text-[13px] font-medium text-fg-2">{l}</span><LuArrowRight className="h-3.5 w-3.5 text-faint transition group-hover:translate-x-0.5 group-hover:text-indigo" /></button>; })}</div>
        </section>
      </div>
    </div>
  );
}

function Forbidden() {
  return <EmptyState title="You don't have access to this page" description="Your role does not include the permission this page needs. Contact your platform administrator if you believe this is wrong." action={<Button onClick={() => navigate('/overview')}>Back to overview</Button>} />;
}

function App() {
  const booted = app.use((s) => s.booted);
  const user = app.use((s) => s.user);
  const { path } = useLocation();
  const can = useCan();
  useEffect(() => { const off = onUnauthenticated(() => { if (app.get().user) { app.set({ user: null, sessionNotice: 'Your session expired. Please sign in again.' }); navigate('/login', { replace: true }); } }); return () => { off(); }; }, []);
  useEffect(() => {
    if (!booted) return;
    if (!user && !PUBLIC.includes(path)) navigate('/login', { replace: true });
    else if (user && ['/', '/login', '/signup', '/onboarding', '/dashboard'].includes(path)) navigate(introSeen() ? '/overview' : '/welcome', { replace: true });
  }, [booted, user, path]);
  if (!booted) return <div className="grid h-screen place-items-center text-muted"><Spinner className="h-5 w-5" /></div>;
  if (path === '/signup') return <SignupPage />;
  if (path === '/forgot-password') return <ForgotPage />;
  if (path === '/reset-password') return <ResetPage />;
  if (path === '/accept-invite') return <AcceptInvitePage />;
  if (!user) return <LoginPage />;
  if (path === '/map') return <PlatformShell bleed><MapPage /></PlatformShell>;
  if (path === '/welcome' && user) return <Welcome />;
  if (path === '/earth') return <PlatformShell bleed><EarthExplorer /></PlatformShell>;
  const nav = findNav(path);
  const pnav = findPNav(path);
  const Page = PAGES[path];
  let content: React.ReactNode;
  if ((nav && !can(nav.perm)) || (pnav?.perm && !can(pnav.perm))) content = <Forbidden />;
  else if (Page) content = <Page />;
  else content = <Planned path={path} />;
  return <PlatformShell>{content}</PlatformShell>;
}

createRoot(document.getElementById('root')!).render(<><App /><Toaster /><ConfirmHost /></>);
boot();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
