"""System definitions created on first start: roles, permissions and the integration registry.

The application ships with no geographic, agricultural or user data. Everything else is created
by people using the product (accounts, workspaces, zones, uploads).
"""
from __future__ import annotations

from .db import db
from .rbac import seed_rbac


def seed_reference_data() -> None:
    seed_rbac()


def seed_integrations(cfg) -> None:
    def status(v):
        return "configured" if v else "not_configured"
    rows = [
        ("ds_s1", "Sentinel-1 SAR (Copernicus)", "satellite", status(cfg.copernicus_client_id), "ESA Copernicus Data Space Ecosystem"),
        ("ds_s2", "Sentinel-2 MSI L2A (Copernicus)", "satellite", status(cfg.copernicus_client_id), "ESA Copernicus Data Space Ecosystem"),
        ("ds_dcs", "Digital Crop Survey records", "government", "configured" if cfg.dcs_endpoint else "not_configured",
         "Requires a data-sharing agreement with the State Revenue/Agriculture Department"),
        ("ds_cadastral", "Cadastral parcel boundaries", "government", "configured" if cfg.cadastral_endpoint else "not_configured",
         "Requires a data-sharing agreement with the land-records authority"),
        ("ds_weather", "Weather & rainfall", "weather", status(cfg.weather_endpoint), "Provider to be decided"),
        ("ds_idp", "Institutional identity provider (OIDC)", "identity", status(cfg.oidc_issuer), "Government SSO or Keycloak"),
        ("ds_objects", "S3-compatible object storage", "storage", status(cfg.object_store_endpoint), "Raster and evidence storage"),
        ("ds_llm", "LLM endpoint for FasalAgent", "ai", status(cfg.llm_endpoint), "Hosting and data terms to be approved"),
        ("ds_smtp", "Email delivery (SMTP)", "identity", status(cfg.smtp_host), "Invitation and password-reset emails"),
    ]
    for i, name, kind, st, prov in rows:
        db.insert("data_sources", {"id": i, "name": name, "kind": kind, "status": st, "config": "{}", "provenance": prov,
                                   "last_success_at": None, "last_attempt_at": None,
                                   "last_error": None})


