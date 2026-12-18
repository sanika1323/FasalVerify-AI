import React from 'react';
import { LuFlaskConical as LuDemoFlask } from 'react-icons/lu';
import {
  LuArrowDownRight, LuArrowUpRight, LuCircleAlert, LuCopy, LuEllipsisVertical, LuEyeOff, LuGripVertical, LuMaximize2, LuMinimize2, LuRefreshCw,
  LuSlidersHorizontal, LuTrash2, LuChevronRight, LuSatellite, LuCloud, LuBot, LuLock, LuDatabase, LuShieldCheck, LuSquare,
} from 'react-icons/lu';
import { api, cn, fmtDate, fmtInt, fmtNum, fmtPct, navigate, timeAgo, titleCase, useElementWidth, useQuery } from '../lib/core';
import { app, cropName } from '../lib/app';
import { Badge, Button, DemoBadge, EmptyState, ErrorState, MenuItem, MenuSep, Popover, Skeleton, StatusPill, StatusShape, statusColor } from '../components/ui';
import { Columns, Donut, Funnel, HBars, Heatmap, Lines, ObservationTimeline, StackedColumns, VillageMap, Legend } from '../components/charts';
import type { LayoutItem } from './grid';

export type CatalogueItem = { type: string; title: string; category: string; description: string; w: number; h: number; min_w: number; min_h: number; config: Record<string, any>; duplicable: boolean; allowed: boolean; permission: string };
export type Filters = { season: string; district?: string; taluka?: string; village?: string };

export function filterQs(f: Filters, config?: Record<string, any>) {
  const q = new URLSearchParams();
  if (f.season) q.set('season', f.season);
  if (f.village) q.set('village', f.village); else if (f.taluka) q.set('taluka', f.taluka); else if (f.district) q.set('district', f.district);
  const cfg = { ...(config || {}) };
  delete cfg.title;
  if (Object.keys(cfg).length) q.set('config', JSON.stringify(cfg));
  return q.toString();
}

export function useWidgetData(type: string, filters: Filters, config: Record<string, any>, enabled: boolean) {
  const qs = filterQs(filters, config);
  return useQuery(enabled ? `widget:${type}:${qs}` : null, () => api(`/widgets/${type}/data?${qs}`), { staleMs: 60000 });
}

