"""Derive parcel boundaries from Sentinel-2 and generate SYNTHETIC DCS records and field observations.

Inputs : Data/Amravati Sentinel-2 L2A (2026-11-26) and Sentinel-1 RTC (2026-12-01) band files.
Outputs: Data/Amravati/Derived/
  parcels_amravati_pilot01_DERIVED.geojson         – image-segmentation parcels (NOT cadastral)
  dcs_records_amravati_pilot01_SYNTHETIC.csv        – synthetic crop declarations (test data only)
  field_observations_amravati_pilot01_SYNTHETIC.csv – synthetic Talathi observations (training labels)
Method (reproducible, seed 2026):
  1. Mean-shift smoothing of Red/NIR/SWIR1 + Felzenszwalb graph segmentation (scale 150, min 60 px ≈ 0.6 ha).
  2. Segments are dropped when they are water (NDWI > 0.05), built-up (NDBI > 0.05 and NDVI < 0.3),
     thin linear features (roads/canals: width < 3 px) or smaller than 0.3 ha.
  3. Polygons are simplified (Douglas–Peucker, 1 px) and converted to WGS 84.
  4. A hidden 'synthetic truth' crop is assigned per parcel from a vigour score (NDVI + 0.6·VH + 0.3·NDMI, z-scored,
     plus Gaussian label noise σ=0.35) cut at fixed class shares; this is a TEST RULE, not real agronomy.
  5. DCS declarations copy the truth except for injected discrepancies (crop swaps, fallow declared sown,
     area inflation, intercrop declarations) so FasalVerify has known cases to find.
"""
import json, csv, math, os, sys
import numpy as np, cv2
from skimage.segmentation import felzenszwalb
from load import load, S2, S1
rng = np.random.default_rng(2026)
b, scl, tci, vv, vh, info = load()
T = info.transform
H, W = scl.shape
valid = scl > 0
eps = 1e-6
ndvi = (b['B08']-b['B04'])/(b['B08']+b['B04']+eps)
ndwi = (b['B03']-b['B08'])/(b['B03']+b['B08']+eps)
ndbi = (b['B11']-b['B08'])/(b['B11']+b['B08']+eps)
ndmi = (b['B08']-b['B11'])/(b['B08']+b['B11']+eps)
ndre = (b['B8A']-b['B05'])/(b['B8A']+b['B05']+eps)
vhdb = 10*np.log10(np.clip(vh, 1e-4, None)); vvdb = 10*np.log10(np.clip(vv, 1e-4, None))

def nz(x):
    lo, hi = np.percentile(x[valid], [2, 98]); return np.clip((x-lo)/(hi-lo), 0, 1)
s8 = (np.dstack([nz(b['B04']), nz(b['B08']), nz(b['B11'])])*255).astype(np.uint8)
sm = cv2.pyrMeanShiftFiltering(s8, sp=4, sr=18).astype('float32')/255
lab = felzenszwalb(np.dstack([sm, cv2.GaussianBlur(nz(ndvi), (3, 3), 0)]), scale=150, sigma=0.3, min_size=60, channel_axis=2)

px_area_m2 = abs(T.a*111320*math.cos(math.radians(20.915)) * T.e*110540)
def lonlat(c, r):  # pixel corner coords
    return [round(T.c + c*T.a, 7), round(T.f + r*T.e, 7)]

