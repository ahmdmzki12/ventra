import json
import socket
import httpx
import pytest
from ventra_api.providers import (BraveSearch, FetchError, GeminiLLM, ProviderError, SafeFetcher, TavilySearch,
                                  AnthropicLLM, extract_json, html_to_text)


def pub(host, port, type=0):
    return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]


def client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_extract_json_handles_fences_and_noise():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('Here: {"a": {"b": 2}} done') == {"a": {"b": 2}}
    with pytest.raises(ProviderError):
        extract_json("no json here")
    with pytest.raises(ProviderError):
        extract_json("{bad json}")


def test_gemini_request_shape_and_parse_never_leaks_key_in_errors():
    seen = {}

    def h(req):
        seen["url"], seen["key"], seen["body"] = str(req.url), req.headers.get("x-goog-api-key"), json.loads(req.content)
        return httpx.Response(200, json={"steps": [{"type": "thought", "signature": "x"},
                                                   {"type": "model_output", "content": [{"type": "text", "text": '```json\n{"ok": true}\n```'}]}]})

    llm = GeminiLLM("KEY123", "text-m", "vision-m", client=client(h))
    assert llm.complete_json("t", "sys", "usr", images=[("image/png", b"\x89PNG")]) == {"ok": True}
    assert seen["url"].endswith("/v1beta/interactions") and "KEY123" not in seen["url"] and seen["key"] == "KEY123"
    assert seen["body"]["model"] == "vision-m" and seen["body"]["system_instruction"].startswith("sys")
    assert seen["body"]["input"][0] == {"type": "image", "mime_type": "image/png", "data": "iVBORw=="}
    assert seen["body"]["input"][-1] == {"type": "text", "text": "usr"}

    calls = []
    bad = GeminiLLM("KEY123", "m", retries=1, backoff=0,
                    client=client(lambda r: calls.append(1) or httpx.Response(429, text="KEY123 quota")))
    with pytest.raises(ProviderError) as e:
        bad.complete_json("t", "s", "u")
    assert "KEY123" not in str(e.value) and "429" in str(e.value) and len(calls) == 2


def test_gemini_retries_transient_overload_then_succeeds():
    replies = iter([httpx.Response(503, json={"error": {"code": "service_unavailable"}}),
                    httpx.Response(200, json={"steps": [{"type": "model_output", "content": [{"type": "text", "text": '{"a": 1}'}]}]})])
    llm = GeminiLLM("k", "m", backoff=0, client=client(lambda r: next(replies)))
    assert llm.complete_json("t", "s", "u") == {"a": 1}


def test_gemini_blocked_response_is_provider_error():
    llm = GeminiLLM("k", "m", client=client(lambda r: httpx.Response(200, json={"status": "failed", "steps": []})))
    with pytest.raises(ProviderError):
        llm.complete_json("t", "s", "u")


def test_anthropic_shape():
    def h(req):
        assert req.headers["x-api-key"] == "K"
        return httpx.Response(200, json={"content": [{"type": "text", "text": '{"x": 1}'}]})
    assert AnthropicLLM("K", "m", client=client(h)).complete_json("t", "s", "u") == {"x": 1}


def test_tavily_and_brave_parsing():
    t = TavilySearch("K", client=client(lambda r: httpx.Response(200, json={"results": [{"url": "https://a.com", "title": "A", "content": "snip"}, {"title": "no url"}]})))
    assert [(x.url, x.snippet) for x in t.search("q")] == [("https://a.com", "snip")]
    b = BraveSearch("K", client=client(lambda r: httpx.Response(200, json={"web": {"results": [{"url": "https://b.com", "title": "B", "description": "d"}]}})))
    assert b.search("q")[0].snippet == "d"
    with pytest.raises(ProviderError):
        TavilySearch("K", client=client(lambda r: httpx.Response(500))).search("q")


def test_html_to_text_drops_scripts():
    assert html_to_text("<html><head><title>x</title></head><body><script>evil()</script><p>Harga Rp 10.000.000</p></body></html>") == "Harga Rp 10.000.000"