export function WidgetFrame({ item, meta, filters, editing, dragHandleProps, onAction, fullscreen }: {
  item: LayoutItem; meta?: CatalogueItem; filters: Filters; editing: boolean; dragHandleProps?: any; fullscreen?: boolean;
  onAction: (a: 'configure' | 'minimize' | 'fullscreen' | 'duplicate' | 'hide' | 'remove') => void;
}) {
  const allowed = item.allowed !== false && meta?.allowed !== false;
  const q = useWidgetData(item.type, filters, item.config, allowed && !item.minimized);
  const title = item.config.title || meta?.title || item.type;
  const [bodyRef, bodyW] = useElementWidth<HTMLDivElement>();
  const demo = q.data?.demo;
  const [secRef, secW] = useElementWidth<HTMLElement>();
  const narrow = secW > 0 && secW < 300;
  return (
    <section ref={secRef} className={cn('group/w flex h-full flex-col overflow-hidden rounded-lg bg-surface hairline shadow-[var(--shadow-card)]', editing && 'ring-1 ring-indigo/25')} aria-label={title}>
      <header {...dragHandleProps} className={cn('flex h-[38px] shrink-0 items-center gap-1.5 border-b border-line pl-2.5 pr-1.5', !editing && 'cursor-default')}>
        {editing && <LuGripVertical className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />}
        <h3 className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-fg-2" title={meta?.description}>{title}</h3>
        
        {q.updatedAt > 0 && !item.minimized && !narrow && secW > 420 && <span className="hidden text-[10.5px] text-faint xl:inline" title={`Updated ${new Date(q.updatedAt).toLocaleTimeString()}`}>{timeAgo(new Date(q.updatedAt).toISOString())}</span>}
        <div data-no-drag className="flex items-center opacity-70 transition-opacity group-hover/w:opacity-100">
          <Button variant="ghost" size="icon-xs" title="Refresh" aria-label="Refresh widget" className={narrow ? 'hidden' : undefined} disabled={!allowed || item.minimized} onClick={() => q.refetch()}><LuRefreshCw className={cn('h-3.5 w-3.5', q.fetching && 'animate-spin')} /></Button>
          {!fullscreen && !narrow && <Button variant="ghost" size="icon-xs" title={item.minimized ? 'Restore' : 'Minimise'} aria-label={item.minimized ? 'Restore widget' : 'Minimise widget'} onClick={() => onAction('minimize')}>{item.minimized ? <LuSquare className="h-3 w-3" /> : <LuMinimize2 className="h-3.5 w-3.5" />}</Button>}
          {!fullscreen && <Popover align="end" trigger={({ toggle, ref }) => <Button ref={ref} variant="ghost" size="icon-xs" aria-label="Widget menu" onClick={toggle}><LuEllipsisVertical className="h-3.5 w-3.5" /></Button>}>
            {(close) => <>
              {narrow && <MenuItem icon={LuMinimize2} onClick={() => { close(); onAction('minimize'); }}>{item.minimized ? 'Restore' : 'Minimise'}</MenuItem>}
              {narrow && <MenuItem icon={LuRefreshCw} onClick={() => { close(); q.refetch(); }} disabled={!allowed || item.minimized}>Refresh</MenuItem>}
              <MenuItem icon={LuMaximize2} onClick={() => { close(); onAction('fullscreen'); }} disabled={!allowed}>Expand to full screen</MenuItem>
              <MenuItem icon={LuSlidersHorizontal} onClick={() => { close(); onAction('configure'); }}>Configure…</MenuItem>
              {meta?.duplicable && <MenuItem icon={LuCopy} onClick={() => { close(); onAction('duplicate'); }}>Duplicate</MenuItem>}
              <MenuSep />
              <MenuItem icon={LuEyeOff} onClick={() => { close(); onAction('hide'); }}>Hide</MenuItem>
              <MenuItem icon={LuTrash2} danger onClick={() => { close(); onAction('remove'); }}>Remove</MenuItem>
            </>}
          </Popover>}
        </div>
      </header>
      {!item.minimized && (
        <div ref={bodyRef} data-no-drag className={cn('relative min-h-0 flex-1 overflow-auto p-3 transition-opacity', q.fetching && q.data && 'opacity-60')}>
          {!allowed ? <EmptyState compact icon={LuLock} title="Not available for your role" description={`Requires the “${meta?.permission || 'unknown'}” permission.`} />
            : q.error ? <ErrorState compact error={q.error} onRetry={q.refetch} />
              : !q.data ? <WidgetSkeleton kind={meta?.type?.startsWith('kpi') ? 'kpi' : 'chart'} />
                : bodyW > 0 && <WidgetBody data={q.data} width={bodyW - 24} height={(bodyRef.current?.clientHeight || 200) - 24} />}
        </div>
      )}
    </section>
  );
}

function WidgetSkeleton({ kind }: { kind: 'kpi' | 'chart' }) {
  if (kind === 'kpi') return <div className="space-y-2"><Skeleton className="h-7 w-24" /><Skeleton className="h-3 w-16" /></div>;
  return <div className="flex h-full flex-col gap-2"><Skeleton className="h-3 w-1/3" /><Skeleton className="flex-1" /></div>;
}

const Link = ({ to, children }: { to?: string; children: React.ReactNode }) => to ? <button onClick={() => navigate(to)} className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-cyan hover:underline underline-offset-4">{children}<LuChevronRight className="h-3 w-3" /></button> : null;

