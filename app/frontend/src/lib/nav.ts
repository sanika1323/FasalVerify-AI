import type { IconType } from 'react-icons';
import {
  LuLayoutGrid, LuFolderKanban, LuGlobe, LuMap, LuUpload, LuDatabase, LuSatellite, LuSprout, LuClipboardCheck, LuFolderSearch,
  LuChartLine, LuLayoutDashboard, LuBot, LuShieldCheck, LuScrollText, LuUsers, LuKeyRound, LuPlug, LuActivity, LuSettings,
} from 'react-icons/lu';

export type NavItem = {
  path: string; label: string; icon: IconType; perm: string; built: boolean; description: string;
  /** For modules that are not built yet: what the module will do, shown on its placeholder page. */
  plan?: string[];
};
export type NavSection = { label: string; items: NavItem[]; hideInSidebar?: boolean };

export const NAV: NavSection[] = [
  { label: 'Workspace', items: [
    { path: '/map', label: 'GIS Workspace', icon: LuLayoutDashboard, perm: '', built: true, description: 'The map workspace with floating widgets.' },
    { path: '/workspace-hub', label: 'Workspace Hub', icon: LuLayoutGrid, perm: '', built: true, description: 'Overview of your workspaces and recent activity.' },
    { path: '/workspaces', label: 'My Workspaces', icon: LuFolderKanban, perm: '', built: true, description: 'Every workspace you belong to.' },
    { path: '/earth', label: 'Earth Explorer', icon: LuGlobe, perm: '', built: true, description: '3D Earth with your workspaces and administrative boundaries.' },
    { path: '/gis', label: 'GIS Command Centre', icon: LuMap, perm: '', built: false, description: '2D map workspace for layers, parcels and zones.',
      plan: ['Vector layers for parcels, villages and verification zones', 'Measure, draw and edit tools with snapping', 'Layer styling, legends and time slider for satellite scenes'] },
  ] },
  { label: 'Data Intelligence', items: [
    { path: '/uploads', label: 'Data Uploads', icon: LuUpload, perm: '', built: false, description: 'Upload DCS records, shapefiles and field data.',
      plan: ['Upload CSV, Excel, GeoJSON and shapefiles into a workspace', 'Column mapping with validation before anything is stored', 'Original files kept unchanged; DCS data is never overwritten'] },
    { path: '/datasets', label: 'Dataset Registry', icon: LuDatabase, perm: '', built: false, description: 'Catalogue of every dataset with lineage.',
      plan: ['One entry per dataset with source, owner, licence and version', 'Lineage from raw upload to derived layers', 'Quality checks and coverage per workspace'] },
    { path: '/satellite', label: 'Satellite Observations', icon: LuSatellite, perm: '', built: false, description: 'Sentinel-2 and Landsat scenes for your workspaces.',
      plan: ['Scene search by workspace boundary, date range and cloud cover', 'NDVI and other index time series per area', 'Every scene linked to its provider and acquisition date'] },
    { path: '/crop-intelligence', label: 'Crop Intelligence', icon: LuSprout, perm: '', built: false, description: 'Crop classification and phenology from satellite data.',
      plan: ['Crop type estimates with confidence, never presented as certain', 'Sowing and harvest window detection from index curves', 'Model version and inputs recorded for every result'] },
  ] },
  { label: 'Verification', items: [
    { path: '/dcs-verification', label: 'DCS Verification', icon: LuClipboardCheck, perm: '', built: false, description: 'Compare DCS crop records with satellite evidence.',
      plan: ['Record-by-record comparison of declared crop with satellite evidence', 'Mismatches flagged for review, never labelled as fraud', 'Human approval required before any outcome is recorded'] },
    { path: '/cases', label: 'Investigation Cases', icon: LuFolderSearch, perm: '', built: false, description: 'Review cases with evidence and field visits.',
      plan: ['Case workspace with evidence, notes and field-visit requests', 'Assignment, due dates and status history', 'Decisions recorded with the reviewer and their reasons'] },
    { path: '/reports', label: 'Reports & Analytics', icon: LuChartLine, perm: '', built: false, description: 'Reports built from verified results.',
      plan: ['Workspace and district summaries from real results only', 'Export to PDF and Excel', 'Scheduled reports for supervisors'] },
  ] },
  { label: 'Governance', items: [
    { path: '/fasalagent', label: 'FasalAgent', icon: LuBot, perm: '', built: false, description: 'AI assistant that prepares work for human approval.',
      plan: ['Answers questions about your workspaces with cited sources', 'Prepares verification batches and draft reports', 'Never acts without a person approving the step'] },
    { path: '/fasaltrust', label: 'FasalTrust', icon: LuShieldCheck, perm: '', built: false, description: 'Model transparency, fairness and data-quality checks.',
      plan: ['Model cards with training data, accuracy and known limits', 'Fairness and drift monitoring across districts', 'Data-quality scores for every source'] },
    { path: '/admin/audit', label: 'Audit Trail', icon: LuScrollText, perm: 'audit.view', built: true, description: 'Hash-chained record of every change.' },
  ] },
  { label: 'Administration', items: [
    { path: '/admin/users', label: 'Users', icon: LuUsers, perm: 'users.view', built: true, description: 'Invite users, edit roles and access.' },
    { path: '/admin/roles', label: 'Roles & Permissions', icon: LuKeyRound, perm: 'users.view', built: true, description: 'Permission matrix for each role.' },
    { path: '/admin/data-sources', label: 'Integrations', icon: LuPlug, perm: 'system.view', built: true, description: 'Status of every external data source.' },
    { path: '/admin/system-health', label: 'System Health', icon: LuActivity, perm: 'system.view', built: true, description: 'Status of this deployment.' },
  ] },
  { label: 'Account', hideInSidebar: true, items: [
    { path: '/settings', label: 'Settings', icon: LuSettings, perm: '', built: true, description: 'Profile, appearance, security and sessions.' },
  ] },
];

export const ALL_NAV = NAV.flatMap((s) => s.items.map((i) => ({ ...i, section: s.label })));
export const findNav = (path: string) => ALL_NAV.find((n) => path === n.path || path.startsWith(n.path + '/'));
