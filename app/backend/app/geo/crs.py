"""Coordinate reference systems used by the geospatial engine.

Supported now: geographic WGS 84 (EPSG:4326 and equivalents), Web Mercator (EPSG:3857) and every WGS 84 / UTM zone
(EPSG:32601–32660 north, 32701–32760 south). These cover GeoTIFF and vector data exported by Sentinel/Landsat tools,
drones, QGIS and most Indian state GIS portals. Anything else is reported clearly as unsupported — never guessed.

UTM uses the Krüger series to sixth order (Karney 2011), accurate to well under a millimetre inside a zone.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass

import numpy as np

A = 6378137.0                    # WGS 84
F = 1 / 298.257223563
K0 = 0.9996
R_MERC = 6378137.0


class UnsupportedCRS(ValueError):
    pass


@dataclass(frozen=True)
class CRS:
    kind: str                    # 'geographic' | 'webmercator' | 'utm'
    epsg: int
    zone: int = 0
    south: bool = False

    @property
    def name(self) -> str:
        if self.kind == "geographic":
            return "WGS 84 (geographic)"
        if self.kind == "webmercator":
            return "WGS 84 / Pseudo-Mercator"
        return f"WGS 84 / UTM zone {self.zone}{'S' if self.south else 'N'}"

    @property
    def units(self) -> str:
        return "degree" if self.kind == "geographic" else "metre"

    def to_dict(self) -> dict:
        return {"epsg": self.epsg, "name": self.name, "units": self.units}

    # ---- transforms (numpy arrays or scalars) --------------------------------------------------------------
    def to_lonlat(self, x, y):
        x = np.asarray(x, dtype="float64"); y = np.asarray(y, dtype="float64")
        if self.kind == "geographic":
            return x, y
        if self.kind == "webmercator":
            lon = np.degrees(x / R_MERC)
            lat = np.degrees(2 * np.arctan(np.exp(y / R_MERC)) - math.pi / 2)
            return lon, lat
        return _utm_inverse(x, y, self.zone, self.south)

    def from_lonlat(self, lon, lat):
        lon = np.asarray(lon, dtype="float64"); lat = np.asarray(lat, dtype="float64")
        if self.kind == "geographic":
            return lon, lat
        if self.kind == "webmercator":
            lat_c = np.clip(lat, -85.05112878, 85.05112878)
            return R_MERC * np.radians(lon), R_MERC * np.log(np.tan(math.pi / 4 + np.radians(lat_c) / 2))
        return _utm_forward(lon, lat, self.zone, self.south)


WGS84 = CRS("geographic", 4326)
WEB_MERCATOR = CRS("webmercator", 3857)

_GEOGRAPHIC_WGS84 = {4326, 4979, 4978, 4030, 9057}      # codes that mean WGS 84 lon/lat for our purposes


def from_epsg(code: int) -> CRS:
    code = int(code)
    if code in _GEOGRAPHIC_WGS84:
        return WGS84
    if code in (3857, 900913, 3785, 102100, 102113):
        return WEB_MERCATOR
    if 32601 <= code <= 32660:
        return CRS("utm", code, code - 32600, False)
    if 32701 <= code <= 32760:
        return CRS("utm", code, code - 32700, True)
    raise UnsupportedCRS(f"EPSG:{code} is not supported yet. Reproject the file to WGS 84 (EPSG:4326) or WGS 84 / UTM and upload it again.")


def from_wkt(wkt: str) -> CRS:
    """Recognise a CRS from WKT (shapefile .prj, GeoPackage definition, etc.)."""
    if not wkt or not wkt.strip():
        raise UnsupportedCRS("The file has no coordinate reference system.")
    w = wkt.strip()
    # The outermost AUTHORITY / ID is the last one in WKT1 and the last ID in WKT2.
    m = re.findall(r'(?:AUTHORITY|ID)\[\s*"EPSG"\s*,\s*"?(\d+)"?\s*\]', w, re.I)
    head = w.split("[", 1)[0].upper()
    if m:
        try:
            return from_epsg(int(m[-1]))
        except UnsupportedCRS:
            if head not in ("PROJCS", "PROJCRS", "PROJECTEDCRS"):
                raise
    z = re.search(r"UTM[ _]?zone[ _]?(\d{1,2})\s*([NS])?", w, re.I)
    is_wgs84 = re.search(r"WGS[ _]?(19)?84", w, re.I) is not None
    if z and is_wgs84:
        zone = int(z.group(1)); south = (z.group(2) or "N").upper() == "S"
        if 1 <= zone <= 60:
            return CRS("utm", (32700 if south else 32600) + zone, zone, south)
    if re.search(r"Pseudo[ _-]?Mercator|Popular Visualisation|Web[ _]?Mercator", w, re.I):
        return WEB_MERCATOR
    if head in ("GEOGCS", "GEOGCRS", "GEODCRS", "GEOGRAPHICCRS") and is_wgs84:
        return WGS84
    name = re.search(r'^\w+\[\s*"([^"]+)"', w)
    raise UnsupportedCRS(f"The coordinate system {('“' + name.group(1) + '”') if name else ''} is not supported yet. "
                         "Reproject the file to WGS 84 (EPSG:4326) or WGS 84 / UTM and upload it again.")


def from_geojson_crs(obj: dict | None) -> CRS:
    """GeoJSON is WGS 84 by definition; old files may carry a 'crs' member."""
    if not obj:
        return WGS84
    name = str((obj.get("properties") or {}).get("name", ""))
    if "CRS84" in name.upper():
        return WGS84
    m = re.search(r"EPSG:{1,2}(\d+)", name, re.I)
    if m:
        return from_epsg(int(m.group(1)))
    raise UnsupportedCRS(f"Unrecognised GeoJSON crs “{name}”.")


# ---- UTM (Krüger series) ------------------------------------------------------------------------------------
_n = F / (2 - F)
_A1 = A / (1 + _n) * (1 + _n**2 / 4 + _n**4 / 64 + _n**6 / 256)
_alpha = [
    _n / 2 - 2 * _n**2 / 3 + 5 * _n**3 / 16 + 41 * _n**4 / 180 - 127 * _n**5 / 288 + 7891 * _n**6 / 37800,
    13 * _n**2 / 48 - 3 * _n**3 / 5 + 557 * _n**4 / 1440 + 281 * _n**5 / 630 - 1983433 * _n**6 / 1935360,
    61 * _n**3 / 240 - 103 * _n**4 / 140 + 15061 * _n**5 / 26880 + 167603 * _n**6 / 181440,
    49561 * _n**4 / 161280 - 179 * _n**5 / 168 + 6601661 * _n**6 / 7257600,
    34729 * _n**5 / 80640 - 3418889 * _n**6 / 1995840,
    212378941 * _n**6 / 319334400,
]
_beta = [
    _n / 2 - 2 * _n**2 / 3 + 37 * _n**3 / 96 - _n**4 / 360 - 81 * _n**5 / 512 + 96199 * _n**6 / 604800,
    _n**2 / 48 + _n**3 / 15 - 437 * _n**4 / 1440 + 46 * _n**5 / 105 - 1118711 * _n**6 / 3870720,
    17 * _n**3 / 480 - 37 * _n**4 / 840 - 209 * _n**5 / 4480 + 5569 * _n**6 / 90720,
    4397 * _n**4 / 161280 - 11 * _n**5 / 504 - 830251 * _n**6 / 7257600,
    4583 * _n**5 / 161280 - 108847 * _n**6 / 3991680,
    20648693 * _n**6 / 638668800,
]
_e = math.sqrt(F * (2 - F))


def _utm_forward(lon, lat, zone, south):
    lon0 = math.radians((zone - 1) * 6 - 180 + 3)
    phi = np.radians(lat); lam = np.radians(lon) - lon0
    t = np.sinh(np.arctanh(np.sin(phi)) - _e * np.arctanh(_e * np.sin(phi)))
    xi_p = np.arctan2(t, np.cos(lam))
    eta_p = np.arctanh(np.sin(lam) / np.sqrt(1 + t * t))
    xi = xi_p.copy(); eta = eta_p.copy()
    for j, a in enumerate(_alpha, start=1):
        xi = xi + a * np.sin(2 * j * xi_p) * np.cosh(2 * j * eta_p)
        eta = eta + a * np.cos(2 * j * xi_p) * np.sinh(2 * j * eta_p)
    x = 500000.0 + K0 * _A1 * eta
    y = K0 * _A1 * xi + (10000000.0 if south else 0.0)
    return x, y


def _utm_inverse(x, y, zone, south):
    lon0 = math.radians((zone - 1) * 6 - 180 + 3)
    xi = (y - (10000000.0 if south else 0.0)) / (K0 * _A1)
    eta = (x - 500000.0) / (K0 * _A1)
    xi_p = xi.copy(); eta_p = eta.copy()
    for j, b in enumerate(_beta, start=1):
        xi_p = xi_p - b * np.sin(2 * j * xi) * np.cosh(2 * j * eta)
        eta_p = eta_p - b * np.cos(2 * j * xi) * np.sinh(2 * j * eta)
    tau_p = np.sin(xi_p) / np.sqrt(np.sinh(eta_p) ** 2 + np.cos(xi_p) ** 2)
    lam = np.arctan2(np.sinh(eta_p), np.cos(xi_p))
    tau = tau_p.copy()
    for _ in range(5):                       # Newton iteration for conformal → geodetic latitude
        sig = np.sinh(_e * np.arctanh(_e * tau / np.sqrt(1 + tau * tau)))
        tp = tau * np.sqrt(1 + sig * sig) - sig * np.sqrt(1 + tau * tau)
        dtau = (tau_p - tp) / np.sqrt(1 + tp * tp) * (1 + (1 - _e**2) * tau * tau) / ((1 - _e**2) * np.sqrt(1 + tau * tau))
        tau = tau + dtau
    return np.degrees(lam + lon0), np.degrees(np.arctan(tau))


def utm_zone_for(lon: float, lat: float) -> CRS:
    zone = int((lon + 180) // 6) + 1
    return from_epsg((32700 if lat < 0 else 32600) + max(1, min(60, zone)))


def transform(src: CRS, dst: CRS, x, y):
    if src == dst:
        return np.asarray(x, dtype="float64"), np.asarray(y, dtype="float64")
    lon, lat = src.to_lonlat(x, y)
    return dst.from_lonlat(lon, lat)
