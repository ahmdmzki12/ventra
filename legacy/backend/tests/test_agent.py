"""Beli dengan cerdas as an AI agent (function calling): the model picks the tools, code keeps the verdict and the evidence rules."""
import json

from conftest import FakeSearch, register
from test_pipeline import mk_upload
from test_smart_compare import RESULTS, llm
from ventra_api.providers import ProviderError


def fc(i, name, **args):
    return {"type": "function_call", "id": f"c{i}", "name": name, "arguments": {"alasan": f"alasan {name}", **args}}


class ToolLLM:
    """The test FakeLLM plus a scripted function-calling model. Records what the agent sent back after each turn."""

    def __init__(self, script, fail_at=None):
        self.base, self.script, self.fail_at, self.turns = llm(), script, fail_at, []

    def complete_json(self, *a, **kw):
        return self.base.complete_json(*a, **kw)

    def tool_turn(self, system, tools, history):
        n = len(self.turns)
        self.turns.append(json.loads(json.dumps(history)))
        if n == self.fail_at:
            raise ProviderError("LLM provider returned HTTP 503")
        return [{"type": "thought"}] + (self.script[n] if n < len(self.script) else [])


def run(make_client, model, **kw):
    search = FakeSearch([("sandal eiger", RESULTS), ("sandal", RESULTS)])
    c, _ = make_client(model, search, **kw)
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"upload_ids": [mk_upload(c, h)]}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "completed", m
    rep = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()
    assert rep["validation"]["ok"], rep["validation"]
    ev = c.get(f"/api/v1/missions/{mid}/events", headers=h).json()["events"]
    return rep["report"], ev, search


SCRIPT = [
    [fc(1, "baca_iklan")],
    [fc(2, "cari_toko_lain")],
    [fc(3, "periksa_penjual", nama_toko="Toko Sandal Jaya"), fc(4, "periksa_penjual", nama_toko="Toko Yang Tidak Ada")],
    [fc(5, "selesai")],
]


def test_agent_chooses_the_tools_and_every_decision_is_logged(make_client):
    model = ToolLLM(SCRIPT)
    report, ev, search = run(make_client, model)
    decisions = [e["payload"] for e in ev if e["type"] == "agent_decision"]
    assert [d["tool"] for d in decisions] == ["baca_iklan", "cari_toko_lain", "periksa_penjual", "periksa_penjual", "selesai"]
    assert all(d["reason"] for d in decisions) and decisions[2]["args"] == {"nama_toko": "Toko Sandal Jaya"}
    # only the seller the agent picked was checked (the fixed pipeline would also have checked Eiger Official Store)
    assert any("Toko Sandal Jaya" in q for q in search.queries)
    assert not any("Eiger Official Store" in q for q in search.queries)
    # tool results go back to the model; an unknown store is answered with an error instead of being invented
    results = [s for s in model.turns[3] if s.get("type") == "function_result"]
    by_id = {r["call_id"]: json.loads(r["result"][0]["text"]) for r in results}
    assert by_id["c3"]["toko"] == "Toko Sandal Jaya" and "status" in by_id["c3"]
    assert "error" in by_id["c4"]
    listing = json.loads(next(r for r in results if r["call_id"] == "c1")["result"][0]["text"])
    assert listing["produk"] and listing["penjual"] == "Sandal Murah Kita"
    # the verdict is still computed by code: same comparison as the fixed pipeline
    assert [x["merchant"] for x in report["comparison"]["cheaper"]] == ["Toko Sandal Jaya"]


def test_agent_outage_falls_back_to_the_fixed_order(make_client):
    model = ToolLLM(SCRIPT, fail_at=1)       # the model breaks after reading the listing
    report, ev, search = run(make_client, model)
    assert any(e["type"] == "agent_fallback" for e in ev)
    assert report["offers"] and "Agen AI sempat terganggu" in json.dumps(report, ensure_ascii=False)
    assert any("Eiger Official Store" in q for q in search.queries)       # fixed seller selection took over


