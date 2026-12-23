import React, { useEffect, useRef, useState } from 'react';
import { LuSearch, LuX, LuMapPin, LuHistory, LuCrosshair, LuCircleAlert } from 'react-icons/lu';
import { cn } from '../lib/core';
import { Spinner } from '../components/ui';
import { geoMessage, PlaceHit, recentPlaces, searchPlaces } from './data';

// Readable controls for the Earth Explorer (15px body, 14px labels — see the design brief).
export const inputCls = 'h-11 w-full rounded-xl border border-hud/12 bg-hud/[0.06] px-3.5 text-[15px] text-hud placeholder:text-hud/45 outline-none transition focus:border-indigo focus:bg-hud/[0.09] focus:ring-2 focus:ring-indigo/30';

export function Label({ children, hint, error, htmlFor }: { children: React.ReactNode; hint?: React.ReactNode; error?: string; htmlFor?: string }) {
  return (
    <div className="mb-1.5">
      <label htmlFor={htmlFor} className="block text-[14px] font-semibold text-hud/90">{children}</label>
      {hint && !error && <p className="mt-0.5 text-[13px] text-hud/60">{hint}</p>}
      {error && <p className="mt-0.5 flex items-center gap-1 text-[13px] text-critical"><LuCircleAlert className="h-3.5 w-3.5" />{error}</p>}
    </div>
  );
}

export function Glass({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-2xl border border-hud/12 bg-panel/[0.9] shadow-[0_30px_80px_-30px_rgba(2,8,30,.55)] backdrop-blur-xl', className)} {...p}>{children}</div>;
}

export function Btn({ tone = 'ghost', className, children, loading, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'ghost' | 'outline' | 'danger'; loading?: boolean }) {
  const t = {
    primary: 'fv-btn-glow overflow-hidden text-white hover:brightness-110',
    ghost: 'text-hud/85 hover:bg-hud/10 hover:text-hud',
    outline: 'border border-hud/18 text-hud hover:bg-hud/10',
    danger: 'border border-critical/40 text-critical hover:bg-critical/12',
  }[tone];
  return (
    <button className={cn('inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-[14.5px] font-semibold transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-45', t, className)} disabled={p.disabled || loading} {...p}>
      {loading && <Spinner className="h-4 w-4" />}{children}
    </button>
  );
}

export function LevelTag({ children }: { children: React.ReactNode }) {
  return <span className="rounded-md bg-hud/10 px-1.5 py-0.5 text-[12px] font-medium text-hud/75">{children}</span>;
}

/** Place search with suggestions, keyboard navigation and recent places. */
export function PlaceSearch({ onPick, level, within, placeholder = 'Search a country, state, district, village or coordinates', autoFocus, className, compact }: {
  onPick: (p: PlaceHit) => void; level?: string; within?: string; placeholder?: string; autoFocus?: boolean; className?: string; compact?: boolean;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PlaceHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const recent = q.trim().length < 2 && !level && !within ? recentPlaces() : [];
  const list = q.trim().length >= 2 ? items : recent;

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setItems([]); setErr(null); return; }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setBusy(true); setErr(null);
      try { setItems(await searchPlaces(term, { level, within }, ctl.signal)); setHi(0); }
      catch (e: any) { if (e?.name !== 'AbortError') { setErr(geoMessage(e)); setItems([]); } }
      finally { setBusy(false); }
    }, 380);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q, level, within]);

  useEffect(() => {
    const f = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', f);
    return () => document.removeEventListener('mousedown', f);
  }, []);

  const pick = (p: PlaceHit) => { onPick(p); setOpen(false); setQ(''); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && list[hi]) { e.preventDefault(); pick(list[hi]); }
    else if (e.key === 'Escape') { setOpen(false); (e.target as HTMLInputElement).blur(); }
  };

  return (
    <div ref={box} className={cn('relative', className)}>
      <div className="relative">
        <LuSearch className={cn('pointer-events-none absolute left-3.5 z-[1] text-hud/55', compact ? 'top-3 h-4 w-4' : 'top-3.5 h-[18px] w-[18px]')} />
        <input value={q} autoFocus={autoFocus} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={key}
          placeholder={placeholder} aria-label="Search places" role="combobox" aria-expanded={open} aria-autocomplete="list"
          className={cn(inputCls, 'pl-10 pr-10', compact ? 'h-10 text-[14.5px]' : 'fv-earth-glass h-12 backdrop-blur-xl')} />
        {busy ? <Spinner className="absolute right-3.5 top-3.5 h-4 w-4 text-hud/60" /> : q && <button onClick={() => setQ('')} aria-label="Clear search" className="absolute right-3 top-3 rounded p-0.5 text-hud/55 hover:text-hud"><LuX className="h-4 w-4" /></button>}
      </div>
      {open && (list.length > 0 || err || (q.trim().length >= 2 && !busy)) && (
        <div role="listbox" className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-[360px] overflow-y-auto rounded-xl border border-hud/12 bg-panel/95 p-1.5 shadow-[0_24px_60px_-20px_rgba(2,8,30,.6)] backdrop-blur-xl">
          {err ? <p className="px-3 py-3 text-[14px] text-critical">{err}</p>
            : !list.length ? <p className="px-3 py-3 text-[14px] text-hud/65">No places found for “{q.trim()}”.</p> : <>
              {!q.trim() && <div className="px-3 pb-1 pt-1.5 text-[12px] font-semibold uppercase tracking-[.12em] text-hud/45">Recent</div>}
              {list.map((p, i) => (
                <button key={p.id} role="option" aria-selected={i === hi} onMouseEnter={() => setHi(i)} onClick={() => pick(p)}
                  className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left', i === hi && 'bg-hud/10')}>
                  {p.level === 'coordinate' ? <LuCrosshair className="h-4 w-4 shrink-0 text-cyan" /> : !q.trim() ? <LuHistory className="h-4 w-4 shrink-0 text-hud/50" /> : <LuMapPin className="h-4 w-4 shrink-0 text-violet" />}
                  <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium text-hud">{p.name}</span>
                    {p.parents_text && <span className="block truncate text-[13px] text-hud/60">{p.parents_text}</span>}</span>
                  <LevelTag>{p.level_label}</LevelTag>
                </button>))}
            </>}
        </div>)}
    </div>
  );
}
