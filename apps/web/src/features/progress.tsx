/** Mission progress: steps from events, time-left estimate, the AI agent's decision trail, and proposed actions. */
import { useCallback, useEffect, useState } from "react";
import { api, asFailure, post } from "../api/client";
import type { Action, Mission, MissionEvent } from "../api/types";
import { Icon } from "../components/Icon";
import { Chip } from "../components/ui";
import { mmss, safeUrl } from "../lib/format";
import { toast } from "../lib/toast";
import { lang, tr, useT } from "../lib/i18n";

export interface Step {
  key: string;
  label: string;
  state: "run" | "done" | "fail" | "stop" | "wait";
  error?: string;
}

export function stepsFrom(events: MissionEvent[]): Step[] {
  let order: string[] = [];
  let map: Record<string, Step> = {};
  for (const e of events) {
    if (e.type === "mission_retry") {
      // a retry starts the steps over
      order = [];
      map = {};
      continue;
    }
    const t = e.payload?.task as string | undefined;
    if (!t) continue;
    if (!map[t]) {
      map[t] = { key: t, label: e.payload.label, state: "run" };
      order.push(t);
    }
    if (e.type === "task_completed") map[t]!.state = "done";
    else if (e.type === "task_failed") {
      map[t]!.state = "fail";
      map[t]!.error = e.payload.error;
    }
  }
  return order.map((k) => map[k]!);
}

/** Typical seconds per step, measured on real missions; used only for the "time left" estimate. */
const STEP_EST: Record<string, Record<string, number>> = {
  smart_purchase: { listing: 8, reputation: 1, alternatives: 24, seller: 7, compare: 1, report: 4, validate: 1 },
  business_starter: { plan: 8, market: 40, finance: 1, suppliers: 10, report: 6, validate: 1 },
};
export const STEP_HELP: Record<string, [string, string]> = {
  listing: ["AI membaca screenshot atau tautan Anda", "The AI is reading your screenshot or link"],
  reputation: ["Mengecek rating, ulasan, dan label toko", "Checking the store's rating, reviews and label"],
  alternatives: ["Mencari toko lain yang menjual produk yang sama", "Looking for other stores selling the same product"],
  seller: ["Mencari jejak penjual di internet", "Looking for the seller's track record online"],
  alternatives_2: ["Mencari lagi dengan kata kunci pilihan AI", "Searching again with keywords chosen by the AI"],
  compare: ["Membandingkan harga dan penjual", "Comparing prices and sellers"],
  report: ["Menulis laporan dengan bahasa sederhana", "Writing the report in plain language"],
  validate: ["Memeriksa ulang isi laporan", "Double-checking the report"],
  plan: ["Memahami tujuan Anda", "Understanding your goal"],
  market: ["Meriset pasar, pesaing, dan harga", "Researching the market, competitors and prices"],
  finance: ["Menghitung modal dan keuntungan", "Calculating capital and profit"],
  suppliers: ["Memeriksa pemasok", "Checking suppliers"],
};

/** Step names in the interface language (the server writes them in the mission's language; numbered steps keep its text). */
const STEP_NAME: Record<string, [string, string]> = {
  listing: ["Membaca iklan dan mengenali produk", "Reading the ad and identifying the product"],
  reputation: ["Menilai reputasi toko dan pola ulasan", "Assessing store reputation and review patterns"],
  alternatives: ["Mencari produk yang sama di toko lain", "Searching other stores for the same product"],
  seller: ["Memeriksa penjual dari bukti publik", "Checking the seller against public evidence"],
  compare: ["Menghitung total biaya dan membandingkan penawaran", "Calculating total costs and comparing offers"],
  report: ["Menyusun laporan", "Writing the report"],
  validate: ["Memeriksa laporan", "Checking the report"],
  plan: ["Memahami tujuan dan menyusun rencana riset", "Understanding the goal and planning the research"],
  market: ["Meriset pasar, kompetitor, dan harga", "Researching the market, competitors and prices"],
  finance: ["Menghitung modal, margin, dan titik impas", "Calculating capital, margin and break-even point"],
  suppliers: ["Memeriksa pemasok dari bukti publik", "Checking suppliers against public evidence"],
};
export const stepLabel = (s: Step) => (STEP_NAME[s.key] ? tr(...STEP_NAME[s.key]!) : s.label);

export interface Eta {
  pct: number;
  elapsed: number;
  left: number;
  slow: boolean;
  typical: string;
}

