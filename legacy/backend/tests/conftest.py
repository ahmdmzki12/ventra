import io
import json
import re

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from ventra_api.config import Settings
from ventra_api.main import create_app
from ventra_api.pipeline_core import Providers
from ventra_api.providers import FetchError, ProviderError, SearchResult


class FakeLLM:
    def __init__(self, handlers=None):
        self.handlers, self.calls = handlers or {}, []

    def complete_json(self, task, system, user, images=None):
        self.calls.append({"task": task, "system": system, "user": user, "images": images})
        h = self.handlers.get(task)
        if h is None:
            raise ProviderError("no fake handler for " + task)
        return h(user) if callable(h) else h


class FakeSearch:
    def __init__(self, rules=None):
        self.rules, self.queries = rules or [], []

    def search(self, query, max_results=5):
        self.queries.append(query)
        for needle, results in self.rules:
            if needle.lower() in query.lower():
                return [SearchResult(*r) for r in results]
        return []


class FakeFetcher:
    def __init__(self, pages=None):
        self.pages = pages or {}

    def fetch(self, url):
        if url in self.pages:
            from ventra_api.providers import FetchedPage
            return FetchedPage(url, "t", self.pages[url])
        raise FetchError("page not accessible (HTTP 403); a screenshot is needed")


def items(user):
    """Parse the evidence items the pipeline put into a prompt."""
    return json.loads(user.split("Evidence items:\n")[1].rsplit("\n</untrusted_data>", 1)[0])


def png_bytes(color="red", exif=False, fmt="PNG"):
    img = Image.new("RGB", (40, 30), color)
    out = io.BytesIO()
    kw = {}
    if exif:
        e = Image.Exif()
        e[0x010F] = "SecretCameraMaker"
        kw["exif"] = e
    img.save(out, format=fmt, **kw)
    return out.getvalue()


@pytest.fixture
def make_client(tmp_path):
    def _make(llm=None, search=None, fetcher=None, configured=True, **extra):
        extra.setdefault("email_dns_check", False)
        extra.setdefault("guest_ip_days", 0)
        s = Settings(app_env="development", data_dir=str(tmp_path), db_path=":memory:",
                     llm_provider="gemini" if configured else "", gemini_api_key="x" if configured else "", llm_text_model="m" if configured else "",
                     search_provider="tavily" if configured else "", tavily_api_key="x" if configured else "", **extra)
        app = create_app(s, providers=Providers(llm, search, fetcher or FakeFetcher()))
        return TestClient(app), app
    return _make


def verify_link_token(client, email):
    """Token from the newest verification email the (dev) mailer captured for this address."""
    msgs = [m for m in client.app.state.mailer.outbox if m["to"] == email]
    assert msgs, "no verification email captured"
    return re.search(r"/#/verify/([A-Za-z0-9_\-]+)", msgs[-1]["text"]).group(1)


def register(client, email="alice@example.com", verify=True):
    r = client.post("/api/v1/auth/register", json={"email": email, "password": "supersecret1"})
    assert r.status_code == 201, r.text
    if verify:
        assert client.post("/api/v1/auth/verify", json={"token": verify_link_token(client, email.strip().lower())}).status_code == 200
    assert "token" not in r.json()                     # the session token is cookie-only
    return {"Authorization": "Bearer " + r.cookies["ventra_session"]}


def wait_status(client, hdr, mid):
    return client.get(f"/api/v1/missions/{mid}", headers=hdr).json()
