import React, { useEffect, useMemo, useState } from 'react';
import {
  LuUserPlus, LuSearch, LuShieldCheck, LuLock, LuLockOpen, LuUserX, LuUserCheck, LuCopy, LuMail, LuPlus, LuTrash2, LuKeyRound, LuHash, LuCircleCheck,
  LuTriangleAlert, LuDatabase, LuServer, LuActivity, LuClock, LuPlay, LuSmartphone, LuLogOut, LuMoon, LuSun, LuMonitor, LuFingerprint, LuRefreshCw, LuChevronLeft, LuChevronRight,
} from 'react-icons/lu';
import { api, cn, fetchQuery, fmtDate, fmtInt, invalidate, setQuery, timeAgo, titleCase, useDebounced, useLocation, useQuery } from '../lib/core';
import { app, applyReducedMotion, setLang, setSeason, setTheme, useCan } from '../lib/app';
import { Badge, Button, Card, Checkbox, confirmDialog, DemoBadge, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Select, Skeleton, Switch, Tabs, toast, toastError } from '../components/ui';
import { useGeography } from '../dashboard/DashboardPage';

// ------------------------------------------------------------------ shared
export function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  return <div className="flex items-center justify-between px-1 py-2 text-[12px] text-muted"><span className="tabular">{fmtInt(total)} records</span>
    <div className="flex items-center gap-1"><Button size="icon-sm" variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><LuChevronLeft className="h-4 w-4" /></Button><span className="tabular">Page {page} of {pages}</span><Button size="icon-sm" variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><LuChevronRight className="h-4 w-4" /></Button></div></div>;
}

function UserStatus({ u }: { u: any }) {
  if (u.locked) return <Badge tone="critical"><LuLock className="h-3 w-3" />Locked</Badge>;
  return { active: <Badge tone="success"><LuCircleCheck className="h-3 w-3" />Active</Badge>, invited: <Badge tone="cyan"><LuMail className="h-3 w-3" />Invited</Badge>, deactivated: <Badge><LuUserX className="h-3 w-3" />Deactivated</Badge> }[u.status as string] || <Badge>{u.status}</Badge>;
}

type J = { level: string; code: string };
function JurisdictionEditor({ value, onChange }: { value: J[]; onChange: (v: J[]) => void }) {
  const g = useGeography().data;
  const [level, setLevel] = useState('state');
  const [code, setCode] = useState('');
  const opts = !g ? [] : level === 'state' ? (g.restricted ? [] : [{ code: '*', name: 'All areas' }]) : level === 'district' ? g.districts : level === 'taluka' ? g.talukas : g.villages;
  const nameOf = (j: J) => j.level === 'state' ? 'All areas' : (g?.[j.level + 's'] || []).find((x: any) => x.code === j.code)?.name || j.code;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">{value.map((j, i) => <span key={j.level + j.code} className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 text-[12px] hairline"><span className="capitalize text-muted">{j.level}</span>{nameOf(j)}<button className="text-faint hover:text-critical" aria-label="Remove" onClick={() => onChange(value.filter((_, k) => k !== i))}><LuTrash2 className="h-3 w-3" /></button></span>)}{!value.length && <span className="text-[12px] text-critical">At least one jurisdiction is required.</span>}</div>
      <div className="flex gap-1.5">
        <Select value={level} onChange={(e) => { setLevel(e.target.value); setCode(''); }} className="w-28"><option value="state">State</option><option value="district">District</option><option value="taluka">Taluka</option><option value="village">Village</option></Select>
        <Select value={code} onChange={(e) => setCode(e.target.value)} className="flex-1"><option value="">Select…</option>{opts.map((o: any) => <option key={o.code} value={o.code}>{o.name}</option>)}</Select>
        <Button disabled={!code || value.some((v) => v.level === level && v.code === code)} onClick={() => { onChange([...value, { level, code }]); setCode(''); }}><LuPlus className="h-3.5 w-3.5" />Add</Button>
      </div>
    </div>
  );
}

function RolePicker({ value, onChange, roles }: { value: string[]; onChange: (v: string[]) => void; roles: any[] }) {
  return <div className="grid gap-1.5 sm:grid-cols-2">{roles.map((r) => <label key={r.id} className={cn('flex cursor-pointer items-start gap-2 rounded-md p-2 hairline', value.includes(r.id) ? 'bg-indigo/8 ring-1 ring-indigo/40' : 'hover:bg-surface-2')}>
    <Checkbox checked={value.includes(r.id)} onChange={(c) => onChange(c ? [...value, r.id] : value.filter((x) => x !== r.id))} />
    <span><span className="block text-[12.5px] font-medium">{r.name}</span><span className="block text-[11px] text-muted">{r.description}</span></span></label>)}</div>;
}