function Note({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return <p className="mt-2 flex gap-1.5 text-[11px] leading-snug text-muted"><LuCircleAlert className="mt-px h-3 w-3 shrink-0" />{children}</p>;
}

export function WidgetBody({ data, width, height }: { data: any; width: number; height: number }) {
  const w = Math.max(80, width), h = Math.max(80, height);
  switch (data.kind) {
    case 'kpi': {
      const up = (data.delta_pct ?? 0) >= 0;
      return (
        <button onClick={() => data.link && navigate(data.link)} className="group flex h-full w-full flex-col justify-between text-left" title={data.link ? 'Open the filtered list' : undefined}>
          <div>
            <div className="flex items-baseline gap-1.5"><span className="text-[26px] font-semibold leading-none tracking-[-0.02em] tabular text-fg">{data.format === 'pct' ? fmtNum(data.value) : fmtInt(data.value)}</span>{data.unit && <span className="text-[13px] text-muted">{data.unit}</span>}</div>
            <div className="mt-1 text-[11.5px] text-muted">{data.label}</div>
          </div>
          <div className="flex items-end justify-between gap-2">
            {data.delta_pct !== undefined ? <span className={cn('inline-flex items-center gap-0.5 text-[11px] font-medium tabular', up ? 'text-cyan' : 'text-gold')} title={`Previous season: ${fmtInt(data.previous)}`}>{up ? <LuArrowUpRight className="h-3 w-3" /> : <LuArrowDownRight className="h-3 w-3" />}{Math.abs(data.delta_pct)}% vs prev. season</span>
              : <span className="truncate text-[11px] text-faint">{data.note || ''}</span>}
            {data.link && <LuChevronRight className="h-3.5 w-3.5 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-fg" />}
          </div>
        </button>
      );
    }
    case 'map':
      return data.villages.length ? <div className="h-full"><VillageMap villages={data.villages} talukas={data.talukas} metric={data.metric} width={w} height={h} onVillage={(c) => navigate(`/geo/parcels?village=${c}`)} /></div>
        : <EmptyState compact title="No villages in view" description="Adjust the geography filter." />;
    case 'bars':
      return data.rows.length ? <HBars rows={data.rows} width={w} unit={data.unit} /> : <EmptyState compact title="No data for this selection" />;
    case 'bars_simple':
      return data.rows.length ? <Columns data={data.rows.map((r: any) => ({ label: r.label, n: r.n, color: r.color }))} flags={data.rows.map((r: any) => r.flag || 0)} width={w} height={h} unit={data.unit} max={data.max} /> : <EmptyState compact title="No acquisitions in this season" />;
    case 'bars_line':
      return data.rows.length ? <><Columns data={data.rows} width={w} height={h - 18} unit={data.unit} color="#9B8AFB" line={data.rows.map((r: any) => r.line)} lineLabel={data.line_label} /><Legend items={[{ label: 'Scenes', color: '#9B8AFB' }, { label: data.line_label, color: '#D7A94D' }]} /></> : <EmptyState compact title="No acquisitions in this season" />;
    case 'histogram':
      return <><Columns data={data.bins.map((b: any) => ({ label: b.label, n: b.n }))} width={w} height={h - (data.note ? 34 : 0)} unit={data.unit} color="#6558F5" /><Note>{data.note}</Note></>;
    case 'heatmap':
      return data.rows.length ? <Heatmap rows={data.rows} columns={data.columns} /> : <EmptyState compact title="No assessments for this selection" />;
    case 'crop_compare': {
      const rows = data.rows.map((r: any) => ({ key: r.key, label: r.label, values: data.view === 'declared' ? { Declared: r.declared } : data.view === 'estimated' ? { 'Model estimate': r.estimated } : { Declared: r.declared, 'Model estimate': r.estimated } }));
      return <><HBars rows={rows} width={w} stacked={false} /><Note>{data.note}</Note></>;
    }
    case 'donut':
      return data.slices.length ? <Donut slices={data.slices} width={w} height={h} unit={data.unit} /> : <EmptyState compact title="No data" />;
    case 'stacked':
      return data.rows.length ? <StackedColumns rows={data.rows} series={data.series} width={w} height={h} /> : <EmptyState compact title="No closed cases yet" />;
    case 'lines':
      return data.points.length ? <Lines points={data.points} series={data.series} width={w} height={h} unit={data.unit} /> : <EmptyState compact title="Not enough seasons" />;
    case 'funnel':
      return <Funnel stages={data.stages} link={data.link} />;
    case 'timeline':
      return data.items.length ? <ObservationTimeline items={data.items} start={data.start} end={data.end} width={w} height={h} /> : <EmptyState compact icon={LuSatellite} title="No acquisitions catalogued" />;
    case 'empty':
      return <EmptyState compact title={data.reason} description={data.action} action={data.link && <Link to={data.link}>Open</Link>} />;
    case 'table':
      return data.rows.length ? (
        <table className="w-full text-[12px]">
          <thead><tr>{data.columns.map(([k, l]: string[]) => <th key={k} className="sticky top-0 bg-surface pb-1.5 text-left font-medium text-muted">{l}</th>)}</tr></thead>
          <tbody>{data.rows.map((r: any, i: number) => (
            <tr key={i} onClick={() => r.link && navigate(r.link)} className={cn('border-t border-line', r.link && 'cursor-pointer hover:bg-surface-2')}>
              {data.columns.map(([k]: string[], ci: number) => <td key={k} className={cn('py-1.5 pr-2', ci > 0 && typeof r[k] === 'number' && 'tabular text-right', ci === 0 && 'text-fg')}>{typeof r[k] === 'number' ? fmtNum(r[k], Number.isInteger(r[k]) ? 0 : 1) : r[k] ?? '—'}</td>)}
            </tr>))}</tbody>
        </table>) : <EmptyState compact title="No rows" />;
    case 'stats':
      return (
        <div className="grid h-full grid-cols-2 gap-2">
          {data.items.map((s: any) => (
            <div key={s.label} className="rounded-md bg-bg-2 px-2.5 py-2 hairline">
              <div className={cn('text-[18px] font-semibold tabular', s.tone === 'critical' ? 'text-critical' : 'text-fg')}>{s.format === 'pct' ? fmtPct(s.value) : s.format === 'num' ? fmtNum(s.value, 2) : fmtInt(s.value)}</div>
              <div className="text-[11px] text-muted">{s.label}</div>
            </div>))}
          {data.link && <div className="col-span-2"><Link to={data.link}>Open</Link></div>}
        </div>);
    case 'cases':
      return data.items.length ? (
        <div className="-mx-1">
          <table className="w-full text-[12px]">
            <thead><tr className="text-left text-muted">{['Case', 'Location', 'DCS → Model', 'Conf.', 'Status'].map((c) => <th key={c} className="sticky top-0 bg-surface px-1 pb-1.5 font-medium">{c}</th>)}</tr></thead>
            <tbody>{data.items.map((c: any) => (
              <tr key={c.id} className="cursor-pointer border-t border-line hover:bg-surface-2" onClick={() => navigate(`/verification/cases?q=${c.case_ref}`)}>
                <td className="px-1 py-1.5"><span className="inline-flex items-center gap-1.5 font-mono text-[11.5px] text-fg"><StatusShape status={c.priority} size={8} />{c.case_ref}</span></td>
                <td className="px-1 truncate text-muted">{c.village}</td>
                <td className="px-1 whitespace-nowrap"><span className="text-fg-2">{cropName(c.declared_crop)}</span><span className="mx-1 text-faint">→</span><span className="text-gold">{cropName(c.predicted_crop)}</span></td>
                <td className="px-1 tabular text-muted">{c.confidence ? `${Math.round(c.confidence * 100)}%` : '—'}</td>
                <td className="px-1"><StatusPill status={c.status} /></td>
              </tr>))}</tbody>
          </table>
          <div className="mt-2 px-1"><Link to={data.link}>All cases</Link></div>
        </div>) : <EmptyState compact title="No cases" description="Nothing matches this selection." />;
    case 'list':
      return data.items.length ? (
        <div className="space-y-1">
          {data.items.map((i: any, k: number) => (
            <div key={k} className="flex items-start gap-2 rounded-md px-1.5 py-1.5 hover:bg-surface-2">
              <StatusShape status="pending_approval" />
              <div className="min-w-0 flex-1"><div className="truncate text-[12px] text-fg">{i.title}</div><div className="text-[11px] text-muted">{titleCase(i.meta)} · {timeAgo(i.time)}</div></div>
              <Badge tone="gold">{i.badge}</Badge>
            </div>))}
          <div className="flex items-center justify-between px-1.5 pt-1 text-[11.5px] text-muted"><span>{fmtInt(data.total)} pending</span></div>
        </div>) : <EmptyState compact icon={LuShieldCheck} title="Nothing awaiting approval" />;
    case 'runs':
      return (
        <div className="space-y-1.5">
          {data.llm_status !== 'connected' && <div className="flex items-center gap-1.5 rounded-md bg-gold/8 px-2 py-1.5 text-[11px] text-gold"><LuBot className="h-3.5 w-3.5" />LLM endpoint {data.llm_status.replace('_', ' ')} — runs shown are sample records.</div>}
          {data.items.map((r: any) => (
            <div key={r.id} className="flex items-center gap-2 text-[12px]">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: { succeeded: '#3FB68B', failed: '#E5675B', running: '#37C9E8', awaiting_approval: '#D7A94D' }[r.status as string] || '#8E95A2' }} />
              <span className="w-[110px] shrink-0 truncate text-fg-2">{r.agent}</span>
              <span className="flex-1 truncate text-muted">{titleCase(r.status)}</span>
              <span className="tabular text-faint">{r.duration_ms ? `${(r.duration_ms / 1000).toFixed(1)}s` : '…'}</span>
              <span className="w-12 text-right text-faint">{timeAgo(r.started_at)}</span>
            </div>))}
        </div>);
    case 'queue':
      return (
        <div className="flex h-full flex-col gap-2">
          <div className="grid grid-cols-4 gap-1.5">{Object.entries(data.counts).map(([k, v]: any) => <div key={k} className="rounded-md bg-bg-2 px-2 py-1.5 text-center hairline"><div className="text-[16px] font-semibold tabular">{v}</div><div className="text-[10.5px] capitalize text-muted">{k}</div></div>)}</div>
          <div className="space-y-1">{data.recent.map((j: any, i: number) => <div key={i} className="flex justify-between text-[11.5px]"><span className="text-fg-2">{titleCase(j.kind)}</span><span className={j.status === 'failed' ? 'text-critical' : 'text-muted'}>{j.status} · {timeAgo(j.started_at)}</span></div>)}</div>
        </div>);
    case 'model':
      return (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between"><div><div className="font-mono text-[12.5px] text-fg">{data.name}</div><div className="text-[11.5px] text-muted">v{data.version}</div></div></div>
          <div className="flex gap-1.5"><Badge tone={data.validation_status === 'validated' ? 'success' : 'warning'}>{titleCase(data.validation_status)}</Badge><Badge tone="neutral">{titleCase(data.deployment_status)}</Badge></div>
          <div className="text-[11.5px] text-muted">Training data: {data.training_dataset_ref}</div>
          <Note>{data.note}</Note>
        </div>);
    case 'scenes':
      return (
        <div className="space-y-2">
          {data.items.map((s: any) => (
            <div key={s.id} className="flex items-center gap-2.5 rounded-md bg-bg-2 px-2.5 py-2 hairline">
              {s.platform === 'sentinel-1' ? <LuSatellite className="h-4 w-4 text-cyan" /> : <LuCloud className="h-4 w-4 text-violet" />}
              <div className="min-w-0 flex-1"><div className="text-[12px] text-fg">{s.platform === 'sentinel-1' ? 'Sentinel-1 · radar' : 'Sentinel-2 · optical'}</div><div className="truncate font-mono text-[10.5px] text-muted">{s.product_id}</div></div>
              <div className="text-right text-[11px]"><div className="text-fg-2">{fmtDate(s.acquired_at)}</div><div className="text-muted">{s.cloud_pct != null ? `${s.cloud_pct}% cloud` : 'all-weather'}</div></div>
            </div>))}
          <Note>{data.note}</Note>
        </div>);
    case 'sources':
      return (
        <div className="divide-y divide-line">
          {data.items.map((s: any) => {
            const tone = { connected: 'success', configured: 'cyan', demo: 'gold', error: 'critical', not_configured: 'neutral' }[s.status as string] as any; const statusText = s.status === 'demo' ? 'Sample data' : undefined;
            return <div key={s.id} className="flex items-center gap-2 py-1.5 text-[12px]"><LuDatabase className="h-3.5 w-3.5 text-faint" /><span className="flex-1 truncate text-fg-2">{s.name}</span><Badge tone={tone}>{statusText || titleCase(s.status)}</Badge></div>;
          })}
          <div className="pt-2"><Link to={data.link}>Manage data sources</Link></div>
        </div>);
    default:
      return <EmptyState compact title="Unsupported widget" description={data.kind} />;
  }
}

