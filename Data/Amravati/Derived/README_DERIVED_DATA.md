# Derived and synthetic test data — Amravati Pilot 01

These files were generated from the Sentinel-2 (2026-11-26) and Sentinel-1 (2026-12-01) scenes in this folder.
**They are test data, not official records.**

| File | What it is | Status |
|---|---|---|
| `parcels_amravati_pilot01_DERIVED.geojson` | 845 field-like polygons (median 1.67 ha, 1,724 ha in total) from image segmentation. Villages, water, roads and canals are excluded. | **Derived** from imagery. Not cadastral boundaries. |
| `dcs_records_amravati_pilot01_SYNTHETIC.csv` | One crop declaration per parcel (crop, sown status, area, season). | **Synthetic.** It includes deliberate discrepancies. |
| `field_observations_amravati_pilot01_SYNTHETIC.csv` | 295 observations (35 % of parcels): observed crop, sown status and growth stage, with a geotag. | **Synthetic.** Used as training labels for testing. |

## How the parcels were made
1. Red, NIR and SWIR-1 are stretched (2–98 %) and smoothed with mean-shift.
2. Felzenszwalb graph segmentation runs on them together with NDVI (scale 150, minimum segment size 60 px ≈ 0.6 ha).
3. A segment is dropped if it is:
   - water (NDWI > 0.05);
   - built-up (NDBI > 0.05 and NDVI < 0.3);
   - thinner than 3 px (roads and canals);
   - smaller than 0.3 ha;
   - more than 10 % NoData.
4. The outlines are simplified with Douglas–Peucker (1 px) and written in WGS 84.

## How the synthetic labels were made (a test rule, not agronomy)
- **Vigour score.** Each parcel gets NDVI + 0.6·VH(dB) + 0.3·NDMI (z-scored), plus Gaussian noise with σ = 0.35.
- **Hidden "truth" crop.** Parcels are ranked by vigour score and cut into fixed shares:
  - Fallow/harvested 18 %
  - Gram 15 %
  - Cotton 35 %
  - Tur 22 %
  - Orange orchard 10 %
- **DCS declarations** copy the hidden truth, except for these deliberate discrepancies:
  - about 10 % crop swaps (Cotton↔Tur, Gram→Cotton, Orange→Cotton, Fallow→Gram);
  - fallow parcels declared as sown;
  - area inflated by 30–80 %;
  - declared intercrop (Cotton + Tur).
- **Field observations** are the hidden truth for a random 35 % of parcels.

Because the labels come from the same imagery, a model trained on them will look better than it would on real
ground truth. Use these files to test the pipeline, the user interface and the agent workflow. Replace them with
real cadastral parcels, real DCS exports and real Talathi observations before drawing any conclusions.

## Reproduce
`python method/derive.py` (needs numpy, opencv-python, scikit-image and scikit-learn, plus the app's `backend` on `sys.path` to read the TIFFs).
The random seed is 2026.

## Soil folder
`Soil/*.tif` declare a whole-world grid of 159,246 × 58,034 px, but they contain **no pixel data**: every strip is empty.
Re-export them clipped to the pilot area. For example, from SoilGrids use the bounding box 77.615–77.661 E, 20.896–20.936 N.
