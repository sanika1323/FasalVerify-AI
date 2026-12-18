import type { IconType } from 'react-icons';
import {
  LuLayoutDashboard, LuGlobe, LuMap, LuSatellite, LuHistory, LuSprout, LuChartPie, LuCalendarRange, LuFolderSearch, LuMicroscope,
  LuClipboardCheck, LuRoute, LuBot, LuWorkflow, LuLightbulb, LuFileText, LuFilePen, LuChartLine, LuUsers, LuKeyRound, LuDatabase,
  LuBoxes, LuStamp, LuScrollText, LuActivity, LuSettings,
} from 'react-icons/lu';

export type NavItem = { path: string; label: string; icon: IconType; perm: string; phase: number; built: boolean; description: string };
export type NavSection = { label: string; items: NavItem[] };

// Modules that need real crop, parcel and case data stay hidden until their data pipelines exist.
export const NAV: NavSection[] = [
  { label: 'Explore', items: [
    { path: '/earth', label: 'Earth Explorer', icon: LuGlobe, perm: '', phase: 1, built: true, description: 'Full-screen 3D Earth with your workspaces.' },
  ] },
  { label: 'Administration', items: [
    { path: '/admin/users', label: 'User Management', icon: LuUsers, perm: 'users.view', phase: 1, built: true, description: 'Invite users, edit roles and access.' },
    { path: '/admin/roles', label: 'Role & Permission Management', icon: LuKeyRound, perm: 'users.view', phase: 1, built: true, description: 'Permission matrix for each role.' },
    { path: '/admin/data-sources', label: 'Data Source Management', icon: LuDatabase, perm: 'system.view', phase: 1, built: true, description: 'Integration status for every source.' },
    { path: '/admin/audit', label: 'Audit Trail', icon: LuScrollText, perm: 'audit.view', phase: 1, built: true, description: 'Hash-chained record of every change.' },
    { path: '/admin/system-health', label: 'System Health', icon: LuActivity, perm: 'system.view', phase: 1, built: true, description: 'Status of this deployment.' },
  ] },
  { label: 'Account', items: [
    { path: '/settings', label: 'Application Settings', icon: LuSettings, perm: '', phase: 1, built: true, description: 'Appearance, language, security and sessions.' },
  ] },
];

export const ALL_NAV = NAV.flatMap((s) => s.items.map((i) => ({ ...i, section: s.label })));
export const findNav = (path: string) => ALL_NAV.find((n) => path === n.path || path.startsWith(n.path + '/'));