// Mini schematic preview used in the widget library
export function WidgetPreview({ type }: { type: string }) {
  const kind = type.startsWith('kpi') ? 'kpi' : type.includes('map') ? 'map' : type.includes('timeline') ? 'timeline' : type.includes('cases') || type.includes('coverage') && type.includes('village') || type.includes('performance') ? 'table' : type.includes('area') || type.includes('status') ? 'donut' : 'bars';
  return (
    <svg viewBox="0 0 120 64" className="h-16 w-full rounded-md bg-bg-2 hairline" aria-hidden>
      {kind === 'kpi' && <><rect x="10" y="14" width="46" height="12" rx="2" fill="var(--fv-fg-2)" opacity=".7" /><rect x="10" y="32" width="30" height="5" rx="2" fill="var(--fv-faint)" /><path d="M70 46 L82 38 L92 42 L108 24" stroke="#37C9E8" strokeWidth="2" fill="none" /></>}
      {kind === 'map' && [[30, 20, 6], [52, 34, 9], [78, 22, 5], [92, 44, 7], [40, 46, 4], [66, 48, 6]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill={i % 2 ? '#E3A23B' : '#37C9E8'} opacity=".8" />)}
      {kind === 'bars' && [18, 30, 24, 40, 34, 46, 28].map((v, i) => <rect key={i} x={10 + i * 15} y={54 - v} width="10" height={v} rx="1.5" fill="#6558F5" opacity={0.5 + i * 0.07} />)}
      {kind === 'donut' && <><circle cx="40" cy="32" r="17" fill="none" stroke="#D7A94D" strokeWidth="8" strokeDasharray="50 107" /><circle cx="40" cy="32" r="17" fill="none" stroke="#9B8AFB" strokeWidth="8" strokeDasharray="35 107" strokeDashoffset="-52" /><circle cx="40" cy="32" r="17" fill="none" stroke="#37C9E8" strokeWidth="8" strokeDasharray="20 107" strokeDashoffset="-89" /><rect x="70" y="20" width="36" height="4" rx="2" fill="var(--fv-faint)" /><rect x="70" y="30" width="28" height="4" rx="2" fill="var(--fv-faint)" /><rect x="70" y="40" width="32" height="4" rx="2" fill="var(--fv-faint)" /></>}
      {kind === 'table' && [0, 1, 2, 3, 4].map((r) => <g key={r}><rect x="10" y={10 + r * 10} width="40" height="4" rx="2" fill="var(--fv-fg-2)" opacity=".5" /><rect x="58" y={10 + r * 10} width="24" height="4" rx="2" fill="var(--fv-faint)" /><rect x="90" y={10 + r * 10} width="18" height="4" rx="2" fill={r % 2 ? '#E3A23B' : '#37C9E8'} opacity=".7" /></g>)}
      {kind === 'timeline' && <><line x1="10" y1="22" x2="110" y2="22" stroke="var(--fv-line-strong)" /><line x1="10" y1="44" x2="110" y2="44" stroke="var(--fv-line-strong)" />{Array.from({ length: 9 }).map((_, i) => <rect key={i} x={12 + i * 11} y="19" width="5" height="5" fill="#37C9E8" />)}{Array.from({ length: 14 }).map((_, i) => <circle key={i} cx={12 + i * 7} cy="44" r="2.5" fill={i % 3 ? 'none' : '#9B8AFB'} stroke="#9B8AFB" />)}</>}
    </svg>
  );
}
