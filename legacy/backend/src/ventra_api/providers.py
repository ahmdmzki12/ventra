"""External providers behind small interfaces. Live calls are NOT exercised by the automated tests
(no network/keys in the build sandbox); they are tested with mock transports for request/response shape only."""
import base64
import json
import re
import socket
import time
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

import httpx

from .safe_url import UnsafeUrl, validate_public_url


class ProviderError(Exception):
    """Sanitized provider failure (never contains keys or raw upstream bodies)."""


class FetchError(Exception):
    pass


def extract_json(text: str) -> dict:
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t, flags=re.S)
    a, b = t.find("{"), t.rfind("}")
    if a < 0 or b <= a:
        raise ProviderError("model did not return JSON")
    try:
        v = json.loads(t[a:b + 1])
    except json.JSONDecodeError as e:
        raise ProviderError("model returned invalid JSON") from e
    if not isinstance(v, dict):
        raise ProviderError("model JSON is not an object")
    return v


class GeminiLLM:
    """Gemini via the Interactions API (new API keys can no longer call models/*:generateContent)."""
    URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
    RETRY_STATUS = (429, 500, 502, 503, 504)

    def __init__(self, api_key, text_model, vision_model="", client=None, timeout=90.0, retries=2, backoff=2.0, fallbacks=()):
        self.key, self.text_model, self.vision_model = api_key, text_model, vision_model or text_model
        self.client, self.timeout = client or httpx.Client(), timeout
        self.retries, self.backoff = retries, backoff
        self.fallbacks = [m for m in fallbacks if m]

    def _post(self, body):
        """One model with retries on transient errors. Returns the final response (or raises ProviderError on network failure)."""
        r = None
        for attempt in range(self.retries + 1):
            try:
                r = self.client.post(self.URL, headers={"x-goog-api-key": self.key}, json=body, timeout=self.timeout)
            except httpx.HTTPError as e:
                if attempt < self.retries:
                    time.sleep(self.backoff * (attempt + 1))
                    continue
                raise ProviderError(f"LLM request failed ({type(e).__name__})") from e
            if r.status_code in self.RETRY_STATUS and attempt < self.retries:
                time.sleep(self.backoff * (attempt + 1))
                continue
            break
        return r

    def complete_json(self, task, system, user, images=None):
        primary = self.vision_model if images else self.text_model
        parts = [{"type": "image", "mime_type": m, "data": base64.b64encode(d).decode()} for m, d in (images or [])]
        parts.append({"type": "text", "text": user})
        body = {"system_instruction": system + "\n\nRespond with a single JSON object only.", "input": parts, "generation_config": {"temperature": 0.2}}
        r = None
        # primary model first; when it stays overloaded/unavailable, try the configured fallback models in order
        for model in [primary] + [m for m in self.fallbacks if m != primary]:
            r = self._post({**body, "model": model})
            if r.status_code not in self.RETRY_STATUS and r.status_code != 404:
                break
        if r.status_code >= 400:
            raise ProviderError(f"LLM provider returned HTTP {r.status_code}")
        try:
            steps = r.json()["steps"]
            text = "".join(c.get("text", "") for st in steps if st.get("type") == "model_output"
                           for c in st.get("content") or [] if c.get("type") == "text")
        except (KeyError, TypeError, ValueError) as e:
            raise ProviderError("LLM response had no text (possibly blocked)") from e
        if not text.strip():
            raise ProviderError("LLM response had no text (possibly blocked)")
        return extract_json(text)

    def tool_turn(self, system, tools, history):
        """One turn of native function calling (stateless: the whole history is sent each time, store=false).
        tools: [{"name","description","parameters"}]; history: Interactions API steps. Returns the model's new steps
        (thought / function_call / model_output); the caller appends them and its function_result steps to history."""
        body = {"system_instruction": system, "input": history, "store": False, "generation_config": {"temperature": 0.2},
                "tools": [{"type": "function", **t} for t in tools]}
        r = None
        for model in [self.text_model] + [m for m in self.fallbacks if m != self.text_model]:
            r = self._post({**body, "model": model})
            if r.status_code not in self.RETRY_STATUS and r.status_code != 404:
                break
        if r.status_code >= 400:
            raise ProviderError(f"LLM provider returned HTTP {r.status_code}")
        try:
            steps = r.json()["steps"]
        except (KeyError, TypeError, ValueError) as e:
            raise ProviderError("LLM response had no steps") from e
        if not isinstance(steps, list):
            raise ProviderError("LLM response had no steps")
        return [st for st in steps if isinstance(st, dict)]