// ------------------------------------------------------------------ users
export function UsersPage() {
  const can = useCan();
  const { query } = useLocation();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [invite, setInvite] = useState(false);
  const dq = useDebounced(q);
  const params = new URLSearchParams({ page: String(page), page_size: '20', ...(dq && { q: dq }), ...(role && { role }), ...(status && { status }) }).toString();
  const list = useQuery(`users:${params}`, () => api(`/users?${params}`));
  const roles = useQuery('roles', () => api('/roles'));
  const selected = query.get('user');
  useEffect(() => setPage(1), [dq, role, status]);
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="FasalTrust · Administration" title="User Management" description="People can sign up (read-only Explorer) or be invited. Roles decide what people can do; jurisdictions decide which areas they can see."
        actions={can('users.manage') && <Button variant="primary" onClick={() => setInvite(true)}><LuUserPlus className="h-4 w-4" />Invite user</Button>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[['Active', 'active', 'success'], ['Invited', 'invited', 'cyan'], ['Deactivated', 'deactivated', 'neutral']].map(([l, s, tone]) => (
          <button key={s} onClick={() => setStatus(status === s ? '' : s)} className={cn('rounded-lg bg-surface p-3 text-left hairline transition-colors', status === s && 'ring-1 ring-indigo/60')}>
            <div className="text-[11px] uppercase tracking-[.1em] text-muted">{l}</div><StatusCount status={s} />
          </button>))}
        <div className="rounded-lg bg-surface p-3 hairline"><div className="text-[11px] uppercase tracking-[.1em] text-muted">Roles</div><div className="mt-1 text-[20px] font-semibold tabular">{roles.data?.roles.length ?? '—'}</div></div>
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative min-w-[220px] flex-1"><LuSearch className="absolute left-2.5 top-2 h-4 w-4 text-faint" /><Input className="pl-8" placeholder="Search name, email or designation" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Select value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option>{roles.data?.roles.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option><option value="active">Active</option><option value="invited">Invited</option><option value="deactivated">Deactivated</option></Select>
        </div>
        {list.error ? <ErrorState error={list.error} onRetry={list.refetch} /> : !list.data ? <div className="space-y-2 p-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div> : !list.data.items.length ? <EmptyState title="No users match these filters" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead><tr className="text-left text-[11.5px] text-muted">{['User', 'Roles', 'Jurisdiction', 'Status', 'MFA', 'Last sign-in'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>{list.data.items.map((u: any) => (
                <tr key={u.id} onClick={() => setQuery({ user: u.id })} className={cn('cursor-pointer border-t border-line hover:bg-surface-2', selected === u.id && 'bg-indigo/[0.06]')}>
                  <td className="px-3 py-2.5"><div className="flex items-center gap-2.5"><div className="grid h-7 w-7 place-items-center rounded-full bg-surface-2 text-[10.5px] font-semibold text-fg-2 hairline">{u.full_name.split(' ').map((p: string) => p[0]).slice(0, 2).join('')}</div><div><div className="font-medium text-fg">{u.full_name}</div><div className="text-[11.5px] text-muted">{u.email}</div></div></div></td>
                  <td className="px-3"><div className="flex flex-wrap gap-1">{u.roles.map((r: any) => <Badge key={r.id} tone="indigo">{r.name}</Badge>)}</div></td>
                  <td className="px-3 text-fg-2">{u.jurisdictions.map((j: any) => j.name).join(', ')}</td>
                  <td className="px-3"><UserStatus u={u} /></td>
                  <td className="px-3">{u.mfa_enabled ? <span className="inline-flex items-center gap-1 text-success"><LuShieldCheck className="h-3.5 w-3.5" />On</span> : <span className="text-faint">Off</span>}</td>
                  <td className="px-3 text-muted">{u.last_login_at ? timeAgo(u.last_login_at) : 'Never'}</td>
                </tr>))}</tbody>
            </table>
            <div className="border-t border-line px-2"><Pager page={list.data.page} pages={list.data.pages} total={list.data.total} onPage={setPage} /></div>
          </div>)}
      </Card>
      {selected && <UserDrawer id={selected} roles={roles.data?.roles || []} onClose={() => setQuery({ user: null })} />}
      <InviteDialog open={invite} onClose={() => setInvite(false)} roles={roles.data?.roles || []} />
    </div>
  );
}

function StatusCount({ status }: { status: string }) {
  const q = useQuery(`users:count:${status}`, () => api(`/users?status=${status}&page_size=1`));
  return <div className="mt-1 text-[20px] font-semibold tabular">{q.data ? fmtInt(q.data.total) : '—'}</div>;
}

