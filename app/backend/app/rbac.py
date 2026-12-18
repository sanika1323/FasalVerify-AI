"""Roles, permissions and geography-based access scoping."""
from __future__ import annotations

from dataclasses import dataclass, field

from .db import db

# (id, module, description)
PERMISSIONS = [
    ("dashboard.view", "Overview", "View the Intelligence Dashboard"),
    ("dashboard.templates", "Overview", "Create and publish dashboard templates for roles"),
    ("geo.view", "Geospatial", "View maps, parcels and satellite information"),
    ("crops.view", "Agricultural Intelligence", "View crop intelligence"),
    ("cases.view", "Verification", "View verification cases and evidence"),
    ("cases.decide", "Verification", "Approve worklists and record case decisions"),
    ("field.submit", "Verification", "Submit field observations for assigned parcels"),
    ("agents.view", "AI Operations", "View FasalAgent runs and traces"),
    ("reports.view", "Reporting", "View and export approved reports"),
    ("users.view", "Administration", "View users and their access history"),
    ("users.manage", "Administration", "Invite, edit, deactivate users and assign roles and jurisdictions"),
    ("roles.manage", "Administration", "Change which permissions each role has"),
    ("data_sources.manage", "Administration", "Configure data sources and integrations"),
    ("models.view", "Model Governance", "View the model registry"),
    ("models.approve", "Model Governance", "Approve model promotion (two-person rule)"),
    ("audit.view", "Governance", "View the audit trail"),
    ("system.view", "Governance", "View system health"),
    ("settings.manage", "Governance", "Change organisation-wide settings and thresholds"),
]

ROLES = {
    "state_admin": ("Platform Administrator", "Organisation-wide administration: users, roles, data sources and the audit trail.",
                    ["dashboard.view", "dashboard.templates", "geo.view", "crops.view", "cases.view", "agents.view", "reports.view",
                     "users.view", "users.manage", "roles.manage", "data_sources.manage", "models.view", "models.approve",
                     "audit.view", "system.view", "settings.manage"]),
    "district_officer": ("District Agriculture Officer", "Reviews cases, approves worklists and records decisions for a district.",
                         ["dashboard.view", "geo.view", "crops.view", "cases.view", "cases.decide", "agents.view", "reports.view", "users.view"]),
    "talathi": ("Talathi / Field Verification Officer", "Verifies assigned parcels in the field.",
                ["dashboard.view", "geo.view", "cases.view", "field.submit"]),
    "auditor": ("Auditor", "Independent, read-only review of evidence and the audit trail.",
                ["dashboard.view", "geo.view", "crops.view", "cases.view", "agents.view", "reports.view", "models.view", "audit.view", "system.view"]),
    "ml_lead": ("ML Lead", "Owns model training, evaluation and proposes releases.",
                ["dashboard.view", "geo.view", "crops.view", "agents.view", "models.view", "models.approve", "system.view", "data_sources.manage"]),
    "product_owner": ("Product Owner", "Owns the product and co-approves model releases.",
                      ["dashboard.view", "geo.view", "crops.view", "cases.view", "agents.view", "reports.view", "models.view", "models.approve", "system.view"]),
    "explorer": ("Explorer", "Self-registered account with read-only access until an administrator grants an official role.",
                 ["dashboard.view", "geo.view", "crops.view", "cases.view", "reports.view"]),
}

PLATFORM_ADMIN_ROLE = "state_admin"   # granted automatically only to the very first account

LEVELS = ("state", "district", "taluka", "village")


def ensure_rbac() -> None:
    """Add permissions and roles introduced after the database was created. Existing roles are left
    untouched so permission edits made by administrators are never overwritten."""
    have_p = {r["id"] for r in db.all("SELECT id FROM permissions")}
    for pid, module, desc in PERMISSIONS:
        if pid not in have_p:
            db.insert("permissions", {"id": pid, "module": module, "description": desc})
    have_r = {r["id"] for r in db.all("SELECT id FROM roles")}
    for rid, (name, desc, perms) in ROLES.items():
        if rid in have_r:
            db.execute("UPDATE roles SET name=:n, description=:d WHERE id=:id AND is_system=1", {"n": name, "d": desc, "id": rid})
        if rid not in have_r:
            db.insert("roles", {"id": rid, "name": name, "description": desc, "is_system": 1})
            for pid in perms:
                db.insert("role_permissions", {"role_id": rid, "permission_id": pid})


