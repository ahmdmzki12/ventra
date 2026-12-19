import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { api, asFailure, post, type ApiFailure } from "../api/client";
import type { Mission, MissionEvent, Report } from "../api/types";
import { MoneyInput } from "../components/forms";
import { Icon, Mark } from "../components/Icon";
import { Chip, ErrBox, Loading, useTitle } from "../components/ui";
import { missionTitle } from "../features/missions";
import { ActionsCard, AgentTrail, EtaBox, STEP_HELP, stepsFrom } from "../features/progress";
import { ReportView } from "../features/report";
import { when } from "../lib/format";
import { STATUS } from "../lib/labels";
import { toast } from "../lib/toast";

/** Example values per question field, so the cost example is not the same number as the selling price. */
const Q_EXAMPLE: Record<string, string> = { selling_price: "25.000", unit_cost: "12.000", fixed_costs: "500.000", capital: "5.000.000", price: "150.000" };
const DONE = ["completed", "failed", "cancelled"];
const ACTIVE = ["planning", "running", "validating"];

/** The mission waits for the user: one field per question, money fields formatted while typing. */
function AskCard({ mission, onSent }: { mission: Mission; onSent(): Promise<void> }) {
  const q = mission.question!;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiFailure | null>(null);
  const form = useRef<HTMLFormElement>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const j: Record<string, string> = {};
    for (const f of q.fields) {
      const el = form.current?.elements.namedItem("q_" + f.name) as HTMLInputElement | null;
      const v = el?.value.trim();
      if (v) j[f.name] = v;
    }
    setBusy(true);
    setErr(null);
    try {
      await post(`/missions/${mission.id}/input`, j);
      await onSent();
    } catch (x) {
      setErr(asFailure(x));
    }
    setBusy(false);
  }
  return (
    <div className="glass card stack sm">
      <h3>Perlu informasi tambahan</h3>
      <p className="sub">{q.message}</p>
      <form className="fields" ref={form} onSubmit={submit}>
        {q.fields.map((f) => {
          const money = /harga|biaya|rp|price|cost/i.test(f.name + " " + f.label);
          const props = { type: "text", id: "q_" + f.name, name: "q_" + f.name, autoComplete: "off", defaultValue: f.value ?? undefined };
          return (
            <div className="field" key={f.name}>
              <label htmlFor={"q_" + f.name}>{f.label}</label>
              {money ? <MoneyInput {...props} placeholder={"mis. " + (Q_EXAMPLE[f.name] ?? "60.000")} /> : <input {...props} inputMode="text" />}
            </div>
          );
        })}
        <ErrBox e={err} />
        <div>
          <button className="btn press" type="submit" disabled={busy}>
            Lanjutkan misi
          </button>
        </div>
      </form>
    </div>
  );
}