export function etaCalc(mm: Mission, events: MissionEvent[]): Eta {
  const est: Record<string, number> = { ...(STEP_EST[mm.type] ?? {}) };
  if (mm.type === "smart_purchase" && mm.input?.url) est.listing! += 8; // reading a marketplace page takes longer
  if (events.some((e) => e.type === "agent_decision")) est.alternatives! += 14; // the AI agent thinks between steps
  if (events.some((e) => e.payload?.task === "alternatives_2")) est.alternatives_2 = 20; // the agent chose a second search
  let started: Record<string, number> = {};
  let finished: Record<string, number> = {};
  let first: number | null = null;
  for (const e of events) {
    if (e.type === "mission_retry" || e.type === "status_planning") {
      started = {};
      finished = {};
      first = null;
    }
    const at = Date.parse(e.at);
    const t = e.payload?.task as string | undefined;
    if (!t) continue;
    if (e.type === "task_started") {
      started[t] = at;
      if (first === null) first = at;
    } else if (e.type === "task_completed" || e.type === "task_failed") finished[t] = at;
  }
  const now = Date.now();
  const total = Object.values(est).reduce((a, b) => a + b, 0) || 60;
  let done = 0;
  for (const [k, v] of Object.entries(est)) {
    if (finished[k]) done += v;
    else if (started[k]) done += Math.min(v * 0.9, Math.max(0, (now - started[k]!) / 1000));
  }
  const elapsed = first ? Math.max(0, (now - first) / 1000) : 0;
  const left = Math.max(0, total - done);
  return { pct: Math.min(97, Math.round((done / total) * 100)), elapsed, left, slow: elapsed > total * 1.6, typical: tr("1–2 menit", "1–2 minutes") };
}

/** Refreshes itself every second from the latest mission state and events. */
export function EtaBox({ mission, events }: { mission: Mission; events: MissionEvent[] }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const t = useT();
  const x = etaCalc(mission, events);
  return (
    <div className="eta" role="group" aria-label={t("Perkiraan waktu", "Time estimate")}>
      <div className="row sb">
        <strong>
          {x.left < 4
            ? t("Hampir selesai…", "Almost done…")
            : t("Perkiraan sisa ± ", "About ") +
              (x.left >= 60 ? Math.round(x.left / 60) + t(" menit", " min") : Math.max(5, Math.round(x.left / 5) * 5) + t(" detik", " sec")) +
              t("", " left")}
        </strong>
        <span className="sub">
          {t("Sudah berjalan ", "Running for ")}
          {mmss(x.elapsed)}
        </span>
      </div>
      <div className="eta-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={x.pct}>
        <div className="eta-fill" style={{ width: x.pct + "%" }} />
      </div>
      <div className="sub">
        {x.slow
          ? t("Sedikit lebih lama dari biasanya. Layanan AI atau pencarian mungkin sedang sibuk; misi tetap berjalan.", "Taking a little longer than usual. The AI or search service may be busy; the mission keeps running.")
          : t("Biasanya selesai dalam ", "Usually done within ") + (x.typical || t("30–60 detik", "30–60 seconds")) + "."}
      </div>
    </div>
  );
}

const TOOL_LABEL: Record<string, [string, string]> = {
  baca_iklan: ["Membaca iklan", "Reading the ad"],
  cari_toko_lain: ["Mencari produk yang sama di toko lain", "Searching other stores for the same product"],
  periksa_penjual: ["Memeriksa penjual", "Checking a seller"],
  selesai: ["Riset dianggap cukup", "Research judged sufficient"],
};

