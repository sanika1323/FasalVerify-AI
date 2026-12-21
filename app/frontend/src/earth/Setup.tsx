import React, { useEffect, useRef, useState } from 'react';
import { LuArrowLeft, LuCircleCheck, LuFilePen, LuMapPinned, LuShieldAlert } from 'react-icons/lu';
import { api, navigate, useQuery } from '../lib/core';
import { Spinner, toast, toastError } from '../components/ui';
import { Area, getArea, geoMessage, refreshWorkspaces, Workspace } from './data';
import { Btn, Glass } from './parts';
import { GeoPicker } from './Wizard';

/** Step 2 of creating a workspace: choose its geography on the globe, then make it active. */
export function SetupPanel({ id, initialAreaId, onPreview, onDone }: {
  id: string; initialAreaId?: string | null; onPreview: (a: Area) => void; onDone: (w: Workspace | null) => void;
}) {
  const q = useQuery<Workspace>(`ws:detail:${id}`, () => api(`/workspaces/${encodeURIComponent(id)}`), { staleMs: 0 });
  const w = q.data;
  const [areas, setAreas] = useState<Area[] | null>(null);
  const [busy, setBusy] = useState<null | 'finish' | 'later'>(null);
  const [err, setErr] = useState<string | null>(null);
  const seeded = useRef(false);

  useEffect(() => {
    if (!w || seeded.current) return;
    seeded.current = true;
    const start = [...w.geographies];
    setAreas(start);
    if (initialAreaId && !start.some((a) => a.id === initialAreaId)) {
      getArea(initialAreaId).then((a) => { setAreas((cur) => (w.scope_mode === 'single' ? [a] : [...(cur || []), a])); onPreview(a); }).catch(() => {});
    } else if (start[0]) getArea(start[0].id).then(onPreview).catch(() => {});
  }, [w?.id]);

  async function apply(): Promise<void> {
    if (!w || !areas) return;
    const before = new Set(w.geographies.map((a) => a.id));
    const after = new Set(areas.map((a) => a.id));
    for (const a of w.geographies) if (!after.has(a.id)) await api(`/workspaces/${w.id}/geographies/${encodeURIComponent(a.id)}`, { method: 'DELETE' });
    for (const a of areas) if (!before.has(a.id)) await api(`/workspaces/${w.id}/geographies`, { method: 'POST', body: { area_id: a.id } });
  }

  async function finish(kind: 'finish' | 'later') {
    if (busy || !w || !areas) return;
    if (kind === 'finish' && !areas.length) { setErr('Choose at least one area to finish the workspace.'); return; }
    setBusy(kind); setErr(null);
    try {
      await apply();
      if (kind === 'later') {
        await refreshWorkspaces();
        toast('success', 'Draft saved', `Continue “${w.name}” from My Workspaces whenever you're ready.`);
        navigate('/workspaces');
        return;
      }
      const done = await api<Workspace>(`/workspaces/${w.id}/activate`, { method: 'POST' });
      await refreshWorkspaces();
      onDone(done);
    } catch (e: any) {
      setErr(geoMessage(e));
      q.refetch(); seeded.current = false;                // re-read what was saved so the list matches the server
      setBusy(null);
    }
  }

  if (q.loading || (w && !areas)) return <Glass className="fv-panel-in grid place-items-center p-10"><Spinner className="h-5 w-5" /></Glass>;
  if (q.error || !w) return (
    <Glass className="fv-panel-in p-6">
      <div className="text-[18px] font-bold text-hud">Workspace not found</div>
      <p className="mt-1 text-[14px] text-hud/70">{(q.error as any)?.message || 'It may have been deleted, or you are no longer a member.'}</p>
      <Btn tone="outline" className="mt-4" onClick={() => navigate('/workspaces')}><LuArrowLeft className="h-4 w-4" />My Workspaces</Btn>
    </Glass>);
  if (w.status !== 'draft') return (
    <Glass className="fv-panel-in p-6">
      <LuCircleCheck className="h-7 w-7 text-success" />
      <div className="mt-3 text-[18px] font-bold text-hud">“{w.name}” is already set up</div>
      <p className="mt-1 text-[14px] text-hud/70">Change its areas from the workspace's Manage panel.</p>
      <Btn tone="primary" className="mt-4" onClick={() => onDone(w)}>Open workspace</Btn>
    </Glass>);
  if (!w.can_manage) return (
    <Glass className="fv-panel-in p-6">
      <LuShieldAlert className="h-7 w-7 text-gold" />
      <div className="mt-3 text-[18px] font-bold text-hud">Only the owner or an admin can choose the geography</div>
      <p className="mt-1 text-[14px] text-hud/70">Ask the workspace owner to finish setting up “{w.name}”.</p>
      <Btn tone="outline" className="mt-4" onClick={() => navigate('/workspaces')}><LuArrowLeft className="h-4 w-4" />My Workspaces</Btn>
    </Glass>);

  return (
    <Glass className="fv-panel-in flex h-full flex-col overflow-hidden">
      <div className="border-b border-hud/10 px-5 pb-4 pt-5">
        <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[.14em] text-violet"><LuMapPinned className="h-4 w-4" />Step 2 of 2 · Geography</div>
        <h2 className="mt-1 truncate text-[22px] font-bold tracking-[-0.02em] text-hud" title={w.name}>{w.name}</h2>
        <p className="mt-0.5 text-[13.5px] text-hud/65">{w.scope_mode === 'single' ? 'Choose the one area this workspace covers.' : 'Choose every area this workspace covers.'} Boundaries come from OpenStreetMap.</p>
        <div className="mt-3 flex gap-1.5"><span className="h-1.5 flex-1 rounded-full bg-indigo" /><span className="h-1.5 flex-1 rounded-full bg-gradient-to-r from-indigo to-cyan" /></div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <GeoPicker mode={w.scope_mode} areas={areas!} setAreas={(a) => { setAreas(a); setErr(null); }} onPreview={onPreview} />
      </div>
      <div className="space-y-2 border-t border-hud/10 px-5 py-4">
        {err && <p className="rounded-xl border border-critical/30 bg-critical/10 px-3.5 py-2.5 text-[13.5px] text-critical">{err}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Btn tone="ghost" onClick={() => navigate('/workspaces')} disabled={!!busy}><LuArrowLeft className="h-4 w-4" />Back</Btn>
          <div className="flex-1" />
          <Btn tone="outline" onClick={() => finish('later')} loading={busy === 'later'} disabled={!!busy}><LuFilePen className="h-4 w-4" />Save draft</Btn>
          <Btn tone="primary" onClick={() => finish('finish')} loading={busy === 'finish'} disabled={!!busy || !areas!.length}><LuCircleCheck className="h-4 w-4" />Finish workspace</Btn>
        </div>
      </div>
    </Glass>
  );
}