function InviteDialog({ open, onClose, roles }: { open: boolean; onClose: () => void; roles: any[] }) {
  const empty = { email: '', full_name: '', designation: '', phone: '', roles: [] as string[], jurisdictions: [] as J[] };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<any>(null);
  useEffect(() => { if (open) { setF(empty); setErrors({}); setResult(null); } }, [open]);
  async function submit() {
    const e: Record<string, string> = {};
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) e.email = 'Enter a valid email address.';
    if (f.full_name.trim().length < 2) e.full_name = 'Enter the full name.';
    if (!f.roles.length) e.roles = 'Choose at least one role.';
    if (!f.jurisdictions.length) e.jurisdictions = 'Add at least one jurisdiction.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await api('/users/invite', { method: 'POST', body: { ...f, designation: f.designation || undefined, phone: f.phone || undefined } });
      setResult(r); invalidate('users:');
    } catch (err: any) {
      if (err.details && Array.isArray(err.details)) setErrors(Object.fromEntries(err.details.map((d: any) => [d.field, d.message])));
      toastError(err, 'Invitation failed');
    } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onClose={onClose} size="lg" title="Invite a user" description="The person activates their account from a single-use link valid for 7 days."
      footer={result ? <Button variant="primary" onClick={onClose}>Done</Button> : <><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}><LuMail className="h-4 w-4" />Create invitation</Button></>}>
      {result ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-[13px] text-success"><LuCircleCheck className="h-4 w-4" />Invitation created for {f.email}.</div>
          {result.invitation_link ? <>
            <p className="text-[12.5px] text-muted">Email delivery is not configured on this deployment, so no email was sent. Share this link with the person through an official channel. It is shown only once.</p>
            <div className="flex gap-2"><Input readOnly value={result.invitation_link} className="font-mono text-[11.5px]" /><Button onClick={() => { navigator.clipboard?.writeText(result.invitation_link); toast('success', 'Link copied'); }}><LuCopy className="h-3.5 w-3.5" />Copy</Button></div>
          </> : <p className="text-[12.5px] text-muted">An invitation email has been sent.</p>}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" error={errors.email}><Input type="email" value={f.email} invalid={!!errors.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Full name" error={errors.full_name}><Input value={f.full_name} invalid={!!errors.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
          <Field label="Designation (optional)"><Input value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} /></Field>
          <Field label="Phone (optional)"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field className="sm:col-span-2" label="Roles" error={errors.roles}><RolePicker value={f.roles} onChange={(roles) => setF({ ...f, roles })} roles={roles} /></Field>
          <Field className="sm:col-span-2" label="Jurisdiction" error={errors.jurisdictions} hint="The user will only see data inside these areas."><JurisdictionEditor value={f.jurisdictions} onChange={(jurisdictions) => setF({ ...f, jurisdictions })} /></Field>
        </div>)}
    </Dialog>
  );
}

