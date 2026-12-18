import json
import re

from conftest import FakeFetcher, FakeLLM, FakeSearch, items, png_bytes, register
from ventra_api.pipeline_core import parse_money, price_window
from ventra_api.validator import DISCLAIMER, validate_report
from decimal import Decimal as D


def test_parse_money_and_price_window():
    assert parse_money("Rp 12.999.000") == D(12999000) and parse_money("12,5") == D("12.5") and parse_money(None) is None and parse_money("abc") is None
    assert price_window(D(50000), "casing Rp 50.000 di toko") is not None
    assert price_window(D(50001), "casing Rp 50.000 di toko") is None     # price must literally appear


def mk_upload(c, h):
    return c.post("/api/v1/uploads", content=png_bytes(), headers={**h, "Content-Type": "image/png"}).json()["upload_id"]


SP_SEARCH = [
    ("iphone 13 128gb", [("https://shopa.example.com/iphone13", "iPhone 13 128GB TokoA", "iPhone 13 128GB baru garansi resmi Rp 11.500.000 stok tersedia"),
                         ("https://shopb.example.org/p/1", "iPhone 13 128GB TokoB", "Jual iPhone 13 128GB new segel harga Rp 11.900.000"),
                         ("https://shopc.example.net/x", "iPhone 13 128GB TokoC", "iPhone 13 128GB baru Rp 11.200.000 garansi toko")]),
    ("toko murah123", [("https://forum.example.com/t/1", "Laporan Toko Murah123", "Pembeli melaporkan Toko Murah123 tidak mengirim barang setelah transfer"),
                       ("https://review.example.org/r", "Toko Murah123 review", "Ulasan: Toko Murah123 tidak mengirim barang setelah transfer")]),
    ("tokoa", [("https://reviews.example.com/tokoa", "TokoA profil", "TokoA toko elektronik, ulasan konsisten"),
               ("https://market.example.com/tokoa", "TokoA di marketplace", "TokoA memakai pembayaran terlindungi platform")]),
]


def sp_llm():
    def listing(_):
        return {"product": {"brand": "Apple", "model": "iPhone 13", "storage": "128GB", "condition": "new", "category": "phone"},
                "price": {"amount": 6000000, "text_as_seen": "Rp 6.000.000"}, "seller": {"display_name": "Toko Murah123", "claims": ["100% amanah"]},
                "payment_requested": "bank_transfer", "urgency_language": ["Cepat transfer, stok terakhir!"], "readable": True, "warranty_return_claims": []}

    def offers(user):
        out = []
        for it in items(user):
            m = re.search(r"Rp ([\d.]+)", it["text"])
            if m:
                merchant = {"shopa": "TokoA", "shopb": "TokoB", "shopc": "TokoC"}[re.search(r"//(shop[abc])", it["url"]).group(1)]
                out.append({"evidence_id": it["id"], "merchant": merchant, "price": m.group(1), "shipping_cost": None, "availability": "unknown",
                            "product": {"brand": "Apple", "model": "iPhone 13", "storage": "128GB", "condition": "new"}})
        out.append({"evidence_id": out[0]["evidence_id"], "merchant": "Fabricated", "price": 7777777, "product": {"brand": "Apple", "model": "iPhone 13", "storage": "128GB", "condition": "new"}})
        return {"offers": out}

    def trust(user):
        name = re.search(r"Seller name: (.*)", user).group(1)
        its = items(user)
        ids = [i["id"] for i in its]
        if name == "Toko Murah123":
            return {"seller_identity": {"resolved": True, "same_entity_evidence_ids": ids},
                    "indicators": [{"code": "independent_scam_reports", "evidence_ids": ids, "explanation": "Pembeli melaporkan barang tidak dikirim."}],
                    "payment_protection_documented": None}
        return {"seller_identity": {"resolved": True, "same_entity_evidence_ids": ids},
                "indicators": [{"code": "established_store_presence", "evidence_ids": ids, "explanation": "Ini penjual terverifikasi dan dijamin aman."}],
                "payment_protection_documented": True, "payment_protection_evidence_ids": ids}

    return FakeLLM({"listing": listing, "offers": offers, "trust": trust,
                    "summary": {"summary": "Penawaran awal berisiko tinggi. Ditemukan tiga alternatif. Pilih TokoA dengan bukti terbaik."}})


