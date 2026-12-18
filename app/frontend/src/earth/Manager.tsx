import React, { useEffect, useState } from 'react';
import { LuX, LuTrash2, LuPlus, LuCopy, LuArchive, LuArchiveRestore, LuCrosshair, LuMapPinned } from 'react-icons/lu';
import { api, cn, fetchQuery, fmtDate, timeAgo, useQuery } from '../lib/core';
import { confirmDialog, Spinner, toast, toastError } from '../components/ui';
import { Area, GeoConfig, Member, refreshWorkspaces, Workspace } from './data';
import { Btn, Glass, inputCls, Label, LevelTag, PlaceSearch } from './parts';
import { ICONS, seasonPeriod } from './Wizard';

type Tab = 'overview' | 'geography' | 'members' | 'activity';

export function Manager({ id, onClose, onFly, onChanged, onDeleted, onOpen }: {
  id: string; onClose: () => void; onFly: (a: Area) => void; onChanged: (w: Workspace) => void; onDeleted: () => void; onOpen: (w: Workspace) => void;
}) {
  const key = `ws:detail:${id}`;
  const q = useQuery<Workspace>(key, () => api(`/workspaces/${id}`), { staleMs: 0 });
  const cfg = useQuery<GeoConfig>('geo:config', () => api('/geo/config'), { staleMs: 3600_000 });
  const [tab, setTab] = useState<Tab>('overview');
  const w = q.data;
  const reload = async () => { const n = await fetchQuery(key, () => api(`/workspaces/${id}`)); await refreshWorkspaces(); onChanged(n); return n; };
  const act = async (fn: () => Promise<any>, msg?: string) => { try { await fn(); if (msg) toast('success', msg); return await reload(); } catch (e) { toastError(e); } };
  const Icon = (w?.icon && ICONS[w.icon]) || ICONS.sprout;

  return (
    <Glass className="fv-panel-in flex h-full flex-col">
      <div className="border-b border-white/10 px-6 pb-3 pt-5">
        <div className="flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#6558F5] to-[#37C9E8] text-white"><Icon className="h-5 w-5" /></div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[21px] font-bold tracking-[-0.02em] text-white">{w?.name || 'Workspace'}</h2>
            {w && <p className="text-[13.5px] text-white/60">{w.my_role_label}{w.status === 'archived' ? ' · Archived' : ''} · {w.member_count} {w.member_count === 1 ? 'member' : 'members'}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white"><LuX className="h-5 w-5" /></button>
        </div>
        <div className="mt-4 flex gap-1" role="tablist">
          {(['overview', 'geography', 'members', 'activity'] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cn('rounded-lg px-3 py-1.5 text-[14px] font-semibold capitalize transition', tab === t ? 'bg-white/12 text-white' : 'text-white/60 hover:text-white')}>{t}</button>))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {!w ? <div className="flex items-center gap-2 text-[14px] text-white/65"><Spinner className="h-4 w-4" />Loading…</div>
          : tab === 'overview' ? <Overview w={w} cfg={cfg.data} onSave={(body) => act(() => api(`/workspaces/${id}`, { method: 'PATCH', body }), 'Workspace updated')} />
          : tab === 'geography' ? <Geography w={w} onFly={onFly}
              onAdd={(areaId) => act(() => api(`/workspaces/${id}/geographies`, { method: 'POST', body: { area_id: areaId } }), 'Area added')}
              onRemove={(areaId) => act(() => api(`/workspaces/${id}/geographies/${encodeURIComponent(areaId)}`, { method: 'DELETE' }), 'Area removed')}
              onMode={(m) => act(() => api(`/workspaces/${id}`, { method: 'PATCH', body: { scope_mode: m } }))} />
          : tab === 'members' ? <Members w={w} cfg={cfg.data} reload={reload} />
          : <Activity id={id} />}
      </div>
      {w && (
        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 px-6 py-4">
          {w.status === 'active' && w.can_edit_map && <Btn tone="outline" className="h-9" onClick={async () => { try { const n = await api<Workspace>(`/workspaces/${id}/duplicate`, { method: 'POST' }); await refreshWorkspaces(); toast('success', 'Configuration copied', n.name); onOpen(n); } catch (e) { toastError(e); } }}><LuCopy className="h-4 w-4" />Duplicate</Btn>}
          {w.can_manage && (w.status === 'active'
            ? <Btn tone="outline" className="h-9" onClick={async () => { if (await confirmDialog('Archive this workspace?', 'It disappears from your list but nothing is deleted. You can restore it at any time.', 'Archive')) act(() => api(`/workspaces/${id}/archive`, { method: 'POST' }), 'Workspace archived'); }}><LuArchive className="h-4 w-4" />Archive</Btn>
            : <Btn tone="outline" className="h-9" onClick={() => act(() => api(`/workspaces/${id}/restore`, { method: 'POST' }), 'Workspace restored')}><LuArchiveRestore className="h-4 w-4" />Restore</Btn>)}
          {w.is_owner && w.status === 'archived' && <Btn tone="danger" className="ml-auto h-9" onClick={async () => {
            if (!(await confirmDialog(`Delete “${w.name}” permanently?`, 'The workspace, its areas and memberships are removed. The audit trail keeps a record. This cannot be undone.', 'Delete permanently', true))) return;
            try { await api(`/workspaces/${id}`, { method: 'DELETE' }); await refreshWorkspaces(); toast('success', 'Workspace deleted'); onDeleted(); } catch (e) { toastError(e); }
          }}><LuTrash2 className="h-4 w-4" />Delete</Btn>}
        </div>)}
    </Glass>
  );
}

