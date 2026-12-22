"""SYNTHETIC field observations and DCS declarations keyed to amravati_pilot_farms.geojson (farm_id).
Same test rule as derive.py: hidden 'truth' crop from a vigour score (NDVI + 0.6·VH + 0.3·NDMI, z-scored, + noise σ=0.35)
cut at fixed shares; DCS copies the truth except for injected discrepancies. Seed 2026. TEST DATA ONLY."""
import json, csv, os, sys
import numpy as np, cv2
from load import load
rng = np.random.default_rng(2026)
SRC = sys.argv[1]; OUT = sys.argv[2]
b, scl, tci, vv, vh, info = load(); T = info.transform; H, W = scl.shape
eps = 1e-6
ndvi = (b['B08']-b['B04'])/(b['B08']+b['B04']+eps); ndmi = (b['B08']-b['B11'])/(b['B08']+b['B11']+eps)
vhdb = 10*np.log10(np.clip(vh, 1e-4, None)); valid = scl > 0
fc = json.load(open(SRC))
rows = []
for f in fc['features']:
    pr = f['properties']; ring = f['geometry']['coordinates'][0]
    pts = np.array([[(x-T.c)/T.a, (y-T.f)/T.e] for x, y in ring])
    m = np.zeros((H, W), np.uint8); cv2.fillPoly(m, [np.round(pts*8).astype(np.int32)], 1, shift=3)
    m = m.astype(bool) & valid
    if m.sum() < 2:
        continue
    rows.append({"p": pr, "f": [ndvi[m].mean(), vhdb[m].mean(), ndmi[m].mean()]})
F = np.array([r['f'] for r in rows]); Fz = (F-F.mean(0))/F.std(0)
CROPS = ["Fallow / harvested", "Gram (Chana)", "Cotton", "Tur (Pigeon pea)", "Orange (orchard)"]; SHARE = [0.18, 0.15, 0.35, 0.22, 0.10]
score = Fz[:, 0] + 0.6*Fz[:, 1] + 0.3*Fz[:, 2] + rng.normal(0, 0.35, len(rows))
cuts = np.quantile(score, np.cumsum(SHARE)[:-1])
SWAP = {"Cotton": "Tur (Pigeon pea)", "Tur (Pigeon pea)": "Cotton", "Gram (Chana)": "Cotton", "Orange (orchard)": "Cotton", "Fallow / harvested": "Gram (Chana)"}
STAGE = {"Gram (Chana)": ["Vegetative", "Branching"], "Cotton": ["Boll opening", "Picking"], "Tur (Pigeon pea)": ["Flowering", "Pod formation"], "Orange (orchard)": ["Perennial"], "Fallow / harvested": ["Not sown"]}
obs, dcs = [], []
for i, r in enumerate(rows):
    p = r['p']; t = CROPS[int(np.searchsorted(cuts, score[i]))]; sown = t != CROPS[0]
    decl, sd, area = t, 'Y' if sown else 'N', float(p.get('area_ha') or 0)
    x = rng.random()
    if x < 0.10: decl = SWAP[t]
    elif x < 0.15 and not sown: decl, sd = "Gram (Chana)", 'Y'
    elif x < 0.18: area *= rng.uniform(1.3, 1.8)
    elif x < 0.21 and t in ("Cotton", "Tur (Pigeon pea)"): decl = "Cotton + Tur (intercrop)"
    if decl == CROPS[0]: decl, sd = "", 'N'
    dcs.append({"dcs_id": f"DCS-{p['farm_id']}", "parcel_id": p['farm_id'], "village": p.get('village'), "district": "Amravati",
                "season": "Rabi 2026-27" if decl in ("", "Gram (Chana)") else "Kharif 2026", "declared_crop": decl, "declared_sown": sd,
                "declared_area_ha": round(area, 2), "longitude": p.get('lon'), "latitude": p.get('lat'),
                "data_status": "SYNTHETIC test record — not a real DCS declaration"})
    if rng.random() < 0.35:
        obs.append({"observation_id": f"OBS-{len(obs)+1:04d}", "parcel_id": p['farm_id'], "village": p.get('village'), "observed_crop": t,
                    "sown_status": "Sown" if sown else "Not sown", "growth_stage": rng.choice(STAGE[t]), "observation_date": f"2026-11-{rng.integers(24, 30)}",
                    "observer": "Talathi (synthetic)", "longitude": p.get('lon'), "latitude": p.get('lat'),
                    "data_status": "SYNTHETIC field observation — for model-training tests only"})
os.makedirs(OUT, exist_ok=True)
for name, data in (("dcs_records_pilot_farms_SYNTHETIC.csv", dcs), ("field_observations_pilot_farms_SYNTHETIC.csv", obs)):
    with open(f"{OUT}/{name}", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(data[0])); w.writeheader(); w.writerows(data)
from collections import Counter
print(len(rows), "farms with pixels;", len(obs), "observations;", Counter(o['observed_crop'] for o in obs))