BODY = "<html><title>Toko</title><body>" + "<p>iPhone 13 128GB Rp 9.999.000 garansi resmi, stok tersedia.</p>" * 5 + "</body></html>"


def test_fetcher_ok_and_title():
    f = SafeFetcher(client=client(lambda r: httpx.Response(200, headers={"content-type": "text/html"}, text=BODY)), resolver=pub)
    p = f.fetch("https://shop.example.com/x")
    assert p.title == "Toko" and "9.999.000" in p.text


def test_fetcher_blocks_private_and_revalidates_redirects():
    def priv(host, port, type=0):
        return [(socket.AF_INET, 1, 6, "", ("10.0.0.1", port))]
    with pytest.raises(FetchError):
        SafeFetcher(client=client(lambda r: httpx.Response(200, text=BODY)), resolver=priv).fetch("https://internal.example/x")

    def res(host, port, type=0):
        ip = "127.0.0.1" if host == "evil.internal" else "93.184.216.34"
        return [(socket.AF_INET, 1, 6, "", (ip, port))]

    def h(req):
        return httpx.Response(302, headers={"location": "http://evil.internal/admin"}) if req.url.host == "ok.example.com" else httpx.Response(200, text=BODY)
    with pytest.raises(FetchError):
        SafeFetcher(client=client(h), resolver=res).fetch("https://ok.example.com/")


def test_fetcher_login_wall_and_errors():
    with pytest.raises(FetchError):
        SafeFetcher(client=client(lambda r: httpx.Response(403)), resolver=pub).fetch("https://x.example.com")
    with pytest.raises(FetchError):
        SafeFetcher(client=client(lambda r: httpx.Response(200, headers={"content-type": "text/html"}, text="<html>Log in</html>")), resolver=pub).fetch("https://x.example.com")
    with pytest.raises(FetchError):
        SafeFetcher(client=client(lambda r: httpx.Response(200, headers={"content-type": "application/pdf"}, text="x")), resolver=pub).fetch("https://x.example.com")


def test_dotenv_loader_does_not_override_existing_env(tmp_path, monkeypatch):
    from ventra_api.config import Settings, load_dotenv
    f = tmp_path / ".env"
    f.write_text("# c\nGEMINI_API_KEY=abc\nLLM_TEXT_MODEL='my-model'\nLLM_PROVIDER=gemini\nSEARCH_PROVIDER=tavily\nTAVILY_API_KEY=t\nEMPTY\n")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("LLM_TEXT_MODEL", raising=False)
    monkeypatch.setenv("LLM_PROVIDER", "already-set")
    for k in ("SEARCH_PROVIDER", "TAVILY_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    load_dotenv(str(f))
    import os
    assert os.environ["GEMINI_API_KEY"] == "abc" and os.environ["LLM_TEXT_MODEL"] == "my-model" and os.environ["LLM_PROVIDER"] == "already-set"
    s = Settings(llm_provider="gemini", gemini_api_key="abc", llm_text_model="m", search_provider="tavily", tavily_api_key="t")
    assert s.missing_providers() == [] and Settings().missing_providers()


def test_gemini_falls_back_to_next_model_when_primary_stays_overloaded():
    seen = []
    def h(req):
        m = json.loads(req.content)["model"]; seen.append(m)
        if m == "busy-m":
            return httpx.Response(503, json={"error": {"code": "service_unavailable"}})
        return httpx.Response(200, json={"steps": [{"type": "model_output", "content": [{"type": "text", "text": '{"ok": 1}'}]}]})
    llm = GeminiLLM("k", "busy-m", retries=1, backoff=0, fallbacks=["busy-m", "spare-m"], client=client(h))
    assert llm.complete_json("t", "s", "u") == {"ok": 1}
    assert seen == ["busy-m", "busy-m", "spare-m"]           # primary retried, then the spare (duplicates skipped)
    bad = GeminiLLM("k", "busy-m", retries=0, backoff=0, client=client(lambda r: httpx.Response(503)))
    with pytest.raises(ProviderError):
        bad.complete_json("t", "s", "u")