function UserDrawer({ id, roles, onClose }: { id: string; roles: any[]; onClose: () => void }) {
  const can = useCan();
  const u = useQuery(`user:${id}`, () => api(`/users/${id}`), { staleMs: 0 });
  const hist = useQuery(`user-hist:${id}`, () => api(`/users/${id}/access-history`), { staleMs: 0 });
  const [tab, setTab] = useState<'profile' | 'access' | 'activity'>('profile');
  const [draft, setDraft] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (u.data) setDraft({ full_name: u.data.full_name, designation: u.data.designation || '', phone: u.data.phone || '', roles: u.data.roles.map((r: any) => r.id), jurisdictions: u.data.jurisdictions.map((j: any) => ({ level: j.level, code: j.code })) }); }, [u.data]);
  const manage = can('users.manage');
  const refresh = () => { fetchQuery(`user:${id}`, () => api(`/users/${id}`)); fetchQuery(`user-hist:${id}`, () => api(`/users/${id}/access-history`)); invalidate('users:'); };
  async function act(path: string, msg: string, confirmText?: [string, string]) {
    if (confirmText && !(await confirmDialog(confirmText[0], confirmText[1], 'Confirm', true))) return;
    try { const r = await api(`/users/${id}/${path}`, { method: 'POST' }); refresh(); toast('success', msg); if (r?.invitation_link) { navigator.clipboard?.writeText(r.invitation_link); toast('info', 'New invitation link copied to clipboard'); } } catch (e) { toastError(e); }
  }
  async function save() {
    setBusy(true);
    try { await api(`/users/${id}`, { method: 'PATCH', body: tab === 'profile' ? { full_name: draft.full_name, designation: draft.designation, phone: draft.phone } : { roles: draft.roles, jurisdictions: draft.jurisdictions } }); refresh(); toast('success', 'User updated', 'The change is recorded in the audit trail.'); }
    catch (e) { toastError(e); } finally { setBusy(false); }
  }
  const d = u.data;
  return (
    <Drawer open onClose={onClose} width={560} title={d?.full_name || 'User'} subtitle={d && <span className="flex items-center gap-2">{d.email}<UserStatus u={d} /></span>}
      footer={manage && d && tab !== 'activity' && <><Button variant="ghost" onClick={() => u.data && setDraft(null) /* reset via effect */}>Reset</Button><Button variant="primary" loading={busy} onClick={save} disabled={!draft || (tab === 'access' && (!draft.roles.length || !draft.jurisdictions.length))}>Save changes</Button></>}>
      {!d || !draft ? <div className="space-y-2 p-5"><Skeleton className="h-8" /><Skeleton className="h-40" /></div> : (
        <div className="space-y-5 p-5">
          <Tabs value={tab} onChange={setTab} items={[{ value: 'profile', label: 'Profile' }, { value: 'access', label: 'Roles & jurisdiction' }, { value: 'activity', label: 'Access history' }]} />
          {tab === 'profile' && <div className="space-y-4">
            <Field label="Full name"><Input disabled={!manage} value={draft.full_name} onChange={(e) => setDraft({ ...draft, full_name: e.target.value })} /></Field>
            <Field label="Designation"><Input disabled={!manage} value={draft.designation} onChange={(e) => setDraft({ ...draft, designation: e.target.value })} /></Field>
            <Field label="Phone"><Input disabled={!manage} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></Field>
            <dl className="grid grid-cols-2 gap-3 rounded-md bg-bg-2 p-3 text-[12px] hairline">{[['Created', fmtDate(d.created_at)], ['Last sign-in', d.last_login_at ? fmtDate(d.last_login_at, true) : 'Never'], ['MFA', d.mfa_enabled ? 'Enabled' : 'Not enrolled'], ['Failed attempts', d.failed_logins]].map(([k, v]) => <div key={k as string}><dt className="text-muted">{k}</dt><dd className="mt-0.5 text-fg">{v as any}</dd></div>)}</dl>
            {manage && <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              {d.locked && <Button onClick={() => act('unlock', 'Account unlocked')}><LuLockOpen className="h-4 w-4" />Unlock</Button>}
              {d.status === 'invited' && <Button onClick={() => act('resend-invitation', 'New invitation issued')}><LuMail className="h-4 w-4" />Re-issue invitation</Button>}
              {d.status !== 'deactivated' ? <Button variant="danger" onClick={() => act('deactivate', 'Account deactivated', ['Deactivate this account?', 'The user is signed out everywhere immediately and cannot sign in until reactivated. Their records and audit history are kept.'])}><LuUserX className="h-4 w-4" />Deactivate</Button>
                : <Button onClick={() => act('reactivate', 'Account reactivated')}><LuUserCheck className="h-4 w-4" />Reactivate</Button>}
            </div>}
          </div>}
          {tab === 'access' && <div className="space-y-5">
            <Field label="Roles">{manage ? <RolePicker value={draft.roles} onChange={(r) => setDraft({ ...draft, roles: r })} roles={roles} /> : <div className="flex flex-wrap gap-1">{d.roles.map((r: any) => <Badge key={r.id} tone="indigo">{r.name}</Badge>)}</div>}</Field>
            <Field label="Jurisdiction" hint="Changing jurisdiction takes effect on the user's next request.">{manage ? <JurisdictionEditor value={draft.jurisdictions} onChange={(j) => setDraft({ ...draft, jurisdictions: j })} /> : <div className="text-[13px]">{d.jurisdictions.map((j: any) => j.name).join(', ')}</div>}</Field>
          </div>}
          {tab === 'activity' && (!hist.data ? <Skeleton className="h-40" /> : <div className="space-y-5">
            <section><h4 className="mb-2 text-[12px] font-semibold text-fg-2">Sign-in events</h4>{hist.data.logins.length ? <div className="space-y-1">{hist.data.logins.map((l: any, i: number) => <div key={i} className="flex items-center justify-between rounded-md bg-bg-2 px-2.5 py-1.5 text-[12px] hairline"><span className="flex items-center gap-1.5">{l.outcome === 'success' ? <LuCircleCheck className="h-3.5 w-3.5 text-success" /> : <LuTriangleAlert className="h-3.5 w-3.5 text-warning" />}{titleCase(l.outcome)}</span><span className="text-muted">{l.ip || '—'} · {fmtDate(l.created_at, true)}</span></div>)}</div> : <p className="text-[12px] text-muted">No sign-ins yet.</p>}</section>
            <section><h4 className="mb-2 text-[12px] font-semibold text-fg-2">Audited actions by or about this user</h4>{hist.data.actions.length ? <div className="space-y-1">{hist.data.actions.map((a: any, i: number) => <div key={i} className="flex items-center justify-between text-[12px]"><code className="text-fg-2">{a.action}</code><span className="text-muted">{fmtDate(a.ts, true)}</span></div>)}</div> : <p className="text-[12px] text-muted">No audited actions.</p>}</section>
          </div>)}
        </div>)}
    </Drawer>
  );
}

