import { api, createStore, setCsrf } from './core';

export type Jurisdiction = { level: 'state' | 'district' | 'taluka' | 'village'; code: string; name: string };
export type User = {
  id: string; email: string; full_name: string; designation?: string;
  organisation: { id: string; name: string; department?: string };
  roles: { id: string; name: string }[]; permissions: string[]; jurisdictions: Jurisdiction[];
  preferences: Record<string, any>; onboarding_completed: boolean; mfa_enabled: boolean; last_login_at?: string;
};
export type Season = { code: string; name: string; kind: string; start_date: string; end_date: string; is_current: number };
export type Crop = { code: string; name: string; name_mr?: string; color: string; in_model_scope: number };

type AppState = {
  booted: boolean; user: User | null; seasons: Season[]; crops: Crop[]; demo: boolean; allowSignup: boolean;
  theme: 'dark' | 'light' | 'system'; lang: 'en' | 'mr'; sidebarCollapsed: boolean; season: string; sessionNotice?: string;
};

export const app = createStore<AppState>({
  booted: false, user: null, seasons: [], crops: [], demo: false, allowSignup: false,
  theme: (localStorage.getItem('fv.theme') as any) || 'light', lang: (localStorage.getItem('fv.lang') as any) || 'en',
  sidebarCollapsed: localStorage.getItem('fv.sidebar') === '1', season: '',
});

// An empty permission means "any signed-in person" (workspace access is decided per workspace on the server).
export const can = (perm: string) => !perm || !!app.get().user?.permissions.includes(perm);
export const useCan = () => { const u = app.use((s) => s.user); return (p: string) => !p || !!u?.permissions.includes(p); };

export const resolveTheme = (theme: AppState['theme']): 'light' | 'dark' =>
  theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme;

/** Theme that is actually on screen; listeners (map, charts) re-style when it changes. */
export const resolvedTheme = createStore<{ mode: 'light' | 'dark' }>({ mode: (document.documentElement.getAttribute('data-theme') as any) === 'dark' ? 'dark' : 'light' });

export function applyTheme(theme: AppState['theme']) {
  const resolved = resolveTheme(theme);
  const root = document.documentElement;
  if (root.getAttribute('data-theme') !== resolved) {
    // Switch without every transition animating at once (no colour "flash" across the page).
    root.classList.add('fv-theme-switching');
    root.setAttribute('data-theme', resolved);
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('fv-theme-switching')));
  }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', resolved === 'light' ? '#F5F7FA' : '#0B1220');
  try { localStorage.setItem('fv.theme', theme); } catch { /* private mode */ }
  resolvedTheme.set({ mode: resolved });
}
try {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (app.get().theme === 'system') applyTheme('system'); });
} catch { /* old browsers */ }

export function applyReducedMotion(on: boolean) {
  if (on) document.documentElement.setAttribute('data-reduced-motion', '1'); else document.documentElement.removeAttribute('data-reduced-motion');
  localStorage.setItem('fv.reducedMotion', on ? '1' : '0');
}

export async function savePreference(patch: Record<string, any>) {
  const u = app.get().user;
  if (u) app.set({ user: { ...u, preferences: { ...u.preferences, ...patch } } });
  if (u) await api('/me/preferences', { method: 'PATCH', body: patch }).catch(() => {});
}

export function setTheme(theme: AppState['theme']) { app.set({ theme }); applyTheme(theme); savePreference({ theme }); }
export function setLang(lang: 'en' | 'mr') { app.set({ lang }); localStorage.setItem('fv.lang', lang); document.documentElement.lang = lang; savePreference({ language: lang }); }
export function setSeason(season: string) { app.set({ season }); savePreference({ season }); }
export function toggleSidebar() { const v = !app.get().sidebarCollapsed; app.set({ sidebarCollapsed: v }); localStorage.setItem('fv.sidebar', v ? '1' : '0'); }

export function acceptSession(res: { csrf_token: string; user: User }) {
  setCsrf(res.csrf_token);
  const prefs = res.user.preferences || {};
  const current = app.get().seasons.find((s) => s.is_current)?.code || '';
  // This device's choice wins (it is applied before first paint); the account preference fills in on a new device.
  const local = (() => { try { return localStorage.getItem('fv.theme'); } catch { return null; } })();
  const theme = ((local || prefs.theme) as any) || app.get().theme;
  app.set({ user: res.user, season: prefs.season || current, theme, lang: prefs.language || app.get().lang, sessionNotice: undefined });
  applyTheme(theme);
  applyReducedMotion(!!prefs.reduced_motion);
}

export async function boot() {
  try {
    const [meta, session] = await Promise.all([api('/meta'), api('/auth/session')]);
    app.set({ demo: meta.demo_data, allowSignup: !!meta.allow_signup });
    if (session.authenticated) {
      const ref = await api('/reference');
      app.set({ seasons: ref.seasons, crops: ref.crops });
      acceptSession(session);
    }
  } catch { /* offline or server down: shell shows an error state on login */ }
  app.set({ booted: true });
}

export async function loadReference() {
  const ref = await api('/reference');
  app.set({ seasons: ref.seasons, crops: ref.crops });
  if (!app.get().season) app.set({ season: ref.seasons.find((s: Season) => s.is_current)?.code || '' });
}

export async function signOut(notice?: string) {
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* already gone */ }
  setCsrf('');
  app.set({ user: null, sessionNotice: notice });
  location.hash = '#/login';
}

export const cropMeta = (code?: string | null) => app.get().crops.find((c) => c.code === code);
export const cropName = (code?: string | null) => (code ? cropMeta(code)?.name || code : '—');