class AnthropicLLM:
    URL = "https://api.anthropic.com/v1/messages"

    def __init__(self, api_key, text_model, vision_model="", client=None, timeout=60.0):
        self.key, self.text_model, self.vision_model = api_key, text_model, vision_model or text_model
        self.client, self.timeout = client or httpx.Client(), timeout

    def complete_json(self, task, system, user, images=None):
        content = [{"type": "image", "source": {"type": "base64", "media_type": m, "data": base64.b64encode(d).decode()}}
                   for m, d in (images or [])] + [{"type": "text", "text": user}]
        body = {"model": self.vision_model if images else self.text_model, "max_tokens": 3000, "system": system,
                "messages": [{"role": "user", "content": content}]}
        try:
            r = self.client.post(self.URL, headers={"x-api-key": self.key, "anthropic-version": "2023-06-01"}, json=body, timeout=self.timeout)
        except httpx.HTTPError as e:
            raise ProviderError(f"LLM request failed ({type(e).__name__})") from e
        if r.status_code >= 400:
            raise ProviderError(f"LLM provider returned HTTP {r.status_code}")
        try:
            text = "".join(b.get("text", "") for b in r.json()["content"] if b.get("type") == "text")
        except (KeyError, ValueError) as e:
            raise ProviderError("LLM response had no text") from e
        return extract_json(text)


@dataclass
class SearchResult:
    url: str
    title: str
    snippet: str


class TavilySearch:
    URL = "https://api.tavily.com/search"

    def __init__(self, api_key, client=None, timeout=30.0):
        self.key, self.client, self.timeout = api_key, client or httpx.Client(), timeout

    def search(self, query, max_results=5, include_domains=None, country=None, depth=None):
        # depth="advanced" digs deeper into each page (finds marketplace listings the basic index misses; costs more credits)
        body = {"query": query, "max_results": max_results, "search_depth": "advanced" if depth == "advanced" else "basic"}
        if include_domains:
            body["include_domains"] = list(include_domains)
        if country:
            body["country"] = country          # boosts results from that country (e.g. "indonesia")
        try:
            r = self.client.post(self.URL, headers={"Authorization": f"Bearer {self.key}"}, json=body, timeout=self.timeout)
        except httpx.HTTPError as e:
            raise ProviderError(f"search request failed ({type(e).__name__})") from e
        if r.status_code >= 400:
            raise ProviderError(f"search provider returned HTTP {r.status_code}")
        try:
            return [SearchResult(x["url"], x.get("title") or "", clean_markdown(x.get("content") or "")) for x in r.json().get("results", []) if x.get("url")]
        except (ValueError, TypeError) as e:
            raise ProviderError("search response was not understood") from e


class BraveSearch:
    URL = "https://api.search.brave.com/res/v1/web/search"

    def __init__(self, api_key, client=None, timeout=30.0):
        self.key, self.client, self.timeout = api_key, client or httpx.Client(), timeout

    def search(self, query, max_results=5, include_domains=None, country=None, depth=None):
        q = query
        if include_domains:
            q += " (" + " OR ".join(f"site:{d}" for d in include_domains) + ")"
        params = {"q": q, "count": max_results}
        if country:
            params |= {"country": "ID", "search_lang": "id"}
        try:
            r = self.client.get(self.URL, headers={"X-Subscription-Token": self.key, "Accept": "application/json"},
                                params=params, timeout=self.timeout)
        except httpx.HTTPError as e:
            raise ProviderError(f"search request failed ({type(e).__name__})") from e
        if r.status_code >= 400:
            raise ProviderError(f"search provider returned HTTP {r.status_code}")
        try:
            res = r.json().get("web", {}).get("results", [])
            return [SearchResult(x["url"], x.get("title") or "", clean_markdown(x.get("description") or "")) for x in res if x.get("url")]
        except (ValueError, TypeError) as e:
            raise ProviderError("search response was not understood") from e


