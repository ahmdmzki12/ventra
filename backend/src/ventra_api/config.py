import os
from dataclasses import dataclass


def load_dotenv(path: str) -> None:
    """Minimal .env loader (no dependency). Existing environment variables win. Never logs values."""
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                k, v = k.strip(), v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
    except OSError:
        pass


def _i(name, default):
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


@dataclass
class Settings:
    app_env: str = "development"
    data_dir: str = "data"
    db_path: str = ""
    llm_provider: str = ""
    anthropic_api_key: str = ""
    gemini_api_key: str = ""
    llm_text_model: str = ""
    llm_vision_model: str = ""
    search_provider: str = ""
    tavily_api_key: str = ""
    brave_api_key: str = ""
    max_upload_bytes: int = 8 * 1024 * 1024
    max_uploads_per_mission: int = 5
    upload_retention_days: int = 30
    fetch_timeout: float = 10.0
    fetch_max_bytes: int = 2_000_000
    max_searches: int = 25
    max_fetches: int = 20
    max_vision_calls: int = 5
    max_llm_calls: int = 30
    session_days: int = 30
    public_base_url: str = "http://127.0.0.1:8000"
    google_client_id: str = ""
    google_client_secret: str = ""
    apple_client_id: str = ""
    apple_client_secret: str = ""
    # outgoing email (empty SMTP_HOST = dev mode: verification links are printed to the terminal)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = ""
    verify_hours: int = 24
    reset_minutes: int = 60
    email_dns_check: bool = True
    # guests: one free mission, and one guest account per IP address per this many days
    guest_missions: int = 1
    register_per_hour: int = 8
    guest_ip_days: int = 30
    llm_fallback_models: str = ""
    # reading marketplace pages that only render with JavaScript: "tavily" (Tavily Extract, uses the Tavily key) or "none"
    page_reader: str = "tavily"
    # cheaper/premium comparison: how much more expensive a "stronger quality signals" alternative may be (percent)
    smart_max_premium_pct: int = 30
    smart_agent: bool = True          # Beli dengan cerdas: the AI agent picks its tools (function calling); off = fixed order

    @classmethod
    def from_env(cls) -> "Settings":
        for cand in (".env", os.path.join("backend", ".env")):
            load_dotenv(cand)
        e = os.environ.get
        data_dir = e("DATA_DIR", "data")
        return cls(
            app_env=e("APP_ENV", "development"), data_dir=data_dir,
            db_path=e("DB_PATH", os.path.join(data_dir, "ventra.db")),
            llm_provider=e("LLM_PROVIDER", "").lower(), anthropic_api_key=e("ANTHROPIC_API_KEY", ""), gemini_api_key=e("GEMINI_API_KEY", ""),
            llm_text_model=e("LLM_TEXT_MODEL", ""), llm_vision_model=e("LLM_VISION_MODEL", ""),
            search_provider=e("SEARCH_PROVIDER", "").lower(), tavily_api_key=e("TAVILY_API_KEY", ""),
            brave_api_key=e("BRAVE_SEARCH_API_KEY", ""),
            max_upload_bytes=_i("MAX_UPLOAD_MB", 8) * 1024 * 1024,
            max_uploads_per_mission=_i("MAX_UPLOADS_PER_MISSION", 5),
            upload_retention_days=_i("UPLOAD_RETENTION_DAYS", 30),
            fetch_timeout=float(_i("URL_FETCH_TIMEOUT_S", 10)), fetch_max_bytes=_i("URL_FETCH_MAX_BYTES", 2_000_000),
            max_searches=_i("MISSION_MAX_SEARCHES", 25), max_fetches=_i("MISSION_MAX_FETCHES", 20),
            max_vision_calls=_i("MISSION_MAX_VISION_CALLS", 5),
            public_base_url=e("PUBLIC_BASE_URL", "http://127.0.0.1:8000"),
            google_client_id=e("GOOGLE_CLIENT_ID", ""), google_client_secret=e("GOOGLE_CLIENT_SECRET", ""),
            apple_client_id=e("APPLE_CLIENT_ID", ""), apple_client_secret=e("APPLE_CLIENT_SECRET", ""),
            smtp_host=e("SMTP_HOST", ""), smtp_port=_i("SMTP_PORT", 587), smtp_user=e("SMTP_USER", ""),
            smtp_password=e("SMTP_PASSWORD", ""), mail_from=e("MAIL_FROM", ""), verify_hours=_i("EMAIL_VERIFY_HOURS", 24),
            reset_minutes=_i("PASSWORD_RESET_MINUTES", 60), email_dns_check=e("EMAIL_DNS_CHECK", "1") not in ("0", "false", "no"),
            guest_missions=_i("GUEST_MISSIONS", 1), register_per_hour=_i("REGISTER_PER_HOUR", 8), guest_ip_days=_i("GUEST_PER_IP_DAYS", 30),
            llm_fallback_models=e("LLM_FALLBACK_MODELS", ""),
            page_reader=e("PAGE_READER", "tavily").lower(), smart_max_premium_pct=_i("SMART_MAX_PREMIUM_PCT", 30),
            smart_agent=e("SMART_AGENT", "1").strip().lower() not in ("0", "false", "off", "no"),
        )

    def llm_configured(self) -> bool:
        if not self.llm_text_model:
            return False
        return (self.llm_provider == "gemini" and bool(self.gemini_api_key)) or \
               (self.llm_provider == "anthropic" and bool(self.anthropic_api_key))

    def search_configured(self) -> bool:
        return (self.search_provider == "tavily" and bool(self.tavily_api_key)) or \
               (self.search_provider == "brave" and bool(self.brave_api_key))

    def missing_providers(self) -> list:
        miss = []
        if not self.llm_configured():
            miss.append("llm (set LLM_PROVIDER=gemini, GEMINI_API_KEY and LLM_TEXT_MODEL)")
        if not self.search_configured():
            miss.append("search (set SEARCH_PROVIDER=tavily and TAVILY_API_KEY)")
        return miss
