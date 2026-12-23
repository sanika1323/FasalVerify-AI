// One place that says where each workflow stage, module and job kind opens. The sidebar, the workflow widget,
// Overview and Processing all use it, so a link cannot drift out of sync with the others.

export const MODULE_ROUTE: Record<string, string> = {
  overview: '/overview', data: '/data', map: '/map', processing: '/processing', models: '/models',
  intelligence: '/intelligence', agents: '/agents', reports: '/reports',
};

/** Stage key → the exact page (and tab) where that stage's work is done. */
export const STAGE_ROUTE: Record<string, string> = {
  setup: '/overview',
  acquisition: '/data',
  validation: '/data?tab=readiness',
  preprocessing: '/map',
  features: '/processing',
  model: '/models',
  crop_intelligence: '/intelligence?tab=crop',
  verification: '/intelligence?tab=verification',
  agents: '/agents',
  reports: '/reports',
};

/** Job kind → where its results are looked at. */
export const JOB_ROUTE: Record<string, string> = {
  stack: '/data?tab=readiness', aoi_processing: '/map', parcel_features: '/processing', train: '/models',
  predict: '/intelligence?tab=crop', verify: '/intelligence?tab=verification', greenness: '/intelligence?tab=greenness',
};

export function stageRoute(s: { key: string; module: string; action?: { to?: string } | null }): string {
  return STAGE_ROUTE[s.key] || MODULE_ROUTE[s.action?.to || s.module] || '/overview';
}

/** Does the current location show this stage? Compares the path and, when the stage names one, the tab. */
export function isStageHere(s: { key: string; module: string; action?: { to?: string } | null }, path: string, query: URLSearchParams): boolean {
  const [p, q] = stageRoute(s).split('?');
  if (p !== path) return false;
  const tab = new URLSearchParams(q || '').get('tab');
  return !tab || query.get('tab') === tab || (!query.get('tab') && tab === 'inventory');
}