class _Text(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "head"}

    def __init__(self):
        super().__init__()
        self.out, self.skip, self.meta, self.ld, self._in_ld = [], 0, {}, [], False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "meta":
            k = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower()
            if k and a.get("content") and (k.startswith(("og:", "product:")) or k in ("description", "twitter:title", "twitter:description")):
                self.meta.setdefault(k, a["content"].strip()[:400])
        if tag == "script" and "ld+json" in (a.get("type") or "").lower():
            self._in_ld = True
        if tag in self.SKIP:
            self.skip += 1

    def handle_endtag(self, tag):
        if tag == "script":
            self._in_ld = False
        if tag in self.SKIP and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if self._in_ld:
            self.ld.append(data)
        elif not self.skip and data.strip():
            self.out.append(data.strip())


def _walk_ld(node, out):
    if isinstance(node, list):
        for x in node:
            _walk_ld(x, out)
    elif isinstance(node, dict):
        t = node.get("@type")
        types = {str(x).lower() for x in (t if isinstance(t, list) else [t])}
        if "product" in types:
            out.append(node)
        for k in ("@graph", "itemListElement", "mainEntity"):
            if k in node:
                _walk_ld(node[k], out)


def structured_data(meta: dict, ld_blocks) -> dict:
    """Public schema.org Product / AggregateRating / Offer data and OpenGraph tags, as plain strings."""
    prods = []
    for raw in ld_blocks:
        try:
            _walk_ld(json.loads(raw), prods)
        except (ValueError, TypeError):
            continue
    out = {}
    if prods:
        p = prods[0]
        agg = p.get("aggregateRating") or {}
        offer = p.get("offers") or {}
        offer = offer[0] if isinstance(offer, list) and offer else offer
        offer = offer if isinstance(offer, dict) else {}
        seller = offer.get("seller") or {}
        brand = p.get("brand") or {}
        out = {"name": p.get("name"), "brand": brand.get("name") if isinstance(brand, dict) else brand,
               "price": offer.get("price") or offer.get("lowPrice"), "currency": offer.get("priceCurrency"),
               "availability": str(offer.get("availability") or "").rsplit("/", 1)[-1] or None,
               "seller": seller.get("name") if isinstance(seller, dict) else None,
               "rating": agg.get("ratingValue") if isinstance(agg, dict) else None,
               "rating_count": (agg.get("ratingCount") or agg.get("reviewCount")) if isinstance(agg, dict) else None}
    if meta.get("og:title") and not out.get("name"):
        out["name"] = meta["og:title"]
    if meta.get("product:price:amount") and not out.get("price"):
        out["price"], out["currency"] = meta["product:price:amount"], meta.get("product:price:currency")
    if meta.get("og:description") or meta.get("description"):
        out["description"] = meta.get("og:description") or meta.get("description")
    return {k: str(v).strip()[:300] for k, v in out.items() if v not in (None, "", [], {})}


STRUCT_LABEL = {"name": "Nama produk", "brand": "Merek", "price": "Harga", "currency": "Mata uang", "availability": "Ketersediaan",
                "seller": "Penjual", "rating": "Rating", "rating_count": "Jumlah rating", "description": "Deskripsi"}