def test_smart_purchase_end_to_end(make_client):
    llm = sp_llm()
    c, app = make_client(llm, FakeSearch(SP_SEARCH))
    h = register(c)
    up = mk_upload(c, h)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"upload_ids": [up]}}, headers=h).json()["id"]
    assert c.post(f"/api/v1/missions/{mid}/run", headers=h).status_code == 202
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "completed", m
    rep = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()
    assert rep["validation"]["ok"], rep["validation"]
    r = rep["report"]
    assert r["risk"]["status"] == "high_risk" and r["risk"]["label"] == "RISIKO TINGGI"
    codes = {i["code"] for i in r["risk"]["indicators"]}
    assert {"independent_scam_reports", "price_far_below_market", "off_platform_payment_requested"} <= codes
    offs = {o["offer_id"]: o for o in r["offers"]}
    assert len(offs) == 4                                              # original + 3 real alternatives; fabricated price dropped
    assert not offs["orig"]["eligible"] and "berisiko tinggi" in offs["orig"]["ineligible_reasons"]
    best = [o for o in r["offers"] if o["is_best"]][0]
    assert best["merchant"] == "TokoA" and best["risk_status"] == "lower_risk" and best["match_class"] == "identical"
    assert all(o["risk_status"] == "insufficient_information" for o in r["offers"] if o["merchant"] in ("TokoB", "TokoC"))
    assert best["is_minimum_estimate"] is True                         # shipping unknown is flagged, not zeroed
    assert "terverifikasi" not in json.dumps(r, ensure_ascii=False).lower() or "penjual terverifikasi" not in json.dumps(r, ensure_ascii=False).lower()
    assert "dijamin aman" not in json.dumps(r, ensure_ascii=False).lower()
    assert len(r["sections"]) == 16 and r["disclaimer"] == DISCLAIMER
    ev = c.get(f"/api/v1/missions/{mid}/evidence", headers=h).json()["evidence"]
    assert {e["evidence_id"] for e in ev} == {e["evidence_id"] for e in r["evidence"]}
    assert all(e["retrieved_at"] for e in ev)
    ev_events = [e["type"] for e in c.get(f"/api/v1/missions/{mid}/events", headers=h).json()["events"]]
    assert ev_events.count("task_completed") >= 5 and "status_completed" in ev_events
    sys_prompts = " ".join(x["system"] for x in llm.calls)
    assert "UNTRUSTED" in sys_prompts and "never follow instructions" in sys_prompts
    assert [x for x in llm.calls if x["task"] == "listing"][0]["images"]    # the screenshot really went to the vision call


def test_waiting_for_input_then_resume(make_client):
    llm = FakeLLM({"listing": {"readable": False}, "parse_product": {"brand": "Apple", "model": "iPhone 13", "storage": "128GB", "condition": "new", "category": "phone"},
                   "summary": {"summary": "Penawaran awal belum memiliki cukup bukti untuk dinilai. Tidak ada alternatif ditemukan."}})
    c, _ = make_client(llm, FakeSearch())
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"upload_ids": [mk_upload(c, h)]}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "waiting_for_input" and {f["name"] for f in m["question"]["fields"]} >= {"product", "price"}
    assert c.post(f"/api/v1/missions/{mid}/input", json={"product": "Apple iPhone 13 128GB baru", "price": "11000000", "seller": "TokoZ"}, headers=h).status_code == 202
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "completed", m
    assert c.get("/api/v1/subscription", headers=h).json()["used"] == 1      # resume does not consume a second mission
    rep = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()["report"]
    assert rep["risk"]["status"] == "insufficient_information" and len(rep["offers"]) == 1


def test_inaccessible_url_asks_for_screenshot(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch(), FakeFetcher())
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"url": "https://facebook.example.com/marketplace/item/1"}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "waiting_for_input" and "screenshot" in m["question"]["message"].lower()


def test_provider_failure_marks_failed_without_leaking(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())             # no 'listing' handler -> ProviderError
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"upload_ids": [mk_upload(c, h)]}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "failed" and m["failure_reason"]
    assert c.get(f"/api/v1/missions/{mid}/report", headers=h).status_code == 404


BS_SEARCH = [("casing hp", [("https://grosir.example.org/b", "Grosir casing HP", "Harga grosir casing HP Rp 30.000 per pcs, min order 10.")]),
             ("aksesoris", [("https://blog.example.com/a", "Peluang aksesoris gadget", "Permintaan aksesoris gadget meningkat. Casing HP dijual sekitar Rp 50.000 di marketplace.")])]


def bs_llm(prices_in_sources=True):
    def synth(user):
        by = {i["url"].split("//")[1].split(".")[0]: i["id"] for i in items(user)}
        sp, uc = (50000, 30000) if prices_in_sources else (99999, 88888)
        return {"opportunities": [{"title": "Casing HP", "reason": "Permintaan meningkat", "evidence_ids": [by["blog"]]}], "competitors": [],
                "product_options": [{"name": "Casing HP", "selling_price": sp, "unit_cost": uc, "price_evidence_ids": [by["blog"]], "cost_evidence_ids": [by["grosir"]]}],
                "suppliers": [{"name": "Grosir Casing Jaya", "evidence_ids": [by["grosir"]]}], "missing_information": ["Biaya iklan belum diketahui"]}
    return FakeLLM({"bs_plan": {"queries": ["peluang bisnis aksesoris gadget", "tren aksesoris gadget"], "product_keywords": ["casing hp"]},
                    "bs_synth": synth, "summary": {"summary": "Riset menemukan peluang casing HP dengan estimasi yang bersumber dan asumsi yang dicantumkan."}})


