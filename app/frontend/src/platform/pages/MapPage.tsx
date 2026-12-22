import GeospatialWorkspace from '../../gis/GeospatialWorkspace';
import { navigate } from '../../lib/core';
import { ws } from '../../gis/store';
import type { Dataset } from '../../gis/api';

/** Open the map zoomed to a dataset (used from the Data page and results). */
export function focusOnMap(d: Pick<Dataset, 'meta'> | { bounds: number[] }) {
  const b = 'bounds' in d ? d.bounds : d.meta.bounds;
  if (b) ws.set({ focus: b });
  navigate('/map');
}

export default GeospatialWorkspace;