// ------------------------------------------------------------------ roles
export function RolesPage() {
  const can = useCan();
  const q = useQuery('roles', () => api('/roles'));
  const [draft, setDraft] = useState<Record<string, Set<string>> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (q.data) setDraft(Object.fromEntries(q.data.roles.map((r: any) => [r.id, new Set(r.permissions)]))); }, [q.data]);
  const editable = can('roles.manage');
  const PROTECTED: Record<string, string[]> = { state_admin: ['users.manage', 'roles.manage', 'audit.view'] };
  const changed = useMemo(() => !q.data || !draft ? [] : q.data.roles.filter((r: any) => { const a = new Set(r.permissions), b = draft[r.id]; return a.size !== b.size || [...a].some((x) => !b.has(x as string)); }).map((r: any) => r.id), [draft, q.data]);
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const modules = q.data ? Array.from(new Set(q.data.permissions.map((p: any) => p.module))) as string[] : [];
  async function save() {
    if (!(await confirmDialog('Apply permission changes?', `This changes access for every user holding: ${changed.map((c) => q.data.roles.find((r: any) => r.id === c).name).join(', ')}. The change is audited.`, 'Apply'))) return;
    setBusy(true);
    try { for (const rid of changed) await api(`/roles/${rid}/permissions`, { method: 'PUT', body: { permissions: [...draft![rid]] } }); await fetchQuery('roles', () => api('/roles')); toast('success', 'Permissions updated'); }
    catch (e) { toastError(e); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="FasalTrust · Administration" title="Role & Permission Management" description="Each column is a role; each row is a capability. Geography is controlled separately through user jurisdictions."
        actions={editable && <><Button variant="ghost" disabled={!changed.length} onClick={() => setDraft(Object.fromEntries(q.data.roles.map((r: any) => [r.id, new Set(r.permissions)])))}>Discard</Button><Button variant="primary" disabled={!changed.length} loading={busy} onClick={save}>Save {changed.length ? `(${changed.length} role${changed.length > 1 ? 's' : ''})` : ''}</Button></>} />
      {!editable && <div className="rounded-md bg-surface px-3 py-2 text-[12.5px] text-muted hairline"><LuLock className="mr-1.5 inline h-3.5 w-3.5" />Read-only: changing permissions requires <code>roles.manage</code>.</div>}
      {!q.data || !draft ? <Skeleton className="h-[480px]" /> : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-[12.5px]">
            <thead className="sticky top-0 bg-surface"><tr className="border-b border-line"><th className="w-[34%] px-4 py-3 text-left font-medium text-muted">Permission</th>
              {q.data.roles.map((r: any) => <th key={r.id} className="px-2 py-3 text-center align-bottom"><div className="text-[12px] font-semibold text-fg">{r.name}</div><div className="mt-0.5 text-[11px] font-normal text-muted">{r.members} member{r.members === 1 ? '' : 's'}</div>{changed.includes(r.id) && <div className="mt-1"><Badge tone="gold">Modified</Badge></div>}</th>)}</tr></thead>
            <tbody>{modules.map((m) => (
              <React.Fragment key={m}>
                <tr><td colSpan={q.data.roles.length + 1} className="bg-bg-2 px-4 py-1.5 text-[10.5px] font-semibold uppercase tracking-[.1em] text-muted">{m}</td></tr>
                {q.data.permissions.filter((p: any) => p.module === m).map((p: any) => (
                  <tr key={p.id} className="border-t border-line hover:bg-surface-2/60">
                    <td className="px-4 py-2"><div className="text-fg">{p.description}</div><code className="text-[11px] text-faint">{p.id}</code></td>
                    {q.data.roles.map((r: any) => { const locked = PROTECTED[r.id]?.includes(p.id); const on = draft[r.id].has(p.id); return (
                      <td key={r.id} className="text-center"><div className="inline-flex" title={locked ? 'Protected: removing this would leave nobody able to administer the platform' : undefined}>
                        <Checkbox checked={on} disabled={!editable || locked} onChange={(v) => setDraft((d) => { const n = { ...d! }; const s = new Set(n[r.id]); v ? s.add(p.id) : s.delete(p.id); n[r.id] = s; return n; })} /></div></td>); })}
                  </tr>))}
              </React.Fragment>))}</tbody>
          </table>
        </Card>)}
    </div>
  );
}

