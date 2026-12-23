// Global platform navigation. Labels are domain-neutral; project-specific modules appear under Intelligence.
import type { IconType } from 'react-icons';
import {
  LuLayoutDashboard, LuPanelsTopLeft, LuFolders, LuDatabase, LuMap, LuWorkflow, LuBrainCircuit, LuScanSearch, LuBot, LuChartNoAxesCombined, LuSettings2,
  LuUsers, LuKeyRound, LuPlug, LuScrollText, LuActivity, LuGlobe,
} from 'react-icons/lu';

export type PNav = { path: string; label: string; icon: IconType; perm?: string; needsProject?: boolean; description: string };

export const PRIMARY: PNav[] = [
  { path: '/overview', label: 'Overview', icon: LuLayoutDashboard, needsProject: true, description: 'Project status, readiness and recent activity.' },
  { path: '/workspaces', label: 'Workspaces', icon: LuPanelsTopLeft, description: 'Logical environments that hold related projects.' },
  { path: '/projects', label: 'Projects', icon: LuFolders, description: 'Independent analytical initiatives in the active workspace.' },
  { path: '/data', label: 'Data', icon: LuDatabase, needsProject: true, description: 'Dataset inventory, uploads, roles, provenance and readiness.' },
  { path: '/map', label: 'Map', icon: LuMap, needsProject: true, description: 'Layers, areas of interest, measurement and visualisation.' },
  { path: '/processing', label: 'Processing', icon: LuWorkflow, needsProject: true, description: 'Preprocessing, feature engineering and the job monitor.' },
  { path: '/models', label: 'AI Model Studio', icon: LuBrainCircuit, needsProject: true, description: 'Train, evaluate, compare and approve model versions.' },
  { path: '/intelligence', label: 'Intelligence', icon: LuScanSearch, needsProject: true, description: 'Analytical results configured for the active project.' },
  { path: '/agents', label: 'Agentic AI', icon: LuBot, needsProject: true, description: 'Supervised agent runs, traces, approvals and audit.' },
  { path: '/reports', label: 'Reports', icon: LuChartNoAxesCombined, needsProject: true, description: 'Report drafts, approvals and exports.' },
  { path: '/settings', label: 'Settings', icon: LuSettings2, description: 'Profile, appearance, security and project settings.' },
];

export const ADMIN: PNav[] = [
  { path: '/earth', label: '3D Earth', icon: LuGlobe, description: 'CesiumJS globe with your workspaces.' },
  { path: '/admin/users', label: 'Users', icon: LuUsers, perm: 'users.view', description: 'Invite users, edit roles and access.' },
  { path: '/admin/roles', label: 'Roles & Permissions', icon: LuKeyRound, perm: 'users.view', description: 'Permission matrix for each role.' },
  { path: '/admin/data-sources', label: 'Integrations', icon: LuPlug, perm: 'system.view', description: 'Status of every external data source.' },
  { path: '/admin/audit', label: 'Audit Trail', icon: LuScrollText, perm: 'audit.view', description: 'Hash-chained record of every change.' },
  { path: '/admin/system-health', label: 'System Health', icon: LuActivity, perm: 'system.view', description: 'Status of this deployment.' },
];

export const INTEL_MODULES: Record<string, { label: string; tab: string }> = {
  crop_type: { label: 'Crop intelligence', tab: 'crop' }, sown_status: { label: 'Crop intelligence', tab: 'crop' }, growth_stage: { label: 'Crop intelligence', tab: 'crop' },
  health: { label: 'Crop health', tab: 'crop' }, verification: { label: 'Crop verification', tab: 'verification' },
  land_cover: { label: 'Land cover', tab: 'crop' }, processing_outputs: { label: 'Processing outputs', tab: 'outputs' },
};

/** Shown for crop projects after the tabs above. */
export const GREENNESS_TAB = { label: 'Crop greenness', tab: 'greenness' };

export const findPNav = (path: string) => [...PRIMARY, ...ADMIN].find((n) => path === n.path || path.startsWith(n.path + '/'));
