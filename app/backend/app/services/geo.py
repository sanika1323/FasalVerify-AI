"""Geography: search, boundaries and administrative hierarchy.

Nothing is pre-loaded. Places are resolved on demand from the configured provider and cached in
`administrative_areas` under provider-stable identifiers (for OpenStreetMap: `osm:R<relation id>`).

Default provider: OpenStreetMap services (internet access required)
  * Photon (komoot)      - search-as-you-type suggestions
  * Nominatim            - boundary geometry and address hierarchy (max. 1 request/second)
  * Overpass API         - lists the administrative units inside a region
Data (c) OpenStreetMap contributors, available under the Open Database Licence (ODbL).

`FV_GEO_PROVIDER=fixture:<path.json>` swaps in a local file. It is used by the automated tests only.
"""
from __future__ import annotations

import json
import math
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from ..config import settings
from ..db import db, dumps, loads
from ..util import now_iso

ATTRIBUTION = "© OpenStreetMap contributors (ODbL)"
LEVELS = json.loads((Path(__file__).resolve().parent.parent / "geo_levels.json").read_text(encoding="utf-8"))
LEVEL_ORDER = ["country", "state", "district", "subdistrict", "village"]
CACHE_DAYS = 30


class GeoUnavailable(Exception):
    """The geography provider could not be reached or returned an unusable answer."""


def country_cfg(cc: str | None) -> dict:
    base = LEVELS["default"]
    over = LEVELS.get((cc or "").lower(), {})
    return {k: {**base.get(k, {}), **over.get(k, {})} if isinstance(base.get(k), dict) else over.get(k, base.get(k)) for k in set(base) | set(over)}


def level_label(level: str, cc: str | None) -> str:
    if level == "coordinate":
        return "Coordinates"
    return country_cfg(cc)["labels"].get(level, level.replace("_", " ").title())


# ------------------------------------------------------------------ geometry helpers
def _dp(points: list, tol: float) -> list:
    """Douglas-Peucker simplification for one ring/line (iterative)."""
    if len(points) < 5:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = points[a][0], points[a][1]
        bx, by = points[b][0], points[b][1]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy) or 1e-12
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = points[i][0], points[i][1]
            d = abs(dy * px - dx * py + bx * ay - by * ax) / norm if (dx or dy) else math.hypot(px - ax, py - ay)
            if d > best:
                best, idx = d, i
        if best > tol and idx > 0:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    out = [p for p, k in zip(points, keep) if k]
    return out if len(out) >= 4 else points[:1] + points[len(points) // 3: len(points) // 3 + 1] + points[2 * len(points) // 3: 2 * len(points) // 3 + 1] + points[-1:]


def _ring_area(r: list) -> float:
    return abs(sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1))) / 2


def simplify(geom: dict | None, bbox: list | None) -> dict | None:
    """Keep boundaries light enough to draw on a globe (roughly 1/1500 of the region's size)."""
    if not geom or geom.get("type") not in ("Polygon", "MultiPolygon"):
        return geom
    if bbox:
        tol = max(bbox[2] - bbox[0], bbox[3] - bbox[1]) / 1500
    else:
        tol = 0.001
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    out = []
    for poly in polys:
        rings = [_dp(r, tol) for r in poly]
        if not rings or len(rings[0]) < 4 or _ring_area(rings[0]) < (tol * 6) ** 2:
            continue
        out.append([r for r in rings if len(r) >= 4])
    if not out:
        return geom
    return {"type": "Polygon", "coordinates": out[0]} if len(out) == 1 else {"type": "MultiPolygon", "coordinates": out}


def _center_of(bbox: list | None) -> dict | None:
    if not bbox:
        return None
    return {"lon": (bbox[0] + bbox[2]) / 2, "lat": (bbox[1] + bbox[3]) / 2}