// ------------------------------------------------------------------ audit
export function AuditPage() {
  const [cat, setCat] = useState('');
  const [actor, setActor] = useState('');
  const [text, setText] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [verify, setVerify] = useState<any>(null);
  const da = useDebounced(actor), dt = useDebounced(text);
  const params = new URLSearchParams({ page: String(page), page_size: '30', ...(cat && { category: cat }), ...(da && { actor: da }), ...(dt && { q: dt }), ...(from && { date_from: from }), ...(to && { date_to: to }) }).toString();
  const q = useQuery(`audit:${params}`, () => api(`/audit?${params}`), { staleMs: 0 });
  useEffect(() => setPage(1), [cat, da, dt, from, to]);
  const catTone: Record<string, any> = { auth: 'cyan', user: 'indigo', role: 'violet', data: 'neutral', workspace: 'neutral', export: 'gold', case: 'warning', model: 'critical' };
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="FasalTrust · Governance" title="Audit Trail" description="Append-only and hash-chained: each record includes the hash of the one before it, so any alteration of history is detectable."
        actions={<Button onClick={async () => { try { setVerify(await api('/audit/verify')); } catch (e) { toastError(e); } }}><LuFingerprint className="h-4 w-4" />Verify chain integrity</Button>} />
      {verify && <div className={cn('flex items-center gap-2 rounded-lg px-4 py-3 text-[13px] hairline', verify.valid ? 'bg-success/8 text-success' : 'bg-critical/10 text-critical')}>{verify.valid ? <LuShieldCheck className="h-4 w-4" /> : <LuTriangleAlert className="h-4 w-4" />}{verify.valid ? `Chain intact — ${fmtInt(verify.checked)} records verified.` : `Chain broken at record ${verify.broken_at} after ${verify.checked} valid records. Treat as a security incident.`}</div>}
      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <Card className="h-fit space-y-4 p-4">
          <div><div className="mb-2 text-[11px] font-semibold uppercase tracking-[.1em] text-muted">Category</div>
            <div className="flex flex-wrap gap-1.5">{['', ...(q.data?.categories || [])].map((c) => <button key={c || 'all'} onClick={() => setCat(c)} className={cn('h-6 rounded-full px-2.5 text-[11.5px]', cat === c ? 'bg-indigo text-white' : 'bg-surface-2 text-muted hairline hover:text-fg')}>{c || 'All'}</button>)}</div></div>
          <Field label="Actor email"><Input value={actor} onChange={(e) => setActor(e.target.value)} placeholder="e.g. officer" /></Field>
          <Field label="Action, entity or detail"><Input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. user.invited" /></Field>
          <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </Card>
        <Card>
          {q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !q.data ? <div className="space-y-2 p-3">{Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-9" />)}</div> : !q.data.items.length ? <EmptyState title="No audit records match" /> : <>
            <ol className="divide-y divide-line">
              {q.data.items.map((r: any) => (
                <li key={r.id}>
                  <button onClick={() => setOpen(open === r.id ? null : r.id)} className="grid w-full grid-cols-[130px_1fr_auto] items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2 md:grid-cols-[150px_200px_1fr_auto]">
                    <span className="font-mono text-[11.5px] tabular text-muted">{new Date(r.ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                    <span className="hidden truncate text-[12.5px] text-fg-2 md:block">{r.actor_email || 'system'}</span>
                    <span className="flex min-w-0 items-center gap-2"><Badge tone={catTone[r.category] || 'neutral'}>{r.category}</Badge><code className="truncate text-[12px] text-fg">{r.action}</code></span>
                    <span className="font-mono text-[10.5px] text-faint" title={r.row_hash}><LuHash className="mr-0.5 inline h-3 w-3" />{r.row_hash.slice(0, 8)}</span>
                  </button>
                  {open === r.id && <div className="grid gap-3 bg-bg-2 px-4 py-3 text-[12px] md:grid-cols-2">
                    <dl className="space-y-1.5">{[['Record', r.id], ['Entity', `${r.entity_type || '—'} ${r.entity_id || ''}`], ['IP address', r.ip || '—'], ['Previous hash', r.prev_hash], ['This hash', r.row_hash]].map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="break-all font-mono text-[11px] text-fg-2">{v}</dd></div>)}</dl>
                    <pre className="max-h-48 overflow-auto rounded-md bg-surface p-2.5 font-mono text-[11px] text-fg-2 hairline">{JSON.stringify(r.detail, null, 2)}</pre>
                  </div>}
                </li>))}
            </ol>
            <div className="border-t border-line px-2"><Pager page={q.data.page} pages={q.data.pages} total={q.data.total} onPage={setPage} /></div>
          </>}
        </Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ system health & data sources
export function SystemHealthPage() {
  const q = useQuery('system-health', () => api('/system/health'), { staleMs: 0, refetchMs: 30000 });
  const h = q.data;
  const tile = (label: string, value: React.ReactNode, sub: React.ReactNode, ok: boolean | null, Icon: any) => (
    <Card className="p-4"><div className="flex items-center justify-between"><span className="text-[11.5px] uppercase tracking-[.1em] text-muted">{label}</span><Icon className={cn('h-4 w-4', ok === null ? 'text-gold' : ok ? 'text-success' : 'text-critical')} /></div><div className="mt-2 text-[20px] font-semibold tabular">{value}</div><div className="mt-0.5 text-[12px] text-muted">{sub}</div></Card>);
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="FasalTrust · Governance" title="System Health" description="Live status of this deployment. Refreshes every 30 seconds." actions={<Button onClick={() => q.refetch()} loading={q.fetching}><LuRefreshCw className="h-4 w-4" />Refresh</Button>} />
      {q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !h ? <div className="grid gap-3 md:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-28" />)}</div> : <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {tile('API', 'Operational', `${h.environment} environment · up ${Math.floor(h.uptime_s / 3600)}h ${Math.floor((h.uptime_s % 3600) / 60)}m`, true, LuServer)}
          {tile('Database', titleCase(h.database.dialect), `${h.database.latency_ms} ms round trip · ${h.database.migrations.length} migration(s)`, true, LuDatabase)}
          {tile('Audit chain', h.audit_chain.valid ? 'Intact' : 'Broken', `${fmtInt(h.audit_chain.checked)} records verified`, h.audit_chain.valid, LuShieldCheck)}
          {tile('Active sessions', fmtInt(h.active_sessions), 'Signed-in sessions not yet expired', true, LuActivity)}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-4 lg:col-span-2"><div className="mb-3 flex items-center justify-between"><h3 className="text-[13px] font-semibold">Records</h3></div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Object.entries(h.counts).map(([k, v]: any) => <div key={k} className="rounded-md bg-bg-2 px-3 py-2 hairline"><div className="text-[16px] font-semibold tabular">{fmtInt(v)}</div><div className="text-[11.5px] text-muted">{titleCase(k)}</div></div>)}</div></Card>
          <Card className="space-y-3 p-4"><h3 className="text-[13px] font-semibold">Background processing</h3>
            {Object.entries(h.workers).map(([k, v]: any) => <div key={k} className="flex items-center justify-between text-[12.5px]"><span className="capitalize text-fg-2">{k}</span><Badge>{titleCase(v)}</Badge></div>)}
            <div className="border-t border-line pt-3 text-[12px] text-muted">Jobs: {Object.entries(h.jobs).map(([k, v]) => `${v} ${k}`).join(' · ') || 'none'}</div>
            <p className="text-[11.5px] text-faint">Celery workers and Redis are part of the Phase 3 processing pipeline and are not running in this build.</p></Card>
        </div>
        <Card className="p-4"><h3 className="mb-2 text-[13px] font-semibold">Applied migrations</h3>{h.database.migrations.map((m: any) => <div key={m.version} className="flex justify-between text-[12.5px]"><code>{m.version}</code><span className="text-muted">{fmtDate(m.applied_at, true)}</span></div>)}</Card>
      </>}
    </div>
  );
}