function Overview({ w, cfg, onSave }: { w: Workspace; cfg?: GeoConfig; onSave: (b: any) => void }) {
  const [f, setF] = useState({ name: w.name, description: w.description || '', purpose: w.purpose || '', season_kind: w.season_kind || '', season_year: w.season_year || new Date().getFullYear(), period_start: w.period_start || '', period_end: w.period_end || '' });
  useEffect(() => setF({ name: w.name, description: w.description || '', purpose: w.purpose || '', season_kind: w.season_kind || '', season_year: w.season_year || new Date().getFullYear(), period_start: w.period_start || '', period_end: w.period_end || '' }), [w.id, w.updated_at]);
  const ro = !w.can_manage;
  const season = (kind: string, year = f.season_year) => { const [s, e] = seasonPeriod(kind, year); setF({ ...f, season_kind: kind, season_year: year, ...(kind && kind !== 'custom' ? { period_start: s, period_end: e } : {}) }); };
  return (
    <div className="space-y-4">
      {ro && <p className="rounded-xl bg-white/[0.05] px-3.5 py-2.5 text-[14px] text-white/70">Your role can view this workspace but not change its settings.</p>}
      <div><Label htmlFor="on">Name</Label><input id="on" disabled={ro} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} className={inputCls} /></div>
      <div><Label htmlFor="od">Description</Label><textarea id="od" disabled={ro} rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={600} className={cn(inputCls, 'h-auto py-2.5')} /></div>
      <div><Label htmlFor="op">Purpose</Label><input id="op" disabled={ro} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} maxLength={200} className={inputCls} /></div>
      <div className="grid grid-cols-2 gap-3">
        <div><Label htmlFor="os">Season</Label><select id="os" disabled={ro} value={f.season_kind} onChange={(e) => season(e.target.value)} className={inputCls}>
          <option value="" className="bg-[#0B1029]">Not set</option>{(cfg?.seasons || []).map((s) => <option key={s.id} value={s.id} className="bg-[#0B1029]">{s.name}</option>)}</select></div>
        <div><Label htmlFor="oy">Year</Label><input id="oy" disabled={ro || !f.season_kind} type="number" min={2000} max={2100} value={f.season_year} onChange={(e) => season(f.season_kind, Number(e.target.value))} className={inputCls} /></div>
        <div><Label htmlFor="o1">Monitoring starts</Label><input id="o1" disabled={ro} type="date" value={f.period_start} onChange={(e) => setF({ ...f, period_start: e.target.value })} className={cn(inputCls, '[color-scheme:dark]')} /></div>
        <div><Label htmlFor="o2">Monitoring ends</Label><input id="o2" disabled={ro} type="date" value={f.period_end} onChange={(e) => setF({ ...f, period_end: e.target.value })} className={cn(inputCls, '[color-scheme:dark]')} /></div>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-[14px]">
        <div><dt className="text-white/55">Created</dt><dd className="text-white">{fmtDate(w.created_at, true)}</dd></div>
        <div><dt className="text-white/55">Last updated</dt><dd className="text-white">{timeAgo(w.updated_at)}</dd></div>
      </dl>
      {!ro && <Btn tone="primary" disabled={f.name.trim().length < 2} onClick={() => onSave({
        name: f.name.trim(), description: f.description, purpose: f.purpose, season_kind: f.season_kind || null, season_year: f.season_kind ? f.season_year : null,
        period_start: f.period_start || null, period_end: f.period_end || null })}>Save changes</Btn>}
    </div>
  );
}