export function AgentTrail({ events, live, open }: { events: { type: string; payload: Record<string, any> }[]; live?: boolean; open?: boolean }) {
  const t = useT();
  const ds = events.filter((e) => e.type === "agent_decision");
  if (!ds.length) return null;
  const fb = events.some((e) => e.type === "agent_fallback");
  const body = (
    <>
      <p className="sub">
        {t(
          "Agen AI memilih sendiri langkah berikutnya (tool calling). Status risiko, harga, dan perbandingan tetap dihitung dengan aturan yang sama untuk setiap misi.",
          "The AI agent chooses its own next steps (tool calling). Risk status, prices and comparisons are still calculated with the same rules for every mission.",
        )}
      </p>
      <ol className="agent-log">
        {ds.map((e, i) => {
          const p = e.payload ?? {};
          const arg = p.args && (p.args.nama_toko || p.args.kata_kunci);
          return (
            <li key={i}>
              <span className="ic" aria-hidden="true">
                <Icon name={p.tool === "selesai" ? "check" : "spark"} size={16} />
              </span>
              <div>
                <strong>{(TOOL_LABEL[p.tool] ? t(...TOOL_LABEL[p.tool]!) : p.tool) + (arg ? ": " + arg : "")}</strong>
                {p.reason ? (
                  <div className="sub">
                    {t("Alasan AI: ", "AI's reason: ")}
                    {p.reason}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      {fb && <p className="sub">{t("Agen sempat terganggu; sisa langkah dijalankan dengan urutan standar.", "The agent was interrupted; the remaining steps ran in the standard order.")}</p>}
    </>
  );
  if (live) {
    return (
      <div className="agent-trail stack sm">
        <h3>{t("Keputusan agen AI", "AI agent decisions")}</h3>
        {body}
      </div>
    );
  }
  return (
    <details className="glass card sm agent-trail" open={open}>
      <summary>
        <strong>{t("Cara agen AI mengerjakan misi ini", "How the AI agent worked on this mission")}</strong>
        <span className="sub"> · {t(`${ds.length} keputusan`, `${ds.length} decision${ds.length === 1 ? "" : "s"}`)}</span>
      </summary>
      {body}
    </details>
  );
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(tr("Pesan disalin. Tempel di chat penjual.", "Message copied. Paste it into the seller's chat."));
  } catch {
    toast(tr("Tidak bisa menyalin otomatis; pilih teksnya lalu salin.", "Could not copy automatically; select the text and copy it."));
  }
}

const ACTION_STATE: Record<string, [string, string, string]> = {
  proposed: ["Menunggu keputusan Anda", "Waiting for your decision", "warn"],
  approved: ["Disetujui", "Approved", "ok"],
  rejected: ["Ditolak", "Rejected", ""],
  failed: ["Gagal", "Failed", "bad"],
};

function ActionItem({ mid, a, onChange }: { mid: string; a: Action; onChange(): Promise<void> }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const st = ACTION_STATE[a.status];
  const [label, cls] = st ? [t(st[0], st[1]), st[2]] : [a.status, ""];
  async function decide(decision: "approve" | "reject") {
    setBusy(true);
    try {
      const r = (await post<{ action: Action }>(`/missions/${mid}/actions/${a.id}`, { decision })).action;
      if (r.status === "approved" && r.kind === "seller_message" && r.preview) void copyText(r.preview);
      await onChange();
    } catch (e) {
      toast(asFailure(e).message, 5000);
      setBusy(false);
    }
  }
  const url = safeUrl(a.result?.url);
  return (
    <div className="action-item">
      <div className="row sb">
        <h3>{a.title}</h3>
        <Chip cls={cls}>{label}</Chip>
      </div>
      <p>{a.detail}</p>
      <p className="sub">
        {t("Alasan agen: ", "Agent's reason: ")}
        {a.why}
      </p>
      {a.kind === "seller_message" && a.preview && lang() === "en" ? (
        <p className="sub msg-note">Written in Indonesian, so it is ready to send to the seller.</p>
      ) : null}
      {a.preview ? <pre className="msg-preview">{a.preview}</pre> : null}
      {["proposed", "failed"].includes(a.status) ? (
        <div className="row">
          <button className="btn sm press" disabled={busy} onClick={() => decide("approve")}>
            <Icon name="check" size={16} />
            {a.status === "failed" ? t("Coba lagi", "Try again") : t("Setujui", "Approve")}
          </button>
          {a.status === "proposed" && (
            <button className="btn ghost sm press" disabled={busy} onClick={() => decide("reject")}>
              {t("Tolak", "Reject")}
            </button>
          )}
        </div>
      ) : a.status === "rejected" ? (
        <p className="sub">{t("Tidak dijalankan.", "Not run.")}</p>
      ) : a.status === "failed" ? (
        <p className="err">{a.result?.error || t("Gagal dijalankan.", "Could not be run.")}</p>
      ) : a.kind === "email_summary" ? (
        <p className="sub">
          <Icon name="mail" size={16} /> {t("Terkirim ke ", "Sent to ")}
          {a.result?.sent_to || t("email Anda", "your email")}.
        </p>
      ) : (
        <div className="row">
          {a.kind === "seller_message" && a.preview ? (
            <button className="btn ghost sm press" onClick={() => copyText(a.preview!)}>
              {t("Salin pesan", "Copy message")}
            </button>
          ) : null}
          {url ? (
            <a className="btn sm press" href={url} target="_blank" rel="noopener noreferrer">
              {a.kind === "open_cheaper" ? t("Buka penawaran", "Open offer") : t("Buka halaman iklan", "Open ad page")}
              <Icon name="external" size={16} />
            </a>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function ActionsCard({ mid }: { mid: string }) {
  const t = useT();
  const [acts, setActs] = useState<Action[]>([]);
  const load = useCallback(async () => {
    try {
      setActs((await api<{ actions: Action[] }>(`/missions/${mid}/actions`)).actions);
    } catch {
      setActs([]);
    }
  }, [mid]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!acts.length) return null;
  return (
    <section className="glass card stack sm actions-card" aria-label={t("Usulan tindakan dari agen", "Actions suggested by the agent")}>
      <div className="row sb">
        <h2>{t("Usulan tindakan dari agen", "Actions suggested by the agent")}</h2>
        <Chip cls="info">{t("Butuh persetujuan Anda", "Needs your approval")}</Chip>
      </div>
      <p className="sub">
        {t(
          "Agen hanya mengusulkan. Tidak ada yang dijalankan sebelum Anda menekan Setujui, dan Ventra tidak pernah membeli, membayar, atau menghubungi penjual atas nama Anda.",
          "The agent only suggests. Nothing runs until you press Approve, and Ventra never buys, pays or contacts sellers on your behalf.",
        )}
      </p>
      {acts.map((a) => (
        <ActionItem key={a.id} mid={mid} a={a} onChange={load} />
      ))}
    </section>
  );
}