export function DataSourcesPage() {
  const can = useCan();
  const q = useQuery('data-sources', () => api('/data-sources'), { staleMs: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const env: Record<string, string> = { ds_s1: 'FV_COPERNICUS_CLIENT_ID', ds_s2: 'FV_COPERNICUS_CLIENT_ID', ds_dcs: 'FV_DCS_ENDPOINT', ds_cadastral: 'FV_CADASTRAL_ENDPOINT', ds_weather: 'FV_WEATHER_ENDPOINT', ds_idp: 'FV_OIDC_ISSUER', ds_objects: 'FV_OBJECT_STORE_ENDPOINT', ds_llm: 'FV_LLM_ENDPOINT', ds_smtp: 'FV_SMTP_HOST' };
  const tone: Record<string, any> = { connected: 'success', configured: 'cyan', demo: 'gold', error: 'critical', not_configured: 'neutral' };
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="FasalTrust · Administration" title="Data Source Management" description="Every external integration with its real connection status. Government sources need a signed data-sharing agreement before they can be configured." />
      {q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !q.data ? <Skeleton className="h-96" /> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {q.data.items.map((s: any) => (
            <Card key={s.id} className="flex flex-col p-4">
              <div className="flex items-start justify-between gap-2"><div><div className="text-[11px] uppercase tracking-[.1em] text-muted">{s.kind}</div><div className="mt-0.5 text-[14px] font-semibold">{s.name}</div></div><Badge tone={tone[s.status]}>{s.status === 'demo' ? 'Sample data' : titleCase(s.status)}</Badge></div>
              <p className="mt-2 flex-1 text-[12.5px] text-muted">{s.provenance}</p>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-[11.5px]"><div><dt className="text-faint">Last success</dt><dd className="text-fg-2">{s.last_success_at ? timeAgo(s.last_success_at) : 'Never'}</dd></div><div><dt className="text-faint">Last attempt</dt><dd className="text-fg-2">{s.last_attempt_at ? timeAgo(s.last_attempt_at) : 'Never'}</dd></div></dl>
              {s.last_error && <p className="mt-2 rounded-md bg-bg-2 px-2 py-1.5 text-[11.5px] text-muted hairline">{s.last_error}</p>}
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                {env[s.id] ? <code className="text-[10.5px] text-faint">{env[s.id]}</code> : <span />}
                {can('data_sources.manage') && <Button size="sm" loading={busy === s.id} onClick={async () => { setBusy(s.id); try { const r = await api(`/data-sources/${s.id}/test`, { method: 'POST' }); toast(r.ok ? 'success' : 'warning', r.ok ? 'Source available' : 'Not connected', r.message); fetchQuery('data-sources', () => api('/data-sources')); } catch (e) { toastError(e); } finally { setBusy(null); } }}><LuPlay className="h-3.5 w-3.5" />Test connection</Button>}
              </div>
            </Card>))}
        </div>)}
    </div>
  );
}