function Geography({ w, onFly, onAdd, onRemove, onMode }: { w: Workspace; onFly: (a: Area) => void; onAdd: (id: string) => void; onRemove: (id: string) => void; onMode: (m: 'single' | 'multi') => void }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[15px] font-semibold text-white">{w.scope_mode === 'single' ? 'Single region' : 'Multi-region'}</span>
        {w.can_manage && <Btn tone="ghost" className="h-9 text-[13.5px]" onClick={() => onMode(w.scope_mode === 'single' ? 'multi' : 'single')}>Switch to {w.scope_mode === 'single' ? 'multi-region' : 'single region'}</Btn>}
      </div>
      <div className="space-y-2">{w.geographies.map((a) => (
        <div key={a.id} className="flex items-center gap-3 rounded-xl bg-white/[0.05] px-3.5 py-3">
          <LuMapPinned className="h-5 w-5 shrink-0 text-[#F2C76E]" />
          <div className="min-w-0 flex-1"><div className="truncate text-[15px] font-semibold text-white">{a.name}</div><div className="truncate text-[13px] text-white/60">{[a.level_label, ...a.parents.map((p) => p.name).reverse()].join(' · ')}</div></div>
          <button onClick={() => onFly(a)} aria-label={`Fly to ${a.name}`} className="rounded-lg p-2 text-white/65 hover:bg-white/10 hover:text-white"><LuCrosshair className="h-4 w-4" /></button>
          {w.can_manage && w.geographies.length > 1 && <button onClick={() => onRemove(a.id)} aria-label={`Remove ${a.name}`} className="rounded-lg p-2 text-white/55 hover:bg-white/10 hover:text-[#FFB4AA]"><LuTrash2 className="h-4 w-4" /></button>}
        </div>))}</div>
      {w.can_manage && (w.scope_mode === 'multi' || !w.geographies.length) && (
        <div><Label hint="Search an administrative area to add it.">Add an area</Label>
          <PlaceSearch compact onPick={(p) => (p.level === 'coordinate' ? toast('warning', 'Choose an administrative area', 'Coordinates have no boundary.') : onAdd(p.id))} /></div>)}
    </div>
  );
}

