"""Runtime configuration, read from environment variables (see .env.example)."""
import os
from dataclasses import dataclass, field
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BASE_DIR.parent


def _load_dotenv() -> None:
    """Read KEY=VALUE lines from the project .env (if present). Real environment variables win;
    empty values are skipped so the built-in defaults apply."""
    path = Path(os.getenv("FV_ENV_FILE", ROOT_DIR / ".env"))
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip().strip('"').strip("'")
        if value and key not in os.environ:
            os.environ[key] = value


_load_dotenv()


def _bool(name: str, default: bool) -> bool:
    v = os.getenv(name)
    return default if v is None else v.strip().lower() in ("1", "true", "yes", "on")


@dataclass(frozen=True)
class Settings:
    env: str = os.getenv("FV_ENV", "development")  # development | staging | production
    database_url: str = os.getenv("FV_DATABASE_URL", f"sqlite:///{(BASE_DIR / 'data' / 'fasalverify.db').as_posix()}")
    secret_key: str = os.getenv("FV_SECRET_KEY", "")
    cookie_secure: bool = _bool("FV_COOKIE_SECURE", False)
    session_idle_minutes: int = int(os.getenv("FV_SESSION_IDLE_MINUTES", "30"))
    session_absolute_hours: int = int(os.getenv("FV_SESSION_ABSOLUTE_HOURS", "12"))
    remember_device_days: int = int(os.getenv("FV_REMEMBER_DEVICE_DAYS", "30"))
    lockout_threshold: int = int(os.getenv("FV_LOCKOUT_THRESHOLD", "5"))
    lockout_minutes: int = int(os.getenv("FV_LOCKOUT_MINUTES", "15"))
    auth_rate_limit_per_minute: int = int(os.getenv("FV_AUTH_RATE_LIMIT", "20"))
    frontend_dist: str = os.getenv("FV_FRONTEND_DIST", str(ROOT_DIR / "frontend" / "dist"))
    public_base_url: str = os.getenv("FV_PUBLIC_BASE_URL", "http://localhost:8000")
    # Self sign-up creates read-only "Demo Explorer" accounts. On by default outside production;
    # in production it stays off unless explicitly enabled.
    # Geography provider. "osm" uses OpenStreetMap services over the internet; "fixture:<file>" is for tests.
    geo_provider: str = os.getenv("FV_GEO_PROVIDER", "osm")
    geo_contact: str = os.getenv("FV_GEO_CONTACT", "")            # e-mail sent to Nominatim, as its usage policy asks
    geo_search_url: str = os.getenv("FV_GEO_SEARCH_URL", "https://photon.komoot.io/api/")
    geo_lookup_url: str = os.getenv("FV_GEO_LOOKUP_URL", "https://nominatim.openstreetmap.org/lookup")
    geo_overpass_url: str = os.getenv("FV_GEO_OVERPASS_URL", "https://overpass-api.de/api/interpreter")
    # Satellite imagery tile servers the browser may load from (Content-Security-Policy).
    storage_dir: Path = Path(os.getenv("FV_STORAGE_DIR", str(BASE_DIR / "data" / "files")))
    max_upload_mb: int = int(os.getenv("FV_MAX_UPLOAD_MB", "4096"))
    imagery_hosts: str = os.getenv("FV_IMAGERY_HOSTS", "https://tiles.maps.eox.at https://gibs.earthdata.nasa.gov https://tile.openstreetmap.org https://server.arcgisonline.com https://*.tile.opentopomap.org")
    allow_signup: bool = _bool("FV_ALLOW_SIGNUP", os.getenv("FV_ENV", "development") != "production")
    # Integrations: empty means "not configured" — the platform never pretends a connection exists.
    copernicus_client_id: str = os.getenv("FV_COPERNICUS_CLIENT_ID", "")
    dcs_endpoint: str = os.getenv("FV_DCS_ENDPOINT", "")
    cadastral_endpoint: str = os.getenv("FV_CADASTRAL_ENDPOINT", "")
    weather_endpoint: str = os.getenv("FV_WEATHER_ENDPOINT", "")
    smtp_host: str = os.getenv("FV_SMTP_HOST", "")
    oidc_issuer: str = os.getenv("FV_OIDC_ISSUER", "")
    object_store_endpoint: str = os.getenv("FV_OBJECT_STORE_ENDPOINT", "")
    llm_endpoint: str = os.getenv("FV_LLM_ENDPOINT", "")

    @property
    def is_dev(self) -> bool:
        return self.env == "development"

    def effective_secret(self) -> str:
        if self.secret_key:
            return self.secret_key
        if self.env == "production":
            raise RuntimeError("FV_SECRET_KEY must be set in production")
        return "dev-only-insecure-secret-change-me"


settings = Settings()