def structured_text(sd: dict) -> str:
    """Structured data rendered as text so it can be read by the model AND checked with text_present()."""
    if not sd:
        return ""
    parts = []
    for k, v in sd.items():
        if k == "price" and sd.get("currency") in ("IDR", "Rp"):
            v = "Rp " + v
        parts.append(f"{STRUCT_LABEL.get(k, k)}: {v}")
    return "Data terstruktur halaman: " + "; ".join(parts) + "."


def html_to_text(html: str) -> str:
    p = _Text()
    p.feed(html)
    return re.sub(r"\s+", " ", " ".join(p.out)).strip()


@dataclass
class FetchedPage:
    url: str
    title: str
    text: str
    structured: dict = field(default_factory=dict)
    via: str = "direct"          # direct | reader (read by the configured page-reading service)


class SafeFetcher:
    """Public pages only. Every hop (including redirects) is validated against private/internal addresses.
    Known gap: the HTTP client re-resolves DNS when connecting (DNS-rebinding window); for hardened production
    use pin the connection to a validated IP or route through an egress proxy."""

    def __init__(self, timeout=10.0, max_bytes=2_000_000, client=None, resolver=socket.getaddrinfo, max_redirects=3):
        self.timeout, self.max_bytes, self.resolver, self.max_redirects = timeout, max_bytes, resolver, max_redirects
        self.client = client or httpx.Client(follow_redirects=False, headers={"User-Agent": "VENTRA-research/0.1"})

    def fetch(self, url: str) -> FetchedPage:
        cur = url
        for _ in range(self.max_redirects + 1):
            try:
                validate_public_url(cur, resolver=self.resolver)
            except UnsafeUrl as e:
                raise FetchError(f"URL not allowed: {e}") from e
            try:
                with self.client.stream("GET", cur, timeout=self.timeout) as r:
                    if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("location"):
                        cur = urljoin(cur, r.headers["location"])
                        continue
                    if r.status_code in (401, 403, 429) or r.status_code >= 400:
                        raise FetchError(f"page not accessible (HTTP {r.status_code}); a screenshot is needed")
                    ctype = r.headers.get("content-type", "")
                    if "html" not in ctype and "text/plain" not in ctype:
                        raise FetchError("unsupported content type")
                    buf = b""
                    for chunk in r.iter_bytes():
                        buf += chunk
                        if len(buf) > self.max_bytes:
                            buf = buf[:self.max_bytes]
                            break
            except httpx.HTTPError as e:
                raise FetchError(f"fetch failed ({type(e).__name__})") from e
            html = buf.decode("utf-8", errors="replace")
            m = re.search(r"<title[^>]*>(.*?)</title>", html, re.S | re.I)
            p = _Text()
            p.feed(html)
            text = re.sub(r"\s+", " ", " ".join(p.out)).strip()
            sd = structured_data(p.meta, p.ld)
            if len(text) < 80 and not (sd.get("name") and (sd.get("price") or sd.get("rating"))):
                raise FetchError("page has too little readable text (login wall or dynamic page); a screenshot is needed")
            st = structured_text(sd)
            return FetchedPage(cur, re.sub(r"\s+", " ", m.group(1)).strip() if m else "", (st + " " + text).strip() if st else text, sd)
        raise FetchError("too many redirects")


