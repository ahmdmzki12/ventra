import logging

from .business_starter import run_business_starter
from .mission_state import S
from .pipeline_core import BudgetExceeded, Cancelled, Ctx, NeedInput
from .providers import FetchError, ProviderError
from .actions import propose
from .agent import run_smart
from .smart_purchase import build_report, make_summary
from .validator import validate_report

log = logging.getLogger("ventra.pipeline")


def run_pipeline(repo, settings, prov, mid):
    m = repo.get_mission_any(mid)
    if not m:
        return
    ctx = Ctx(repo, settings, prov, m)
    try:
        repo.try_set_status(mid, [S.PLANNING], S.RUNNING)
        if m["type"] == "smart_purchase":
            L, cands, rejected, orig_inv, meta, ranking = run_smart(ctx)
            with ctx.task("report", "Menyusun laporan"):
                summary = make_summary(ctx, orig_inv, meta, ranking, len(cands), L.get("comparison"))
                report = build_report(ctx, L, cands, rejected, orig_inv, meta, ranking, summary)
            title = ((report.get("simple") or {}).get("product") or {}).get("name")
            if title:     # history shows the product name instead of "Cek penawaran (screenshot)"
                repo.update_input(mid, {**m["input"], "title": str(title)[:120]})
            expected = 16
        else:
            report = run_business_starter(ctx)
            expected = 12
        ctx.check_cancelled()
        repo.try_set_status(mid, [S.RUNNING], S.VALIDATING)
        with ctx.task("validate", "Memeriksa laporan"):
            v = validate_report(report, set(ctx.evidence), expected)
        repo.save_report(mid, report, v)
        if v["ok"]:
            repo.try_set_status(mid, [S.VALIDATING], S.COMPLETED)
            if m["type"] == "smart_purchase":
                _propose(repo, m, report)
        else:
            repo.try_set_status(mid, [S.VALIDATING], S.FAILED, reason="Laporan gagal validasi dan tidak ditampilkan sebagai hasil akhir.")
            _err(repo, "validation", "Laporan gagal validasi: " + "; ".join(str(x) for x in (v.get("issues") or [])[:3]), m)
    except Cancelled:
        pass
    except NeedInput as e:
        repo.try_set_status(mid, [S.PLANNING, S.RUNNING], S.WAITING_FOR_INPUT, question=e.question)
    except (ProviderError, FetchError, BudgetExceeded) as e:
        repo.try_set_status(mid, [S.PLANNING, S.RUNNING, S.VALIDATING], S.FAILED, reason=str(e)[:200])
        _err(repo, "provider" if isinstance(e, ProviderError) else "fetch" if isinstance(e, FetchError) else "budget", f"{type(e).__name__}: {e}", m)
    except Exception:
        log.exception("pipeline failed for %s", mid)
        repo.try_set_status(mid, [S.PLANNING, S.RUNNING, S.VALIDATING], S.FAILED, reason="Terjadi kesalahan internal.")
        _err(repo, "internal", "Kesalahan internal pada pipeline (detail di log server).", m)


def _propose(repo, m, report):
    """Follow-up actions the agent proposes; none runs until the user approves it (human-in-the-loop)."""
    try:
        acts = propose(report, m, repo.get_user(m["owner"]))
        if acts:
            repo.add_event(m["id"], "actions_proposed", {"actions": acts})
    except Exception:
        log.exception("could not propose actions for %s", m["id"])


def _err(repo, source, message, m):
    """Error log for the admin page. Provider errors are already sanitized (no keys / raw upstream bodies)."""
    try:
        repo.log_error(source, message, m["id"], m.get("owner"))
    except Exception:
        log.exception("could not write error_log")