function Members({ w, cfg, reload }: { w: Workspace; cfg?: GeoConfig; reload: () => Promise<any> }) {
  const roles = (cfg?.roles || []).filter((r) => r.id !== 'owner');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('gis_analyst');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<any>) => { setBusy(true); try { await fn(); await reload(); } catch (e) { toastError(e); } finally { setBusy(false); } };
  const members: Member[] = w.members || [];
  return (
    <div className="space-y-4">
      <div className="space-y-2">{members.map((m) => (
        <div key={m.user_id} className="flex items-center gap-3 rounded-xl bg-white/[0.05] px-3.5 py-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-full bg-white/12 text-[13px] font-semibold text-white">{m.full_name.split(' ').map((s) => s[0]).slice(0, 2).join('')}</div>
          <div className="min-w-0 flex-1"><div className="truncate text-[15px] font-semibold text-white">{m.full_name}</div><div className="truncate text-[13px] text-white/60">{m.email}</div></div>
          {w.can_manage && m.role !== 'owner'
            ? <select aria-label={`Role of ${m.full_name}`} value={m.role} disabled={busy} onChange={(e) => run(() => api(`/workspaces/${w.id}/members/${m.user_id}`, { method: 'PATCH', body: { role: e.target.value } }))} className={cn(inputCls, 'h-9 w-48 text-[14px]')}>
                {roles.map((r) => <option key={r.id} value={r.id} className="bg-[#0B1029]">{r.name}</option>)}</select>
            : <LevelTag>{m.role_label}</LevelTag>}
          {w.can_manage && m.role !== 'owner' && <button aria-label={`Remove ${m.full_name}`} disabled={busy} onClick={async () => { if (await confirmDialog(`Remove ${m.full_name}?`, 'They lose access to this workspace immediately.', 'Remove', true)) run(() => api(`/workspaces/${w.id}/members/${m.user_id}`, { method: 'DELETE' })); }} className="rounded-lg p-2 text-white/55 hover:bg-white/10 hover:text-[#FFB4AA]"><LuTrash2 className="h-4 w-4" /></button>}
        </div>))}</div>
      {w.can_manage && (
        <div><Label hint="The person needs an active FasalVerify AI account.">Add a member</Label>
          <div className="flex gap-2">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@example.com" aria-label="Email" className={cn(inputCls, 'flex-1')} />
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role" className={cn(inputCls, 'w-44')}>{roles.filter((r) => r.id !== 'admin' || w.is_owner).map((r) => <option key={r.id} value={r.id} className="bg-[#0B1029]">{r.name}</option>)}</select>
          </div>
          <Btn tone="primary" className="mt-2" loading={busy} disabled={!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())} onClick={() => run(async () => { await api(`/workspaces/${w.id}/members`, { method: 'POST', body: { email: email.trim(), role } }); setEmail(''); toast('success', 'Member added'); })}><LuPlus className="h-4 w-4" />Add member</Btn>
        </div>)}
    </div>
  );
}

function Activity({ id }: { id: string }) {
  const q = useQuery<{ items: any[] }>(`ws:activity:${id}`, () => api(`/workspaces/${id}/activity`), { staleMs: 0 });
  const label = (a: string) => a.replace('workspace.', '').replace(/_/g, ' ');
  if (!q.data) return <div className="flex items-center gap-2 text-[14px] text-white/65"><Spinner className="h-4 w-4" />Loading…</div>;
  if (!q.data.items.length) return <p className="text-[14px] text-white/60">No activity yet.</p>;
  return (
    <ol className="space-y-2">{q.data.items.map((a, i) => (
      <li key={i} className="flex items-start gap-3 rounded-xl bg-white/[0.04] px-3.5 py-2.5">
        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#8B7CFF]" />
        <div className="min-w-0 flex-1"><div className="text-[14.5px] capitalize text-white">{label(a.action)}{a.detail?.name ? <span className="normal-case text-white/70"> · {a.detail.name}</span> : null}{a.detail?.email ? <span className="normal-case text-white/70"> · {a.detail.email}</span> : null}</div>
          <div className="text-[13px] text-white/55">{a.actor_email} · {timeAgo(a.ts)}</div></div>
      </li>))}</ol>
  );
}
