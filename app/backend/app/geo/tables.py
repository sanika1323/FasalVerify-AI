"""Tabular datasets (CSV, XLSX) and field photographs: real metadata only."""
from __future__ import annotations

import csv
import io
import re

LAT = re.compile(r"^(lat|latitude|y|lat_dd|gps_lat|latitude_dd)$", re.I)
LON = re.compile(r"^(lon|lng|long|longitude|x|lon_dd|gps_lon|gps_long|longitude_dd)$", re.I)


def _num(v):
    try:
        return float(str(v).strip())
    except (TypeError, ValueError):
        return None


def _summarise(header: list, rows_iter, max_points: int = 20000) -> dict:
    header = [str(h or "").strip() or f"column_{i + 1}" for i, h in enumerate(header)]
    li = next((i for i, h in enumerate(header) if LAT.match(h)), None)
    oi = next((i for i, h in enumerate(header) if LON.match(h)), None)
    n = 0; pts = []; sample = []
    keep = [i for i in range(min(len(header), 14)) if i not in (li, oi)]
    for r in rows_iter:
        n += 1
        if len(sample) < 5:
            sample.append([("" if v is None else str(v))[:60] for v in r[:12]])
        if li is not None and oi is not None and len(pts) < max_points and len(r) > max(li, oi):
            la, lo = _num(r[li]), _num(r[oi])
            if la is not None and lo is not None and -90 <= la <= 90 and -180 <= lo <= 180:
                pts.append((lo, la, {header[i]: (r[i] if i < len(r) else None) for i in keep}))
    out = {"columns": header[:200], "column_count": len(header), "row_count": n, "sample": sample}
    if li is not None and oi is not None:
        out["coordinate_columns"] = {"lat": header[li], "lon": header[oi]}
        out["points_with_coordinates"] = len(pts)
        if pts:
            xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
            out["bounds"] = [min(xs), min(ys), max(xs), max(ys)]
            out["points"] = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": p[2], "geometry": {"type": "Point", "coordinates": [p[0], p[1]]}} for p in pts[:5000]]}
    return out


def _csv_preamble(path: str):
    """Number of lines to skip before the header, e.g. the NASA POWER '-BEGIN HEADER- … -END HEADER-' block."""
    with open(path, "rb") as f:
        head = f.read(65536).decode("utf-8-sig", errors="replace")
    lines = head.split("\n")
    skip = 0; meta = []
    if lines and lines[0].strip().upper().startswith("-BEGIN HEADER-"):
        for i, ln in enumerate(lines):
            if ln.strip().upper().startswith("-END HEADER-"):
                skip = i + 1; meta = [x.strip() for x in lines[1:i] if x.strip()]
                break
    return skip, meta, "\n".join(lines[skip:])


def _dialect(text: str):
    try:
        return csv.Sniffer().sniff(text.split("\n", 20)[0] if text else ",", delimiters=",;\t|")
    except csv.Error:
        return csv.excel


def inspect_csv(path: str) -> dict:
    skip, preamble, text = _csv_preamble(path)
    dialect = _dialect(text)
    with open(path, newline="", encoding="utf-8-sig", errors="replace") as f:
        for _ in range(skip):
            f.readline()
        r = csv.reader(f, dialect)
        header = next(r, [])
        res = _summarise(header, r)
    res["delimiter"] = {",": "comma", ";": "semicolon", "\t": "tab", "|": "pipe"}.get(getattr(dialect, "delimiter", ","), "comma")
    if preamble:
        res["preamble"] = preamble[:40]
    return res


def read_table(path: str, ext: str) -> tuple[list, list]:
    """Whole table as (header, rows-as-dicts). Used by processing pipelines, not for inspection."""
    if ext == ".xlsx":
        import openpyxl
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        it = wb.worksheets[0].iter_rows(values_only=True)
        header = [str(h or "").strip() for h in (next(it, []) or [])]
        rows = [dict(zip(header, r)) for r in it]
        wb.close()
        return header, rows
    skip, _, text = _csv_preamble(path)
    dialect = _dialect(text)
    with open(path, newline="", encoding="utf-8-sig", errors="replace") as f:
        for _ in range(skip):
            f.readline()
        r = csv.reader(f, dialect)
        header = [h.strip() for h in next(r, [])]
        rows = [dict(zip(header, row)) for row in r if any(c.strip() for c in row)]
    return header, rows


def inspect_xlsx(path: str) -> dict:
    try:
        import openpyxl
    except ImportError:
        raise ValueError("Reading Excel files needs the 'openpyxl' package (pip install openpyxl).")
    try:
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    except Exception:
        raise ValueError("The file is not a readable Excel workbook.")
    ws = wb.worksheets[0]
    rows = ws.iter_rows(values_only=True)
    header = list(next(rows, []) or [])
    res = _summarise(header, (list(r) for r in rows))
    res["sheet"] = ws.title; res["sheets"] = len(wb.worksheets)
    wb.close()
    return res


def inspect_photo(path: str) -> dict:
    """Size and EXIF location/time of a field photograph."""
    try:
        from PIL import Image
    except ImportError:
        raise ValueError("Reading photographs needs the 'Pillow' package (pip install Pillow).")
    try:
        im = Image.open(path)
        w, h = im.size
        exif = im.getexif()
    except Exception:
        raise ValueError("The file is not a readable image.")
    out = {"width": w, "height": h, "format": im.format}
    gps = exif.get_ifd(0x8825) if exif else {}
    def dms(v, ref):
        try:
            d, m, s = [float(x) for x in v]
            val = d + m / 60 + s / 3600
            return -val if ref in ("S", "W") else val
        except Exception:
            return None
    if gps and 2 in gps and 4 in gps:
        lat = dms(gps[2], gps.get(1)); lon = dms(gps[4], gps.get(3))
        if lat is not None and lon is not None and (lat or lon):
            out["location"] = {"lat": lat, "lon": lon}
            out["bounds"] = [lon, lat, lon, lat]
    dt = exif.get(306) if exif else None
    try:
        sub = exif.get_ifd(0x8769)
        dt = sub.get(36867) or dt
    except Exception:
        pass
    if dt:
        out["taken_at"] = str(dt)
    make, model = (exif.get(271), exif.get(272)) if exif else (None, None)
    if make or model:
        out["camera"] = " ".join(str(x) for x in (make, model) if x).strip()
    return out