def seed_rbac() -> None:
    for pid, module, desc in PERMISSIONS:
        db.insert("permissions", {"id": pid, "module": module, "description": desc})
    for rid, (name, desc, perms) in ROLES.items():
        db.insert("roles", {"id": rid, "name": name, "description": desc, "is_system": 1})
        for pid in perms:
            db.insert("role_permissions", {"role_id": rid, "permission_id": pid})


@dataclass
class Principal:
    id: str
    email: str
    full_name: str
    organisation_id: str
    roles: list[str]
    permissions: set[str]
    jurisdictions: list[dict]
    session_id: str = ""
    csrf_token: str = ""
    preferences: dict = field(default_factory=dict)
    onboarding_completed: bool = False
    mfa_enabled: bool = False

    def can(self, perm: str) -> bool:
        return perm in self.permissions

    # -------------------------------------------------- geography scope
    def village_scope(self) -> list[str] | None:
        """Village codes the user may see, or None for unrestricted (state level)."""
        if any(j["level"] == "state" for j in self.jurisdictions):   # code "*" = all areas
            return None
        codes: set[str] = set()
        for j in self.jurisdictions:
            if j["level"] == "village":
                codes.add(j["code"])
            elif j["level"] == "taluka":
                codes.update(r["code"] for r in db.all("SELECT code FROM villages WHERE taluka_code=:c", {"c": j["code"]}))
            elif j["level"] == "district":
                codes.update(r["code"] for r in db.all(
                    "SELECT v.code FROM villages v JOIN talukas t ON t.code=v.taluka_code WHERE t.district_code=:c", {"c": j["code"]}))
        return sorted(codes)

    def district_scope(self) -> list[str] | None:
        if any(j["level"] == "state" for j in self.jurisdictions):
            return None
        vs = self.village_scope() or []
        if not vs:
            return []
        rows = db.all("SELECT DISTINCT t.district_code AS d FROM villages v JOIN talukas t ON t.code=v.taluka_code "
                      f"WHERE v.code IN ({','.join(':v%d' % i for i in range(len(vs)))})", {f"v{i}": v for i, v in enumerate(vs)})
        return [r["d"] for r in rows]


def load_principal(user_id: str) -> Principal | None:
    u = db.one("SELECT * FROM users WHERE id=:id", {"id": user_id})
    if not u or u["status"] != "active":
        return None
    roles = [r["role_id"] for r in db.all("SELECT role_id FROM user_roles WHERE user_id=:u", {"u": user_id})]
    perms: set[str] = set()
    if roles:
        ph = ",".join(f":r{i}" for i in range(len(roles)))
        perms = {r["permission_id"] for r in db.all(f"SELECT permission_id FROM role_permissions WHERE role_id IN ({ph})",
                                                     {f"r{i}": r for i, r in enumerate(roles)})}
    juris = db.all("SELECT level, code FROM user_jurisdictions WHERE user_id=:u", {"u": user_id})
    from .db import loads
    return Principal(id=u["id"], email=u["email"], full_name=u["full_name"], organisation_id=u["organisation_id"],
                     roles=roles, permissions=perms, jurisdictions=juris, preferences=loads(u["preferences"], {}),
                     onboarding_completed=bool(u["onboarding_completed"]), mfa_enabled=bool(u["mfa_enabled"]))


def scope_clause(p: Principal, column: str, params: dict, prefix: str = "sv") -> str:
    """SQL fragment restricting `column` (a village_code column) to the principal's scope."""
    vs = p.village_scope()
    if vs is None:
        return "1=1"
    if not vs:
        return "1=0"
    names = []
    for i, v in enumerate(vs):
        k = f"{prefix}{i}"
        params[k] = v
        names.append(":" + k)
    return f"{column} IN ({','.join(names)})"
