// Platform context shared by the sidebar, the top bar, every module page and the workflow widget:
// active workspace (from earth/data), active project, and the workflow widget's position.
import { useEffect } from 'react';
import { api, createStore, invalidate, setProjectScope, useQuery } from '../lib/core';
import { earth, listKey, loadList, type Workspace } from '../earth/data';

export type StageCheck = { type: string; met: boolean; message: string };
export type Stage = {
  key: string; label: string; module: string; description: string; guidance?: string; planned?: boolean;
  depends_on: string[]; blocked_by?: string[]; status: 'complete' | 'available' | 'blocked' | 'planned'; checks: StageCheck[];
  action?: { label: string; to: string } | null;
};
export type ProjectStatus = { project_id: string; stages: Stage[]; next: string | null; completed: number; total: number; percent: number };
export type DatasetRole = { key: string; label: string; required: boolean; category: string; hint?: string };
export type Project = {
  id: string; workspace_id: string; name: string; description: string | null; category: string; category_label: string; template: string;
  status: 'active' | 'archived'; created_at: string; updated_at: string; my_role?: string; my_role_label?: string;
  config: { key: string; label: string; summary: string; dataset_roles: DatasetRole[]; stages: Stage[];
    modules: { intelligence: string[]; models: { task: string; label: string; label_role: string; label_columns: string[] }[]; agents: string | null; map_layers: string[] } };
  settings: { thresholds?: Record<string, number>; crop_mapping?: Record<string, string>; season?: string };
  state: Record<string, any>;
  counts?: { datasets: number; aois: number; jobs: number; models: number; agent_runs: number; reports: number };
};
export type Readiness = {
  roles: { key: string; label: string; required: boolean; hint?: string; category: string; status: 'validated' | 'invalid' | 'missing'; datasets: string[]; synthetic: boolean }[];
  stats: { total: number; ready: number; failed: number; derived: number; synthetic: number; unassigned: number; required_met: number; required_total: number };
  warnings: { dataset_id: string; level: 'error' | 'warning' | 'info'; msg: string }[];
  suggestions: Record<string, { dataset_id: string; score: number }[]>;
  scene_groups: { dataset_ids: string[]; names: string[]; width: number; height: number }[];
  names: Record<string, string>;
};

type PlatState = { projectId: string | null; widget: { open: boolean; x: number | null; y: number | null } };
const savedWidget = (() => { try { return JSON.parse(localStorage.getItem('fv.flow') || 'null'); } catch { return null; } })();
export const plat = createStore<PlatState>({ projectId: null, widget: savedWidget || { open: false, x: null, y: null } });
plat.subscribe(() => { try { localStorage.setItem('fv.flow', JSON.stringify(plat.get().widget)); } catch { /* ignore */ } });

export const projectsKey = (wid: string) => `plat:projects:${wid}`;
export const statusKey = (pid: string) => `plat:status:${pid}`;
export const readinessKey = (pid: string) => `plat:readiness:${pid}`;

export function useWorkspaces() {
  const activeId = earth.use((s) => s.activeId);
  const list = useQuery<{ items: Workspace[] }>(listKey(), () => loadList(), { staleMs: 10000 });
  const items = list.data?.items || [];
  const w = items.find((x) => x.id === activeId) || null;
  return { w, items, loading: !list.data, list };
}

export function useProjects(wid: string | null) {
  return useQuery<{ items: Project[] }>(wid ? projectsKey(wid) : null, () => api(`/workspaces/${wid}/projects`), { staleMs: 8000 });
}

/** Choose a project; data queries are scoped to it (X-Project-Id) and their caches refreshed. */
export function selectProject(wid: string | null, pid: string | null) {
  if (wid) { try { localStorage.setItem(`fv.project.${wid}`, pid || ''); } catch { /* ignore */ } }
  setProjectScope(pid);
  plat.set({ projectId: pid });
  invalidate('geo:'); invalidate('plat:');
}

/** Keeps the active project valid for the active workspace. Mounted once in the shell. */
export function useProjectSync() {
  const { w, list } = useWorkspaces();
  const projects = useProjects(w?.id || null);
  const pid = plat.use((s) => s.projectId);
  useEffect(() => {
    if (!list.data) return;
    if (!w) { if (pid) selectProject(null, null); return; }
    const items = projects.data?.items;
    if (!items) return;
    if (pid && items.some((p) => p.id === pid)) { setProjectScope(pid); return; }
    let stored = '';
    try { stored = localStorage.getItem(`fv.project.${w.id}`) || ''; } catch { /* ignore */ }
    const pick = items.find((p) => p.id === stored) || items.find((p) => p.status === 'active') || null;
    selectProject(w.id, pick?.id || null);
  }, [w?.id, list.data, projects.data, pid]);
}

export function useActiveProject() {
  const { w } = useWorkspaces();
  const pid = plat.use((s) => s.projectId);
  const projects = useProjects(w?.id || null);
  const p = (projects.data?.items || []).find((x) => x.id === pid) || null;
  return { w, project: p, projects: projects.data?.items || [], loading: !projects.data && !!w, refetch: projects.refetch };
}

export const useStatus = (pid: string | null) =>
  useQuery<ProjectStatus>(pid ? statusKey(pid) : null, () => api(`/projects/${pid}/status`), { staleMs: 4000, refetchMs: 8000 });
export const useReadiness = (pid: string | null) =>
  useQuery<Readiness>(pid ? readinessKey(pid) : null, () => api(`/projects/${pid}/readiness`), { staleMs: 4000 });

export const refreshProject = (pid?: string | null) => { invalidate('plat:'); invalidate('geo:'); if (pid) invalidate(`pjobs:${pid}`); };

export const CATEGORY_ICON: Record<string, string> = {
  agriculture: 'sprout', environment: 'trees', infrastructure: 'building', disaster: 'siren', lulc: 'layers', urban: 'map', custom: 'compass',
};
