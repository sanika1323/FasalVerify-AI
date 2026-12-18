import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { LuArrowRight, LuClock } from 'react-icons/lu';
import { navigate, onUnauthenticated, useLocation } from './lib/core';
import { app, boot, useCan } from './lib/app';
import { ALL_NAV, findNav } from './lib/nav';
import { useT } from './lib/i18n';
import { AppShell } from './shell/AppShell';
import { Badge, Button, ConfirmHost, EmptyState, PageHeader, Spinner, Toaster } from './components/ui';
import { AcceptInvitePage, ForgotPage, LoginPage, ResetPage, SignupPage } from './pages/Auth';
import EarthExplorer from './earth/EarthExplorer';
import { AuditPage, DataSourcesPage, RolesPage, SettingsPage, SystemHealthPage, UsersPage } from './pages/Admin';

const PUBLIC = ['/login', '/signup', '/forgot-password', '/reset-password', '/accept-invite'];

const PAGES: Record<string, React.ComponentType> = {
  '/admin/users': UsersPage, '/admin/roles': RolesPage,
  '/admin/data-sources': DataSourcesPage, '/admin/audit': AuditPage, '/admin/system-health': SystemHealthPage, '/settings': SettingsPage,
};

function Planned({ path }: { path: string }) {
  const nav = findNav(path);
  const t = useT();
  const can = useCan();
  const ready = ALL_NAV.filter((n) => n.built && can(n.perm) && n.path !== '/settings').slice(0, 4);
  if (!nav) return <EmptyState title="Page not found" description="This address does not exist." action={<Button onClick={() => navigate('/earth')}>Open Earth Explorer</Button>} />;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={nav.section ? t(nav.section) : undefined} title={t(nav.label)} description={nav.description} actions={<Badge tone="violet"><LuClock className="h-3 w-3" />Planned · Phase {nav.phase}</Badge>} />
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="rounded-lg border border-dashed border-line-strong bg-surface/40 p-8">
          <div className="text-[11px] font-semibold uppercase tracking-[.12em] text-violet">Not yet built</div>
          <h2 className="mt-2 text-[18px] font-semibold">This module arrives in Phase {nav.phase}.</h2>
          <p className="mt-2 max-w-xl text-[13px] text-muted">The Phase 1 foundation (authentication, access control, application shell, widget dashboard, administration and governance) is in place. This module is part of the implementation plan and will be built on the same data model and APIs. Nothing on this page is simulated.</p>
          <ol className="mt-5 space-y-2 text-[12.5px]">
            {[[1, 'Foundation: auth, RBAC, shell, dashboard engine, admin'], [2, 'Geospatial: MapLibre GIS, satellite monitoring, Cesium globe'], [3, 'Intelligence: ingestion, feature extraction, ML pipeline'], [4, 'Verification: case workspace, field app with offline sync'], [5, 'Agentic AI: FasalAgent orchestration and approvals'], [6, 'Governance & production: model registry, reporting, deployment']].map(([p, l]) => (
              <li key={p as number} className="flex items-center gap-2.5"><span className={`grid h-5 w-5 place-items-center rounded-full text-[10.5px] font-semibold ${p === 1 ? 'bg-success text-white' : p === nav.phase ? 'bg-violet text-white' : 'bg-surface-2 text-faint'}`}>{p}</span><span className={p === nav.phase ? 'text-fg' : 'text-muted'}>{l as string}</span>{p === 1 && <Badge tone="success">Delivered</Badge>}</li>))}
          </ol>
        </div>
        <div className="rounded-lg bg-surface p-5 hairline">
          <div className="text-[13px] font-semibold">Available now</div>
          <div className="mt-3 space-y-1.5">{ready.map((n) => <button key={n.path} onClick={() => navigate(n.path)} className="group flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-surface-2"><n.icon className="h-4 w-4 text-indigo-2" /><span className="flex-1 text-[13px]">{t(n.label)}</span><LuArrowRight className="h-3.5 w-3.5 text-faint group-hover:text-fg" /></button>)}</div>
        </div>
      </div>
    </div>
  );
}

function Forbidden() {
  return <EmptyState title="You don't have access to this page" description="Your role does not include the permission this page needs. Contact your platform administrator if you believe this is wrong." action={<Button onClick={() => navigate('/earth')}>Back to Earth Explorer</Button>} />;
}

function App() {
  const booted = app.use((s) => s.booted);
  const user = app.use((s) => s.user);
  const { path } = useLocation();
  const can = useCan();
  useEffect(() => onUnauthenticated(() => { if (app.get().user) { app.set({ user: null, sessionNotice: 'Your session expired. Please sign in again.' }); navigate('/login', { replace: true }); } }), []);
  useEffect(() => {
    if (!booted) return;
    if (!user && !PUBLIC.includes(path)) navigate('/login', { replace: true });
    else if (user && ['/', '/login', '/signup', '/onboarding', '/dashboard'].includes(path)) navigate('/earth', { replace: true });
  }, [booted, user, path]);
  if (!booted) return <div className="grid h-screen place-items-center text-muted"><Spinner className="h-5 w-5" /></div>;
  if (path === '/signup') return <SignupPage />;
  if (path === '/forgot-password') return <ForgotPage />;
  if (path === '/reset-password') return <ResetPage />;
  if (path === '/accept-invite') return <AcceptInvitePage />;
  if (!user) return <LoginPage />;
  if (path === '/earth') return <EarthExplorer />;
  const nav = findNav(path);
  const Page = PAGES[path];
  let content: React.ReactNode;
  if (nav && !can(nav.perm)) content = <Forbidden />;
  else if (Page) content = <Page />;
  else content = <Planned path={path} />;
  return <AppShell>{content}</AppShell>;
}

createRoot(document.getElementById('root')!).render(<><App /><Toaster /><ConfirmHost /></>);
boot();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
