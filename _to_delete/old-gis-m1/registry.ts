import type { IconType } from 'react-icons';
import {
  LuLayoutDashboard, LuFolderKanban, LuDatabase, LuLayers, LuSearch, LuPencilRuler, LuSquareDashed, LuMap, LuSatellite, LuCalendarRange,
  LuImages, LuSplit, LuPalette, LuLeaf, LuSprout, LuAudioWaveform, LuGitCompareArrows, LuScale, LuBot, LuFolderSearch, LuListChecks,
  LuFileText, LuShieldCheck,
} from 'react-icons/lu';

export const CATEGORIES = ['Workspace', 'GIS Tools', 'Satellite Intelligence', 'Analysis', 'AI & Verification'] as const;
export type Category = (typeof CATEGORIES)[number];

export type WidgetDef = {
  type: string; name: string; description: string; category: Category; icon: IconType;
  /** 'ready' widgets work now; 'soon' widgets open an honest placeholder that says what they will do. */
  status: 'ready' | 'soon';
  size: { w: number; h: number }; min?: { w: number; h: number };
  plan?: string[];
};

const soon = (type: string, name: string, category: Category, icon: IconType, description: string, plan: string[]): WidgetDef =>
  ({ type, name, category, icon, description, status: 'soon', size: { w: 380, h: 360 }, plan });