# ------------------------------------------------------------------ providers
class OsmProvider:
    name = "osm"

    def __init__(self):
        self._lock = threading.Lock()
        self._last_nominatim = 0.0

    def _get(self, url: str, data: bytes | None = None, timeout: float = 20) -> Any:
        ua = f"FasalVerify-AI/1.0 (geospatial workspaces; {settings.geo_contact or 'contact not configured'})"
        req = urllib.request.Request(url, data=data, headers={"User-Agent": ua, "Accept": "application/json", "Accept-Language": "en"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
            raise GeoUnavailable(f"{urllib.parse.urlparse(url).hostname}: {e}") from e

    # Photon: suggestions while typing
    def search(self, q: str, level: str | None, bbox: list | None, limit: int) -> list[dict]:
        layers = {"country": ["country"], "state": ["state"], "district": ["county", "state"], "subdistrict": ["county", "city", "district"],
                  "village": ["city", "district", "locality"]}.get(level or "", ["country", "state", "county", "city", "district", "locality"])
        params = [("q", q), ("limit", str(min(limit * 2, 20))), ("lang", "en")] + [("layer", l) for l in layers]
        if bbox:
            params.append(("bbox", ",".join(f"{v:.5f}" for v in bbox)))
        data = self._get(f"{settings.geo_search_url}?{urllib.parse.urlencode(params)}", timeout=12)
        out, seen = [], set()
        for f in data.get("features", []):
            p = f.get("properties", {})
            if not p.get("osm_id") or not p.get("name"):
                continue
            aid = f"osm:{p.get('osm_type', 'N')}{p['osm_id']}"
            if aid in seen:
                continue
            seen.add(aid)
            t = p.get("type", "")
            lvl = {"country": "country", "state": "state", "county": "district", "city": "village", "district": "village", "locality": "village"}.get(t, "other")
            if lvl == "district" and (p.get("countrycode") or "").lower() == "in" and p.get("osm_value") == "administrative" and p.get("county") is None:
                lvl = "district"
            ext = p.get("extent")  # [west, north, east, south]
            bb = [ext[0], ext[3], ext[2], ext[1]] if ext and len(ext) == 4 else None
            lon, lat = (f.get("geometry", {}).get("coordinates") or [None, None])[:2]
            parents = [p.get(k) for k in ("county", "state", "country") if p.get(k) and p.get(k) != p["name"]]
            out.append({"id": aid, "name": p["name"], "level": lvl, "country_code": (p.get("countrycode") or "").lower() or None,
                        "parents_text": ", ".join(parents), "bbox": bb, "center": {"lat": lat, "lon": lon} if lat is not None else _center_of(bb),
                        "has_boundary": p.get("osm_type") == "R"})
            if len(out) >= limit:
                break
        return out

    # Nominatim: boundary + hierarchy for one place
    def lookup(self, area_id: str) -> dict:
        m = re.fullmatch(r"osm:([NWR])(\d+)", area_id)
        if not m:
            raise GeoUnavailable("Unknown place identifier")
        with self._lock:                                   # Nominatim usage policy: max 1 request per second
            wait = 1.1 - (time.monotonic() - self._last_nominatim)
            if wait > 0:
                time.sleep(wait)
            self._last_nominatim = time.monotonic()
            params = {"osm_ids": f"{m.group(1)}{m.group(2)}", "format": "geojson", "polygon_geojson": 1, "polygon_threshold": 0.0005,
                      "addressdetails": 1, "extratags": 1, "namedetails": 1, "accept-language": "en"}
            if settings.geo_contact:
                params["email"] = settings.geo_contact
            data = self._get(f"{settings.geo_lookup_url}?{urllib.parse.urlencode(params)}", timeout=30)
        feats = data.get("features") or []
        if not feats:
            raise LookupError("Place not found")
        f = feats[0]
        p = f.get("properties", {})
        addr = p.get("address") or {}
        cc = (addr.get("country_code") or "").lower() or None
        cfg = country_cfg(cc)
        admin_level = (p.get("extratags") or {}).get("admin_level")
        level = cfg["osm_admin_level"].get(str(admin_level)) if admin_level else None
        level = level or cfg["nominatim_addresstype"].get(p.get("addresstype") or "", "other")
        bbox = f.get("bbox")
        names = p.get("namedetails") or {}
        name = names.get("name:en") or p.get("name") or (p.get("display_name") or "").split(",")[0]
        parents = []
        for key in ("country", "state", "state_district", "county", "municipality", "city", "town", "village"):
            v = addr.get(key)
            lv = cfg["nominatim_addresstype"].get(key)
            if v and v != name and lv and LEVEL_ORDER.index(lv) < (LEVEL_ORDER.index(level) if level in LEVEL_ORDER else 99):
                parents.append({"name": v, "level": lv})
        return {"id": area_id, "provider": "osm", "provider_ref": f"{m.group(1)}{m.group(2)}", "name": name,
                "local_name": names.get("name") if names.get("name") != name else None, "level": level,
                "admin_level": int(admin_level) if str(admin_level or "").isdigit() else None, "country_code": cc,
                "parents": parents, "bbox": bbox, "center": _center_of(bbox), "geometry": simplify(f.get("geometry"), bbox)}

    # Overpass: administrative units directly below a region
    def children(self, area: dict) -> list[dict]:
        m = re.fullmatch(r"osm:R(\d+)", area["id"])
        if not m:
            return []
        rule = country_cfg(area.get("country_code"))["children"].get(area["level"])
        if not rule:
            return []
        rid = m.group(1)
        if "admin_level" in rule:
            q = (f'[out:json][timeout:40];rel({rid});map_to_area->.a;'
                 f'rel(area.a)["boundary"="administrative"]["admin_level"="{int(rule["admin_level"])}"];out tags center;')
        else:
            places = re.sub(r"[^a-z|_]", "", rule["place"])
            q = f'[out:json][timeout:40];rel({rid});map_to_area->.a;node(area.a)["place"~"^({places})$"];out body 600;'
        data = self._get(settings.geo_overpass_url, data=urllib.parse.urlencode({"data": q}).encode(), timeout=60)
        cfg = country_cfg(area.get("country_code"))
        child_level = LEVEL_ORDER[LEVEL_ORDER.index(area["level"]) + 1] if area["level"] in LEVEL_ORDER[:-1] else "other"
        out = []
        for el in data.get("elements", []):
            tags = el.get("tags") or {}
            name = tags.get("name:en") or tags.get("name")
            if not name:
                continue
            c = el.get("center") or ({"lat": el.get("lat"), "lon": el.get("lon")} if el.get("lat") is not None else None)
            lvl = cfg["osm_admin_level"].get(tags.get("admin_level", ""), child_level) if el["type"] == "relation" else "village"
            out.append({"id": f"osm:{el['type'][0].upper()}{el['id']}", "provider": "osm", "provider_ref": f"{el['type'][0].upper()}{el['id']}",
                        "name": name, "local_name": tags.get("name") if tags.get("name") != name else None, "level": lvl,
                        "admin_level": int(tags["admin_level"]) if str(tags.get("admin_level", "")).isdigit() else None,
                        "country_code": area.get("country_code"), "center": c, "has_boundary": el["type"] == "relation"})
        return sorted(out, key=lambda a: a["name"].lower())


class FixtureProvider:
    """Reads places from a local JSON file. Used by the automated tests; never the default."""
    name = "fixture"

    def __init__(self, path: str):
        self.areas = {a["id"]: a for a in json.loads(Path(path).read_text(encoding="utf-8"))["areas"]}

    def search(self, q, level, bbox, limit):
        ql = q.lower()
        res = []
        for a in self.areas.values():
            if ql in a["name"].lower() and (not level or a["level"] == level):
                if bbox and a.get("center") and not (bbox[0] <= a["center"]["lon"] <= bbox[2] and bbox[1] <= a["center"]["lat"] <= bbox[3]):
                    continue
                res.append({"id": a["id"], "name": a["name"], "level": a["level"], "country_code": a.get("country_code"),
                            "parents_text": ", ".join(p["name"] for p in reversed(a.get("parents", []))), "bbox": a.get("bbox"),
                            "center": a.get("center"), "has_boundary": bool(a.get("geometry"))})
        return res[:limit]

    def lookup(self, area_id):
        if area_id not in self.areas:
            raise LookupError("Place not found")
        return {"provider": "fixture", "provider_ref": area_id, "local_name": None, "admin_level": None, **self.areas[area_id]}

    def children(self, area):
        return [{"provider": "fixture", "provider_ref": a["id"], "local_name": None, "admin_level": None, "has_boundary": bool(a.get("geometry")), **a}
                for a in self.areas.values() if a.get("parent_id") == area["id"]]


_provider = None


def provider():
    global _provider
    if _provider is None:
        spec = settings.geo_provider
        _provider = FixtureProvider(spec.split(":", 1)[1]) if spec.startswith("fixture:") else OsmProvider()
    return _provider


# ------------------------------------------------------------------ service API used by the routes
_search_cache: dict[tuple, tuple[float, list]] = {}
_COORD = re.compile(r"^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$")


def _row_to_area(r: dict, with_geometry: bool) -> dict:
    cc = r.get("country_code")
    out = {"id": r["id"], "name": r["name"], "local_name": r.get("local_name"), "level": r["level"], "level_label": level_label(r["level"], cc),
           "admin_level": r.get("admin_level"), "country_code": cc, "parent_id": r.get("parent_id"), "parents": loads(r.get("parents"), []),
           "bbox": loads(r.get("bbox"), None), "center": {"lat": r["center_lat"], "lon": r["center_lon"]} if r.get("center_lat") is not None else None,
           "has_boundary": "Polygon" in (r.get("geometry") or ""), "provider": r["provider"], "attribution": ATTRIBUTION if r["provider"] == "osm" else None}
    if with_geometry:
        out["geometry"] = loads(r.get("geometry"), None)
    return out


def _upsert(a: dict, parent: dict | None = None) -> None:
    existing = db.one("SELECT parent_id, parents, geometry FROM administrative_areas WHERE id=:id", {"id": a["id"]})
    parents = a.get("parents")
    if parent is not None:
        parents = loads(dumps(parent.get("parents") or []), []) + [{"id": parent["id"], "name": parent["name"], "level": parent["level"]}]
    row = {"id": a["id"], "provider": a.get("provider", provider().name), "provider_ref": a.get("provider_ref") or a["id"], "name": a["name"],
           "local_name": a.get("local_name"), "level": a.get("level") or "other", "admin_level": a.get("admin_level"),
           "country_code": a.get("country_code"),
           "parent_id": (parent or {}).get("id") or a.get("parent_id") or (existing or {}).get("parent_id"),
           "parents": dumps(parents if parents else loads((existing or {}).get("parents"), [])),
           "bbox": dumps(a["bbox"]) if a.get("bbox") else None,
           "center_lat": (a.get("center") or {}).get("lat"), "center_lon": (a.get("center") or {}).get("lon"),
           "geometry": dumps(a["geometry"]) if a.get("geometry") else (existing or {}).get("geometry"), "fetched_at": now_iso()}
    if existing:
        sets = ", ".join(f"{k}=:{k}" for k in row if k != "id")
        db.execute(f"UPDATE administrative_areas SET {sets} WHERE id=:id", row)
    else:
        db.insert("administrative_areas", row)


def search(q: str, level: str | None = None, within: str | None = None, limit: int = 8) -> list[dict]:
    q = q.strip()
    m = _COORD.match(q)
    if m:
        lat, lon = float(m.group(1)), float(m.group(2))
        if -90 <= lat <= 90 and -180 <= lon <= 180:
            return [{"id": f"coord:{lat:.5f},{lon:.5f}", "name": f"{lat:.5f}, {lon:.5f}", "level": "coordinate", "level_label": "Coordinates",
                     "country_code": None, "parents_text": "Latitude, longitude", "bbox": [lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05],
                     "center": {"lat": lat, "lon": lon}, "has_boundary": False}]
    bbox = None
    if within:
        w = get_area(within, with_geometry=False)
        bbox = w.get("bbox")
    key = (q.lower(), level, tuple(bbox) if bbox else None, limit)
    hit = _search_cache.get(key)
    if hit and time.time() - hit[0] < 600:
        return hit[1]
    res = provider().search(q, level, bbox, limit)
    for r in res:
        r["level_label"] = level_label(r["level"], r.get("country_code"))
    if len(_search_cache) > 500:
        _search_cache.clear()
    _search_cache[key] = (time.time(), res)
    return res


def get_area(area_id: str, with_geometry: bool = True) -> dict:
    if area_id.startswith("coord:"):
        lat, lon = (float(v) for v in area_id[6:].split(","))
        return {"id": area_id, "name": f"{lat:.5f}, {lon:.5f}", "level": "coordinate", "level_label": "Coordinates", "parents": [],
                "bbox": [lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05], "center": {"lat": lat, "lon": lon}, "has_boundary": False,
                "geometry": None, "country_code": None, "provider": "coordinates"}
    r = db.one("SELECT * FROM administrative_areas WHERE id=:id", {"id": area_id})
    fresh = r and r.get("geometry") and r["fetched_at"] > _days_ago(CACHE_DAYS)
    if not fresh:
        a = provider().lookup(area_id)
        _upsert(a)
        r = db.one("SELECT * FROM administrative_areas WHERE id=:id", {"id": area_id})
    return _row_to_area(r, with_geometry)


def children(area_id: str) -> list[dict]:
    parent = get_area(area_id, with_geometry=False)
    kids = provider().children(parent)
    with db.transaction():
        for k in kids:
            _upsert(k, parent=parent)
    return [{"id": k["id"], "name": k["name"], "local_name": k.get("local_name"), "level": k["level"],
             "level_label": level_label(k["level"], k.get("country_code")), "center": k.get("center"),
             "has_boundary": k.get("has_boundary", False)} for k in kids]


def _days_ago(n: int) -> str:
    from datetime import datetime, timedelta, timezone
    return (datetime.now(timezone.utc) - timedelta(days=n)).isoformat()