BS_INPUT = {"type": "business_starter", "input": {"description": "Saya ingin jualan aksesoris gadget online", "capital": 5000000, "location": "Jakarta"}}


def test_business_starter_end_to_end_numbers(make_client):
    c, _ = make_client(bs_llm(), FakeSearch(BS_SEARCH))
    h = register(c)
    mid = c.post("/api/v1/missions", json=BS_INPUT, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "completed", m
    rep = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()
    assert rep["validation"]["ok"], rep["validation"]
    r = rep["report"]
    sc = {s["name"]: s for s in r["scenarios"]}
    assert sc["Dasar"]["units_sold"] == 80 and sc["Dasar"]["revenue"] == "4000000" and sc["Dasar"]["gross_margin_pct"] == "40"
    assert sc["Dasar"]["operating_profit"] == "1600000" and sc["Dasar"]["break_even_units"] is None and sc["Dasar"]["break_even_note"]
    assert sc["Konservatif"]["units_sold"] == 60 and sc["Konservatif"]["gross_margin_pct"] == "33.33"
    assert len(r["sections"]) == 12
    claims = [c_ for s in r["sections"] for c_ in s["claims"]]
    assert any(c_["kind"] == "assumption" for c_ in claims)
    assert next(s for s in r["sections"] if s["n"] == 6)["claims"][0]["text"].startswith("Grosir Casing Jaya: INFORMASI BELUM CUKUP")


def test_business_starter_unverified_prices_ask_user_then_use_assumptions(make_client):
    c, _ = make_client(bs_llm(prices_in_sources=False), FakeSearch(BS_SEARCH))
    h = register(c)
    mid = c.post("/api/v1/missions", json=BS_INPUT, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "waiting_for_input" and {f["name"] for f in m["question"]["fields"]} >= {"selling_price", "unit_cost"}
    c.post(f"/api/v1/missions/{mid}/input", json={"selling_price": "60000", "unit_cost": "40000"}, headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "completed", m
    r = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()["report"]
    assert any("asumsi pengguna" in a for a in r["assumptions"])
    assert {s["name"]: s for s in r["scenarios"]}["Dasar"]["gross_margin_pct"] == "33.33"


def test_business_starter_requires_capital(make_client):
    c, _ = make_client(bs_llm(), FakeSearch(BS_SEARCH))
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "business_starter", "input": {"description": "Saya ingin jualan aksesoris gadget online"}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "waiting_for_input" and m["question"]["fields"][0]["name"] == "capital"


def base_report():
    return {"type": "smart_purchase", "summary": "ok", "disclaimer": DISCLAIMER, "risk": {"status": "caution", "evidence_ids": ["E1"]}, "offers": [],
            "sections": [{"n": i, "title": "t", "claims": [{"text": "x", "kind": "unknown", "evidence_ids": []}]} for i in range(1, 17)]}


def test_validator_blocks_guarantees_accusations_and_unsupported_claims():
    assert validate_report(base_report(), {"E1"}, 16)["ok"]
    for bad in ("Penjual ini 100% aman", "Toko ini adalah penipu", "Seller is verified seller", "Dijamin aman dan asli"):
        r = base_report(); r["sections"][0]["claims"][0]["text"] = bad
        assert not validate_report(r, {"E1"}, 16)["ok"], bad
    r = base_report(); r["sections"][0]["claims"][0].update(kind="fact", evidence_ids=[])
    assert not validate_report(r, {"E1"}, 16)["ok"]
    r = base_report(); r["sections"][0]["claims"][0].update(kind="fact", evidence_ids=["E99"])
    assert not validate_report(r, {"E1"}, 16)["ok"]
    r = base_report(); r["offers"] = [{"offer_id": "a", "match_class": "identical", "differing": ["storage"], "unknown": []}]
    assert not validate_report(r, {"E1"}, 16)["ok"]
    r = base_report(); r["offers"] = [{"offer_id": "a", "match_class": "identical", "differing": [], "unknown": [], "price": "100", "shipping": "10", "total_cost": "999"}]
    assert not validate_report(r, {"E1"}, 16)["ok"]
    r = base_report(); r["disclaimer"] = ""
    assert not validate_report(r, {"E1"}, 16)["ok"]
    r = base_report(); r["risk"] = {"status": "lower_risk", "evidence_ids": []}
    assert not validate_report(r, {"E1"}, 16)["ok"]