def test_agent_can_be_switched_off(make_client):
    model = ToolLLM(SCRIPT)
    _, ev, _ = run(make_client, model, smart_agent=False)
    assert not model.turns and not any(e["type"] == "agent_decision" for e in ev)


def test_model_that_skips_reading_still_gets_a_complete_report(make_client):
    model = ToolLLM([[fc(1, "selesai")]])     # stops at once: listing and one search still happen
    report, ev, _ = run(make_client, model)
    assert report["offers"] and report["simple"]["product"]["name"] == "Sandal Eiger Kinabalu 42"


# ---- human-in-the-loop: proposed follow-up actions -------------------------------------------------------------
def mission(make_client):
    c, _ = make_client(ToolLLM(SCRIPT), FakeSearch([("sandal eiger", RESULTS), ("sandal", RESULTS)]))
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"upload_ids": [mk_upload(c, h)]}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    return c, h, mid


def test_actions_are_proposed_and_nothing_runs_before_approval(make_client):
    c, h, mid = mission(make_client)
    acts = {a["kind"]: a for a in c.get(f"/api/v1/missions/{mid}/actions", headers=h).json()["actions"]}
    assert set(acts) == {"email_summary", "seller_message", "open_cheaper"}
    assert all(a["status"] == "proposed" and a["title"] and a["why"] for a in acts.values())
    assert "Sandal Eiger Kinabalu 42" in acts["seller_message"]["preview"] and "Toko Sandal Jaya" in acts["open_cheaper"]["title"]
    assert not [m for m in c.app.state.mailer.outbox if "Ringkasan Ventra" in m["subject"]]       # proposing sends nothing


def test_approving_the_email_sends_it_once_and_is_audited(make_client):
    c, h, mid = mission(make_client)
    aid = next(a["id"] for a in c.get(f"/api/v1/missions/{mid}/actions", headers=h).json()["actions"] if a["kind"] == "email_summary")
    r = c.post(f"/api/v1/missions/{mid}/actions/{aid}", json={"decision": "approve"}, headers=h)
    assert r.status_code == 200 and r.json()["action"]["status"] == "approved"
    sent = [m for m in c.app.state.mailer.outbox if "Ringkasan Ventra" in m["subject"]]
    assert len(sent) == 1 and sent[0]["to"] == "alice@example.com" and f"/#/mission/{mid}" in sent[0]["text"]
    assert c.post(f"/api/v1/missions/{mid}/actions/{aid}", json={"decision": "approve"}, headers=h).status_code == 409
    assert len([m for m in c.app.state.mailer.outbox if "Ringkasan Ventra" in m["subject"]]) == 1
    assert any(x["action"] == "mission.action_approved" for x in c.app.state.repo.list_audit(limit=50))


def test_rejected_action_does_nothing_and_other_users_cannot_decide(make_client):
    c, h, mid = mission(make_client)
    acts = c.get(f"/api/v1/missions/{mid}/actions", headers=h).json()["actions"]
    msg = next(a for a in acts if a["kind"] == "seller_message")
    r = c.post(f"/api/v1/missions/{mid}/actions/{msg['id']}", json={"decision": "reject"}, headers=h).json()["action"]
    assert r["status"] == "rejected" and r["result"] is None
    em = next(a for a in acts if a["kind"] == "email_summary")
    other = register(c, "bob@example.com")
    assert c.post(f"/api/v1/missions/{mid}/actions/{em['id']}", json={"decision": "approve"}, headers=other).status_code == 404
    assert c.post(f"/api/v1/missions/{mid}/actions/{em['id']}", json={"decision": "kirim"}, headers=h).status_code == 422
    assert not [m for m in c.app.state.mailer.outbox if "Ringkasan Ventra" in m["subject"]]


def test_a_second_search_is_refused_when_the_first_found_enough(make_client):
    from ventra_api import agent as A
    from ventra_core.matching import MatchResult
    ag = A.Agent.__new__(A.Agent)
    ag.searches, ag.L = 1, {"x": 1}
    ag.cands = [{"match": MatchResult("identical")}] * 3
    assert "cukup" in ag.cari_toko_lain({"kata_kunci": "lagi"})["error"]