export function MissionPage() {
  const { id = "" } = useParams();
  const [m, setM] = useState<Mission | null>(null);
  const [events, setEvents] = useState<MissionEvent[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [reportErr, setReportErr] = useState<ApiFailure | null>(null);
  const [loadErr, setLoadErr] = useState<ApiFailure | null>(null);
  const [retrying, setRetrying] = useState(false);
  const sending = useRef(false);
  useTitle(m ? missionTitle(m) : "Misi");

  const draw = useCallback(async () => {
    if (sending.current) return;
    try {
      const [mm, ev] = await Promise.all([api<Mission>("/missions/" + id), api<{ events: MissionEvent[] }>(`/missions/${id}/events`)]);
      setM(mm);
      setEvents(ev.events);
      setLoadErr(null);
      if (mm.status === "completed") {
        setReport((cur) => cur);
      }
    } catch (e) {
      setLoadErr(asFailure(e));
    }
  }, [id]);

  // poll every 2.5 s until the mission is finished; the page may be closed, the mission keeps running on the server
  useEffect(() => {
    setM(null);
    setReport(null);
    setReportErr(null);
    void draw();
  }, [draw]);
  const status = m?.status;
  useEffect(() => {
    if (!status || DONE.includes(status)) return;
    const t = setInterval(() => void draw(), 2500);
    return () => clearInterval(t);
  }, [status, draw]);

  useEffect(() => {
    if (status !== "completed" || report) return;
    api<{ report: Report }>(`/missions/${id}/report`).then(
      (r) => setReport(r.report),
      (e) => setReportErr(asFailure(e)),
    );
  }, [status, id, report]);

  if (loadErr && !m) {
    return (
      <div className="page stack">
        <ErrBox e={loadErr} />
        <Link className="btn ghost press" to="/history">
          Ke riwayat
        </Link>
      </div>
    );
  }
  if (!m) return <Loading />;

  const [label, cls] = STATUS[m.status] ?? [m.status, ""];
  const done = DONE.includes(m.status);
  // a cancelled/failed/paused mission has no step 'running' any more
  const steps = stepsFrom(events).map((s) =>
    s.state === "run" && (done || m.status === "waiting_for_input") ? { ...s, state: m.status === "waiting_for_input" ? ("wait" as const) : ("stop" as const) } : s,
  );
  const active = ACTIVE.includes(m.status);
  const decisions = events.filter((e) => e.type === "agent_decision").length;
  const thinking = m.status === "running" && m.type === "smart_purchase" && decisions > 0 && !steps.some((x) => x.state === "run");
  const stateText = (s: (typeof steps)[number]) =>
    s.state === "done" ? " (selesai)" : s.state === "fail" ? " (gagal)" : s.state === "stop" ? " (dihentikan)" : s.state === "wait" ? " (menunggu data)" : " (sedang berjalan)";

  async function retry() {
    setRetrying(true);
    try {
      await post(`/missions/${id}/retry`);
      await draw();
    } catch (e) {
      toast(asFailure(e).message, 5000);
    }
    setRetrying(false);
  }
  async function cancel() {
    try {
      await post(`/missions/${id}/cancel`);
      await draw();
    } catch (e) {
      toast(asFailure(e).message);
    }
  }

  return (
    <div className="page stack enter">
      <div className="stack">
        <div className="print-head print-only">
          <Mark />
          <div>
            <div className="ph-brand">Ventra</div>
            <div className="ph-tag">From Complexity to Clarity.</div>
          </div>
          <div className="ph-meta">
            <div>Laporan riset</div>
            <div>Dicetak {when(new Date().toISOString())}</div>
          </div>
        </div>
        <div className="stack sm">
          <div className="row">
            <Chip cls={cls}>{label}</Chip>
            <span className="sub">
              {m.type === "smart_purchase" ? "Beli dengan cerdas" : "Business Starter"} · {when(m.created_at)}
            </span>
          </div>
          <h1>{missionTitle(m)}</h1>
        </div>

        {m.status !== "completed" && (
          <div className="glass card stack sm">
            <h3>Progres</h3>
            {active && <EtaBox mission={m} events={events} />}
            {steps.length ? (
              <ul className="steps" aria-live="polite">
                {steps.map((s) => (
                  <li key={s.key}>
                    <span className={"dot " + s.state} aria-hidden="true" />
                    <div>
                      <div>
                        {s.label}
                        <span className="sr">{stateText(s)}</span>
                        {s.state === "stop" ? <span className="k"> · dihentikan</span> : null}
                      </div>
                      {s.state === "run" && STEP_HELP[s.key] ? <div className="sub">{STEP_HELP[s.key]}…</div> : null}
                      {s.error && <div className="sub">{s.error}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="sub">{m.status === "draft" ? "Misi belum dijalankan." : "Menyiapkan…"}</p>
            )}
            {thinking && (
              <p className="sub thinking" role="status">
                <Icon name="spark" size={16} /> Agen AI sedang memutuskan langkah berikutnya…
              </p>
            )}
            {m.type === "smart_purchase" && <AgentTrail events={events} live />}
            {m.status === "failed" && <div className="err">{m.failure_reason || "Misi gagal."}</div>}
            {m.status === "cancelled" && (
              <div className="row">
                <span className="sub">Misi ini dibatalkan dan tidak dilanjutkan.</span>
                <Link className="btn ghost sm press" to={m.type === "smart_purchase" ? "/new/smart" : "/new/business"}>
                  Mulai pemeriksaan baru
                </Link>
              </div>
            )}
            {m.status === "failed" && (
              <div className="row">
                <button className="btn sm press" disabled={retrying} onClick={retry}>
                  <Icon name="refresh" size={18} />
                  Coba lagi
                </button>
                <span className="sub">Tidak memakai kuota tambahan. Gangguan layanan AI biasanya hilang dalam beberapa menit.</span>
              </div>
            )}
            {!done && (
              <div className="row">
                <button className="btn ghost sm press" onClick={cancel}>
                  Batalkan misi
                </button>
                <span className="sub">
                  {m.status === "waiting_for_input" ? "Misi berhenti sejenak dan menunggu jawaban Anda di bawah." : "Anda boleh menutup halaman ini; misi tetap berjalan."}
                </span>
              </div>
            )}
          </div>
        )}

        {m.status === "waiting_for_input" && m.question && (
          <AskCard
            key={JSON.stringify(m.question)}
            mission={m}
            onSent={async () => {
              sending.current = false;
              await draw();
            }}
          />
        )}

        {m.status === "completed" && (
          <>
            {report ? <ReportView r={report} /> : reportErr ? <ErrBox e={reportErr} /> : <p className="sub">Memuat laporan…</p>}
            {report && m.type === "smart_purchase" && (
              <>
                <ActionsCard mid={id} />
                <AgentTrail events={events} />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
