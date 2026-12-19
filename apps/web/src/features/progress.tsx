/** Mission progress: steps from events, time-left estimate, the AI agent's decision trail, and proposed actions. */
import { useCallback, useEffect, useState } from "react";
import { api, asFailure, post } from "../api/client";
import type { Action, Mission, MissionEvent } from "../api/types";
import { Icon } from "../components/Icon";
import { Chip } from "../components/ui";
import { mmss, safeUrl } from "../lib/format";
import { toast } from "../lib/toast";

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
export const STEP_HELP: Record<string, string> = {
  listing: "AI membaca screenshot atau tautan Anda",
  reputation: "Mengecek rating, ulasan, dan label toko",
  alternatives: "Mencari toko lain yang menjual produk yang sama",
  seller: "Mencari jejak penjual di internet",
  alternatives_2: "Mencari lagi dengan kata kunci pilihan AI",
  compare: "Membandingkan harga dan penjual",
  report: "Menulis laporan dengan bahasa sederhana",
  validate: "Memeriksa ulang isi laporan",
  plan: "Memahami tujuan Anda",
  market: "Meriset pasar, pesaing, dan harga",
  finance: "Menghitung modal dan keuntungan",
  suppliers: "Memeriksa pemasok",
};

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
  return { pct: Math.min(97, Math.round((done / total) * 100)), elapsed, left, slow: elapsed > total * 1.6, typical: "1–2 menit" };
}

/** Refreshes itself every second from the latest mission state and events. */
export function EtaBox({ mission, events }: { mission: Mission; events: MissionEvent[] }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const x = etaCalc(mission, events);
  return (
    <div className="eta" role="group" aria-label="Perkiraan waktu">
      <div className="row sb">
        <strong>
          {x.left < 4 ? "Hampir selesai…" : "Perkiraan sisa ± " + (x.left >= 60 ? Math.round(x.left / 60) + " menit" : Math.max(5, Math.round(x.left / 5) * 5) + " detik")}
        </strong>
        <span className="sub">Sudah berjalan {mmss(x.elapsed)}</span>
      </div>
      <div className="eta-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={x.pct}>
        <div className="eta-fill" style={{ width: x.pct + "%" }} />
      </div>
      <div className="sub">
        {x.slow
          ? "Sedikit lebih lama dari biasanya. Layanan AI atau pencarian mungkin sedang sibuk; misi tetap berjalan."
          : "Biasanya selesai dalam " + (x.typical || "30–60 detik") + "."}
      </div>
    </div>
  );
}

const TOOL_LABEL: Record<string, string> = {
  baca_iklan: "Membaca iklan",
  cari_toko_lain: "Mencari produk yang sama di toko lain",
  periksa_penjual: "Memeriksa penjual",
  selesai: "Riset dianggap cukup",
};

export function AgentTrail({ events, live, open }: { events: { type: string; payload: Record<string, any> }[]; live?: boolean; open?: boolean }) {
  const ds = events.filter((e) => e.type === "agent_decision");
  if (!ds.length) return null;
  const fb = events.some((e) => e.type === "agent_fallback");
  const body = (
    <>
      <p className="sub">
        Agen AI memilih sendiri langkah berikutnya (tool calling). Status risiko, harga, dan perbandingan tetap dihitung dengan aturan yang sama untuk setiap misi.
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
                <strong>{(TOOL_LABEL[p.tool] ?? p.tool) + (arg ? ": " + arg : "")}</strong>
                {p.reason ? <div className="sub">Alasan AI: {p.reason}</div> : null}
              </div>
            </li>
          );
        })}
      </ol>
      {fb && <p className="sub">Agen sempat terganggu; sisa langkah dijalankan dengan urutan standar.</p>}
    </>
  );
  if (live) {
    return (
      <div className="agent-trail stack sm">
        <h3>Keputusan agen AI</h3>
        {body}
      </div>
    );
  }
  return (
    <details className="glass card sm agent-trail" open={open}>
      <summary>
        <strong>Cara agen AI mengerjakan misi ini</strong>
        <span className="sub"> · {ds.length} keputusan</span>
      </summary>
      {body}
    </details>
  );
}

async function copyText(t: string) {
  try {
    await navigator.clipboard.writeText(t);
    toast("Pesan disalin. Tempel di chat penjual.");
  } catch {
    toast("Tidak bisa menyalin otomatis; pilih teksnya lalu salin.");
  }
}

const ACTION_STATE: Record<string, [string, string]> = {
  proposed: ["Menunggu keputusan Anda", "warn"],
  approved: ["Disetujui", "ok"],
  rejected: ["Ditolak", ""],
  failed: ["Gagal", "bad"],
};

function ActionItem({ mid, a, onChange }: { mid: string; a: Action; onChange(): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [label, cls] = ACTION_STATE[a.status] ?? [a.status, ""];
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
      <p className="sub">Alasan agen: {a.why}</p>
      {a.preview ? <pre className="msg-preview">{a.preview}</pre> : null}
      {["proposed", "failed"].includes(a.status) ? (
        <div className="row">
          <button className="btn sm press" disabled={busy} onClick={() => decide("approve")}>
            <Icon name="check" size={16} />
            {a.status === "failed" ? "Coba lagi" : "Setujui"}
          </button>
          {a.status === "proposed" && (
            <button className="btn ghost sm press" disabled={busy} onClick={() => decide("reject")}>
              Tolak
            </button>
          )}
        </div>
      ) : a.status === "rejected" ? (
        <p className="sub">Tidak dijalankan.</p>
      ) : a.status === "failed" ? (
        <p className="err">{a.result?.error || "Gagal dijalankan."}</p>
      ) : a.kind === "email_summary" ? (
        <p className="sub">
          <Icon name="mail" size={16} /> Terkirim ke {a.result?.sent_to || "email Anda"}.
        </p>
      ) : (
        <div className="row">
          {a.kind === "seller_message" && a.preview ? (
            <button className="btn ghost sm press" onClick={() => copyText(a.preview!)}>
              Salin pesan
            </button>
          ) : null}
          {url ? (
            <a className="btn sm press" href={url} target="_blank" rel="noopener noreferrer">
              {a.kind === "open_cheaper" ? "Buka penawaran" : "Buka halaman iklan"}
              <Icon name="external" size={16} />
            </a>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function ActionsCard({ mid }: { mid: string }) {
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
    <section className="glass card stack sm actions-card" aria-label="Usulan tindakan dari agen">
      <div className="row sb">
        <h2>Usulan tindakan dari agen</h2>
        <Chip cls="info">Butuh persetujuan Anda</Chip>
      </div>
      <p className="sub">
        Agen hanya mengusulkan. Tidak ada yang dijalankan sebelum Anda menekan Setujui, dan Ventra tidak pernah membeli, membayar, atau menghubungi penjual atas nama
        Anda.
      </p>
      {acts.map((a) => (
        <ActionItem key={a.id} mid={mid} a={a} onChange={load} />
      ))}
    </section>
  );
}