parcels = []
n = lab.max()+1
for k in range(n):
    m = (lab == k)
    cnt = int(m.sum())
    if cnt == 0: continue
    vm = m & valid
    if vm.sum() < 0.9*cnt: continue
    area_ha = cnt*px_area_m2/1e4
    if area_ha < 0.3: continue
    if ndwi[vm].mean() > 0.05: continue
    if ndbi[vm].mean() > 0.05 and ndvi[vm].mean() < 0.3: continue
    m8 = m.astype(np.uint8)
    dist = cv2.distanceTransform(np.pad(m8, 1), cv2.DIST_L2, 3)
    if dist.max() < 3.0: continue                     # thin linear feature
    # polygon from the up-sampled mask so corners land on pixel edges
    up = cv2.resize(m8, (W*2, H*2), interpolation=cv2.INTER_NEAREST)
    cs, _ = cv2.findContours(up, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    c = max(cs, key=cv2.contourArea)
    c = cv2.approxPolyDP(c, 2.0, True)[:, 0, :]
    if len(c) < 4: continue
    ring = [lonlat((x+0.5)/2, (y+0.5)/2) for x, y in c]; ring.append(ring[0])
    ys, xs = np.nonzero(vm)
    parcels.append({"k": k, "ring": ring, "area_ha": area_ha,
                    "cx": T.c + (xs.mean()+0.5)*T.a, "cy": T.f + (ys.mean()+0.5)*T.e,
                    "f": [ndvi[vm].mean(), ndmi[vm].mean(), ndre[vm].mean(), vhdb[vm].mean(), vvdb[vm].mean(), b['B11'][vm].mean(), ndvi[vm].std()]})
print('parcels', len(parcels))

# ---- synthetic truth: soft K-means on parcel spectra ---------------------------------------------------------------
F = np.array([p['f'] for p in parcels]); Fz = (F-F.mean(0))/F.std(0)
CROPS = ["Fallow / harvested", "Gram (Chana)", "Cotton", "Tur (Pigeon pea)", "Orange (orchard)"]
SHARE = [0.18, 0.15, 0.35, 0.22, 0.10]
score = Fz[:, 0] + 0.6*Fz[:, 3] + 0.3*Fz[:, 1] + rng.normal(0, 0.35, len(parcels))   # vigour + label noise
cuts = np.quantile(score, np.cumsum(SHARE)[:-1])
for i, p in enumerate(parcels):
    p['truth'] = CROPS[int(np.searchsorted(cuts, score[i]))]
    p['sown'] = p['truth'] != "Fallow / harvested"

STAGE = {"Gram (Chana)": ["Vegetative", "Branching"],
         "Cotton": ["Boll opening", "Picking"], "Tur (Pigeon pea)": ["Flowering", "Pod formation"],
         "Orange (orchard)": ["Perennial"], "Fallow / harvested": ["Not sown"]}
# ---- outputs -------------------------------------------------------------------------------------------------------
out = '/home/claude/derive/Derived'; os.makedirs(out, exist_ok=True)
parcels.sort(key=lambda p: (-round(p['cy'], 3), p['cx']))
feats = []
for i, p in enumerate(parcels, 1):
    p['id'] = f"AMR-P01-{i:04d}"; p['gat'] = f"{100 + i//3}/{1 + i % 3}"
    feats.append({"type": "Feature", "properties": {
        "parcel_id": p['id'], "survey_no": p['gat'], "village": "Pilot village 01", "taluka": "Pilot taluka", "district": "Amravati",
        "area_ha": round(p['area_ha'], 3), "source": "DERIVED from Sentinel-2 segmentation (2026-11-26) — not cadastral"},
        "geometry": {"type": "Polygon", "coordinates": [p['ring']]}})
json.dump({"type": "FeatureCollection", "name": "parcels_amravati_pilot01_DERIVED", "features": feats},
          open(f'{out}/parcels_amravati_pilot01_DERIVED.geojson', 'w'))

SWAP = {"Cotton": "Tur (Pigeon pea)", "Tur (Pigeon pea)": "Cotton", "Gram (Chana)": "Cotton",
        "Orange (orchard)": "Cotton", "Fallow / harvested": "Gram (Chana)"}
rows = []; inj = {}
for i, p in enumerate(parcels):
    t = p['truth']; decl = t; sown = 'Y' if p['sown'] else 'N'; area = p['area_ha']; kind = 'consistent'
    r = rng.random()
    if r < 0.10: decl = SWAP[t]; kind = 'crop_swap'
    elif r < 0.15 and t == "Fallow / harvested": decl = "Gram (Chana)"; sown = 'Y'; kind = 'fallow_declared_sown'
    elif r < 0.18: area = area*rng.uniform(1.3, 1.8); kind = 'area_inflated'
    elif r < 0.21 and t in ("Cotton", "Tur (Pigeon pea)"): decl = "Cotton + Tur (intercrop)"; kind = 'intercrop'
    if decl == "Fallow / harvested": decl = ""; sown = 'N'
    season = "Rabi 2026-27" if decl == "Gram (Chana)" or decl == "" else "Kharif 2026"
    inj[kind] = inj.get(kind, 0)+1
    rows.append({"dcs_id": f"DCS-AMR-{i+1:05d}", "parcel_id": p['id'], "survey_no": p['gat'], "village": "Pilot village 01",
                 "district": "Amravati", "season": season, "farmer_ref": f"FR-{rng.integers(10000, 99999)}",
                 "declared_crop": decl, "declared_sown": sown, "declared_area_ha": round(area, 2),
                 "declaration_date": f"2026-{rng.choice(['08','09','10','11'])}-{rng.integers(1, 28):02d}",
                 "longitude": round(p['cx'], 6), "latitude": round(p['cy'], 6),
                 "data_status": "SYNTHETIC test record — not a real DCS declaration"})
with open(f'{out}/dcs_records_amravati_pilot01_SYNTHETIC.csv', 'w', newline='') as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)

obs = []
sel = rng.permutation(len(parcels))[: int(len(parcels)*0.35)]
for j, i in enumerate(sorted(sel)):
    p = parcels[i]
    obs.append({"observation_id": f"OBS-{j+1:04d}", "parcel_id": p['id'], "observed_crop": p['truth'],
                "sown_status": "Sown" if p['sown'] else "Not sown", "growth_stage": rng.choice(STAGE[p['truth']]),
                "observation_date": f"2026-11-{rng.integers(24, 30)}", "observer": "Talathi (synthetic)",
                "longitude": round(p['cx'] + rng.normal(0, 2e-5), 6), "latitude": round(p['cy'] + rng.normal(0, 2e-5), 6),
                "data_status": "SYNTHETIC field observation — for model-training tests only"})
with open(f'{out}/field_observations_amravati_pilot01_SYNTHETIC.csv', 'w', newline='') as f:
    w = csv.DictWriter(f, fieldnames=list(obs[0])); w.writeheader(); w.writerows(obs)
from collections import Counter
print('truth', Counter(p['truth'] for p in parcels)); print('injected', inj); print('obs', len(obs))
print('area ha median', np.median([p['area_ha'] for p in parcels]), 'total', sum(p['area_ha'] for p in parcels))