// ------------------------------------------------------------------ settings
export function SettingsPage() {
  const user = app.use((s) => s.user)!;
  const theme = app.use((s) => s.theme);
  const lang = app.use((s) => s.lang);
  const seasons = app.use((s) => s.seasons);
  const season = app.use((s) => s.season);
  const sessions = useQuery('my-sessions', () => api('/me/sessions'), { staleMs: 0 });
  const logins = useQuery('my-logins', () => api('/me/login-history'));
  const [mfa, setMfa] = useState<any>(null);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [reduced, setReduced] = useState(!!user.preferences.reduced_motion);
  const section = (title: string, desc: string, children: React.ReactNode) => (
    <div className="grid gap-4 border-b border-line py-6 lg:grid-cols-[280px_1fr]"><div><h3 className="text-[14px] font-semibold">{title}</h3><p className="mt-1 text-[12.5px] text-muted">{desc}</p></div><div>{children}</div></div>);
  return (
    <div>
      <PageHeader eyebrow="Settings" title="Application Settings" description={`Signed in as ${user.email}`} />
      {section('Appearance', 'Light, dark, or follow your system. Saved on this device and to your account; the Earth Explorer keeps its space theme.', <div className="space-y-4">
        <div className="grid max-w-md grid-cols-3 gap-2">{([['light', LuSun, 'Light'], ['dark', LuMoon, 'Dark'], ['system', LuMonitor, 'System']] as const).map(([v, I, l]) => <button key={v} onClick={() => setTheme(v)} className={cn('flex flex-col items-center gap-2 rounded-lg py-4 text-[12.5px] hairline', theme === v ? 'bg-[var(--fv-accent-soft)] text-indigo ring-2 ring-indigo' : 'bg-surface hover:bg-surface-2')}><I className="h-5 w-5" />{l}</button>)}</div>
        <div className="flex max-w-md items-center justify-between rounded-lg bg-surface px-4 py-3 hairline"><div><div className="text-[13px]">Reduce motion</div><div className="text-[12px] text-muted">Also respects your operating-system setting</div></div><Switch checked={reduced} onChange={(v) => { setReduced(v); applyReducedMotion(v); api('/me/preferences', { method: 'PATCH', body: { reduced_motion: v } }); }} /></div>
      </div>)}
      {section('Language', 'Applies to navigation and shared labels.', <div className="flex max-w-md flex-col gap-3">
        <Field label="Language"><Select value={lang} onChange={(e) => setLang(e.target.value as any)}><option value="en">English</option><option value="mr">मराठी (Marathi)</option></Select></Field>
      </div>)}
      {section('Two-step verification', 'Protect your account with a time-based code from an authenticator app.', user.mfa_enabled ? <div className="flex items-center gap-2 text-[13px] text-success"><LuShieldCheck className="h-4 w-4" />Enabled for your account.</div> : mfa ? (
        <div className="max-w-md space-y-3">
          <p className="text-[12.5px] text-muted">Add this key to your authenticator app (Google Authenticator, Microsoft Authenticator, FreeOTP…), then enter the 6-digit code it shows.</p>
          <div className="rounded-md bg-bg-2 p-3 font-mono text-[13px] tracking-[.15em] hairline">{mfa.secret.match(/.{1,4}/g).join(' ')}</div>
          <details className="text-[11.5px] text-muted"><summary className="cursor-pointer">Show setup URI</summary><code className="mt-1 block break-all">{mfa.otpauth_uri}</code></details>
          <div className="flex gap-2"><Input inputMode="numeric" maxLength={6} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="w-36 font-mono" /><Button variant="primary" disabled={code.length !== 6} onClick={async () => { try { await api('/me/mfa/enable', { method: 'POST', body: { code } }); const s = await api('/auth/session'); app.set({ user: s.user }); setMfa(null); toast('success', 'Two-step verification enabled'); } catch (e) { toastError(e); } }}>Verify & enable</Button></div>
        </div>) : <Button onClick={async () => { try { setMfa(await api('/me/mfa/setup', { method: 'POST' })); } catch (e) { toastError(e); } }}><LuSmartphone className="h-4 w-4" />Set up authenticator app</Button>)}
      {section('Password', 'At least 12 characters with upper- and lower-case letters, a number and a symbol. Changing it signs out your other sessions.', <form className="flex max-w-md flex-col gap-3" onSubmit={async (e) => { e.preventDefault(); try { await api('/me/password', { method: 'POST', body: { current_password: pw.current, new_password: pw.next } }); setPw({ current: '', next: '' }); toast('success', 'Password changed'); fetchQuery('my-sessions', () => api('/me/sessions')); } catch (err) { toastError(err); } }}>
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
        <Field label="New password"><Input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
        <div><Button type="submit" disabled={!pw.current || pw.next.length < 12}><LuKeyRound className="h-4 w-4" />Change password</Button></div>
      </form>)}
      {section('Active sessions', 'Devices currently signed in to your account.', !sessions.data ? <Skeleton className="h-20" /> : <div className="max-w-2xl space-y-1.5">{sessions.data.items.map((s: any) => <div key={s.id} className="flex items-center justify-between rounded-md bg-surface px-3 py-2 text-[12.5px] hairline"><div className="min-w-0"><div className="truncate text-fg-2">{s.user_agent || 'Unknown device'}</div><div className="text-[11.5px] text-muted">{s.ip} · active {timeAgo(s.last_seen_at)} · expires {fmtDate(s.expires_at, true)}</div></div>{s.current ? <Badge tone="success">This device</Badge> : <Button size="sm" variant="ghost" onClick={async () => { await api(`/me/sessions/${s.id}`, { method: 'DELETE' }); fetchQuery('my-sessions', () => api('/me/sessions')); toast('success', 'Session signed out'); }}><LuLogOut className="h-3.5 w-3.5" />Sign out</Button>}</div>)}</div>)}
      {section('Sign-in history', 'Your 50 most recent sign-in attempts.', !logins.data ? <Skeleton className="h-20" /> : <div className="max-w-2xl divide-y divide-line rounded-lg bg-surface hairline">{logins.data.items.slice(0, 12).map((l: any, i: number) => <div key={i} className="flex items-center justify-between px-3 py-2 text-[12.5px]"><span className="flex items-center gap-1.5">{l.outcome === 'success' ? <LuCircleCheck className="h-3.5 w-3.5 text-success" /> : <LuTriangleAlert className="h-3.5 w-3.5 text-warning" />}{titleCase(l.outcome)}</span><span className="text-muted">{l.ip} · {fmtDate(l.created_at, true)}</span></div>)}</div>)}
    </div>
  );
}