def clean_markdown(t: str) -> str:
    """Reader output is markdown with images, links and tracking URLs: keep only the readable words."""
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", t or "")
    t = re.sub(r"\b(?:Buka media \d+ di modal|tokopedia-logo|Image \d+:)\s*", " ", t, flags=re.I)
    t = re.sub(r"(?:^|(?<=\s))-?(?:undefined|NaN|Infinity)(?=\s|$|[\]/.,])", " ", t)   # leftovers of broken page scripts
    t = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"https?://\S+", " ", t)
    t = re.sub(r"\S*%[0-9A-F]{2}\S*", " ", t)          # url-encoded junk
    t = re.sub(r"[#*_`>|]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def _url_key(u):
    from urllib.parse import unquote
    u = unquote(str(u or "")).strip()
    u = re.sub(r"^https?://(www\.)?", "", u, flags=re.I)
    return u.rstrip("/").lower()


class TavilyReader:
    """Reads a public page through Tavily Extract (Tavily's own crawler, under Tavily's terms) when the page cannot be
    read directly, e.g. marketplace pages that are rendered with JavaScript. Only public URLs are sent."""
    URL = "https://api.tavily.com/extract"

    def __init__(self, api_key, client=None, timeout=25.0, resolver=socket.getaddrinfo):
        self.key, self.client, self.timeout, self.resolver = api_key, client or httpx.Client(), timeout, resolver

    def read_many(self, urls) -> dict:
        """Several pages in one request. Returns {url: FetchedPage | FetchError}."""
        ok = []
        out = {}
        for u in urls:
            try:
                validate_public_url(u, resolver=self.resolver)
                ok.append(u)
            except UnsafeUrl as e:
                out[u] = FetchError(f"URL not allowed: {e}")
        if not ok:
            return out
        try:
            r = self.client.post(self.URL, headers={"Authorization": f"Bearer {self.key}"},
                                 json={"urls": ok, "extract_depth": "advanced"}, timeout=self.timeout)
            body = r.json() if r.status_code < 400 else {}
        except (httpx.HTTPError, ValueError) as e:
            return out | {u: FetchError(f"page reader failed ({type(e).__name__})") for u in ok}
        res = body.get("results") if isinstance(body, dict) else None
        res = [x for x in (res if isinstance(res, list) else []) if isinstance(x, dict)]
        # the service may echo a URL slightly differently (encoding, trailing slash): match on a normalised form
        got = {_url_key(x.get("url")): clean_markdown(x.get("raw_content") or "") for x in res}
        for u in ok:
            t = got.get(_url_key(u), "")
            out[u] = FetchedPage(u, "", t[:20000], {}, "reader") if len(t) >= 80 else FetchError("page could not be read")
        return out

    def read(self, url: str) -> FetchedPage:
        try:
            validate_public_url(url, resolver=self.resolver)
        except UnsafeUrl as e:
            raise FetchError(f"URL not allowed: {e}") from e
        try:
            r = self.client.post(self.URL, headers={"Authorization": f"Bearer {self.key}"},
                                 json={"urls": [url], "extract_depth": "advanced"}, timeout=self.timeout)
        except httpx.HTTPError as e:
            raise FetchError(f"page reader failed ({type(e).__name__})") from e
        if r.status_code >= 400:
            raise FetchError(f"page reader returned HTTP {r.status_code}")
        try:
            body = r.json()
        except ValueError as e:
            raise FetchError("page reader response was not understood") from e
        res = body.get("results") if isinstance(body, dict) else None
        first = res[0] if isinstance(res, list) and res and isinstance(res[0], dict) else {}
        text = clean_markdown(first.get("raw_content") or "")
        if len(text) < 80:
            raise FetchError("page could not be read (the site may require login)")
        return FetchedPage(url, "", text[:20000], {}, "reader")


def build_reader(s):
    if s.search_provider == "tavily" and s.tavily_api_key and getattr(s, "page_reader", "tavily") == "tavily":
        return TavilyReader(s.tavily_api_key)
    return None


def build_llm(s):
    if s.llm_provider == "gemini" and s.gemini_api_key and s.llm_text_model:
        fb = [m.strip() for m in (getattr(s, "llm_fallback_models", "") or "").split(",")]
        return GeminiLLM(s.gemini_api_key, s.llm_text_model, s.llm_vision_model, fallbacks=fb)
    if s.llm_provider == "anthropic" and s.anthropic_api_key and s.llm_text_model:
        return AnthropicLLM(s.anthropic_api_key, s.llm_text_model, s.llm_vision_model)
    return None


def build_search(s):
    if s.search_provider == "tavily" and s.tavily_api_key:
        return TavilySearch(s.tavily_api_key)
    if s.search_provider == "brave" and s.brave_api_key:
        return BraveSearch(s.brave_api_key)
    return None