export const WIDGETS: WidgetDef[] = [
  // Workspace
  { type: 'overview', name: 'Overview', category: 'Workspace', icon: LuLayoutDashboard, status: 'ready', size: { w: 340, h: 400 }, min: { w: 280, h: 220 },
    description: 'Summary of the active workspace, the map view and this session.' },
  { type: 'workspaces', name: 'Workspaces', category: 'Workspace', icon: LuFolderKanban, status: 'ready', size: { w: 360, h: 420 }, min: { w: 280, h: 220 },
    description: 'Switch between your workspaces or create a new one.' },
  soon('data-catalogue', 'Data Catalogue', 'Workspace', LuDatabase, 'Every dataset in this workspace with its source and status.',
    ['List uploaded rasters, vectors and tables with size, CRS and extent', 'Validation and processing status for each file', 'Add any dataset to the map as a layer']),
  // GIS tools
  { type: 'layer-manager', name: 'Layer Manager', category: 'GIS Tools', icon: LuLayers, status: 'ready', size: { w: 360, h: 480 }, min: { w: 300, h: 260 },
    description: 'Basemap, overlays, visibility, opacity, order, style and layer details.' },
  { type: 'location-search', name: 'Location Search', category: 'GIS Tools', icon: LuSearch, status: 'ready', size: { w: 380, h: 420 }, min: { w: 300, h: 220 },
    description: 'Find a country, state, district, village or coordinates and add its boundary.' },
  soon('draw-measure', 'Draw & Measure', 'GIS Tools', LuPencilRuler, 'Draw shapes and measure distance and area on the map.',
    ['Polygons, rectangles, circles, lines and points', 'Distance and area measurement in metric units', 'Turn any drawing into an AOI']),
  soon('aoi-manager', 'AOI Manager', 'GIS Tools', LuSquareDashed, 'Saved areas of interest for this workspace.',
    ['Name, edit and delete AOIs stored as GeoJSON', 'Area calculated from the real geometry', 'Pick an AOI for satellite searches and analysis']),
  soon('parcel-explorer', 'Parcel Explorer', 'GIS Tools', LuMap, 'Browse and select parcel boundaries.',
    ['Upload parcel boundaries (Shapefile, GeoJSON, GeoPackage)', 'Select one or many parcels on the map', 'Parcel attributes and linked DCS records']),
  // Satellite intelligence
  soon('satellite-imagery', 'Satellite Imagery', 'Satellite Intelligence', LuSatellite, 'Search scenes from connected providers for an AOI.',
    ['Provider, sensor, product, date and cloud filters', 'Scene catalogue with previews and coverage', 'Pixxel Aurora, Sentinel-1 and Sentinel-2 through the backend only, once credentials are configured']),
  soon('data-availability', 'Data Availability', 'Satellite Intelligence', LuCalendarRange, 'Which dates have usable imagery for an AOI.',
    ['Acquisition calendar per provider and sensor', 'Cloud cover and coverage per date', 'Gaps highlighted for the season']),
  soon('raster-viewer', 'Raster Viewer', 'Satellite Intelligence', LuImages, 'View GeoTIFF and COG rasters at their real location.',
    ['Reads CRS, bounds and bands from the file', 'Tiled rendering through a raster tile service', 'Stretch, band selection and pixel inspection']),
  soon('temporal-comparison', 'Temporal Comparison', 'Satellite Intelligence', LuSplit, 'Compare two dates side by side or with a swipe.',
    ['Swipe and side-by-side views', 'Synchronised pan and zoom', 'Change highlighted between dates']),
  soon('band-combinations', 'Band Combinations', 'Satellite Intelligence', LuPalette, 'True colour, false colour and custom band composites.',
    ['Preset composites for each sensor', 'Custom RGB from any three bands', 'Per-band stretch and gamma']),
  // Analysis
  soon('vegetation-indices', 'Vegetation Indices', 'Analysis', LuLeaf, 'NDVI, NDMI, NDWI and other indices for an AOI or parcel.',
    ['Index maps with legends', 'Time series per AOI or parcel', 'Calculated from real scenes only']),
  soon('crop-classification', 'Crop Classification', 'Analysis', LuSprout, 'Predicted crop with confidence and evidence.',
    ['Predicted crop, model confidence and model version', 'Spectral and temporal evidence used', 'Data-quality checks shown with every result']),
  soon('spectral-analysis', 'Spectral Analysis', 'Analysis', LuAudioWaveform, 'Spectral signatures for pixels, parcels or AOIs.',
    ['Signature plots across bands', 'Compare signatures between areas', 'Export values for review']),
  soon('change-detection', 'Change Detection', 'Analysis', LuGitCompareArrows, 'Find where land cover changed between dates.',
    ['Index and band differencing', 'Change maps with thresholds you control', 'Statistics per AOI']),
  soon('dcs-comparison', 'DCS Comparison', 'Analysis', LuScale, 'Compare AI crop estimates with authorised DCS records.',
    ['Statuses: Consistent, Potential Discrepancy, Inconclusive, Insufficient Evidence, Not Assessable', 'A mismatch is never treated as fraud or proof of a wrong DCS entry', 'Original DCS records are never changed']),
  // AI & verification
  soon('fasalagent', 'FasalAgent', 'AI & Verification', LuBot, 'AI assistant that runs approved tools and explains results.',
    ['Shows its activity, tool calls and findings', 'Suggests next steps and asks for human approval', 'Explains results; it does not replace the satellite processing or the crop classifier']),
  soon('verification-cases', 'Verification Cases', 'AI & Verification', LuFolderSearch, 'Cases opened for human review.',
    ['Evidence, notes and decisions in one place', 'Assignment and status history', 'Every decision recorded with the reviewer']),
  soon('field-worklist', 'Field Worklist', 'AI & Verification', LuListChecks, 'Field visits planned for verification officers.',
    ['Visit list with locations and due dates', 'Photos and observations from the field', 'Works with the mobile field app']),
  soon('reports', 'Reports', 'AI & Verification', LuFileText, 'Reports built from verified results.',
    ['Workspace and district summaries', 'PDF and Excel export', 'Only real, reviewed results']),
  soon('fasaltrust', 'FasalTrust', 'AI & Verification', LuShieldCheck, 'Model transparency, fairness and data quality.',
    ['Model cards with accuracy and known limits', 'Fairness and drift checks across districts', 'Data-quality score for each source']),
];

export const WIDGET = Object.fromEntries(WIDGETS.map((w) => [w.type, w])) as Record<string, WidgetDef>;
