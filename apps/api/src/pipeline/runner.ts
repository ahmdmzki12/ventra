import { asLang, withLang } from "../lib/i18n.js";
import type { Config } from "../config/env.js";
import type { Repo } from "../db/repo.js";
import type { Mission } from "../db/schema.js";
import { newId } from "../lib/crypto.js";
import type { Providers } from "../providers/index.js";
import { propose } from "./actions.js";
import { Ctx } from "./ctx.js";
import { BudgetExceeded, Cancelled, FetchError, NeedInput, ProviderError } from "./errors.js";
import { ACTIVE, S } from "./state.js";
import { validateReport } from "./validator.js";

export interface PipelineResult {
  report: Record<string, unknown>;
  /** number of report sections the validator expects */
  expectedSections: number;
  /** shown in the history list instead of the generic mission name */
  title?: string | null;
}

export type Pipeline = (ctx: Ctx) => Promise<PipelineResult>;
export type Pipelines = Record<string, Pipeline>;

/** A run is attempted at most this often (the first run + 2 restarts after a crash); then the mission fails. */
export const MAX_ATTEMPTS = 3;

/** Runs one mission to the end. Never throws: every failure ends as a mission status plus an error_log row. */
export async function runMission(repo: Repo, config: Config, prov: Providers, pipelines: Pipelines, m: Mission, ctx?: Ctx): Promise<void> {
  const mid = m.id;
  const c = ctx ?? new Ctx(repo, config, prov, m);
  const err = (source: string, message: string) => repo.logError(source, message, mid, m.owner).catch(() => {});
  try {
    await c.init();
    await repo.trySetStatus(mid, [S.PLANNING], S.RUNNING);
    const pipeline = pipelines[m.type];
    if (!pipeline) throw new Error(`no pipeline for mission type ${m.type}`);
    const { report, expectedSections, title } = await pipeline(c);
    if (title) await repo.updateInput(mid, { ...m.input, title: String(title).slice(0, 120) });
    await c.checkCancelled();
    await repo.trySetStatus(mid, [S.RUNNING], S.VALIDATING);
    const v = await c.task("validate", "Memeriksa laporan", async () => validateReport(report, new Set(c.evidence.keys()), expectedSections));
    await repo.saveReport(mid, report, v);
    if (v.ok) {
      await repo.trySetStatus(mid, [S.VALIDATING], S.COMPLETED);
      if (m.type === "smart_purchase") {
        // follow-up actions the agent proposes; none runs until the user approves it
        try {
          const acts = propose(report, m.input, await repo.getUser(m.owner));
          if (acts.length) await repo.addEvent(mid, "actions_proposed", { actions: acts });
        } catch {
          await err("internal", "Usulan tindakan tidak bisa dibuat.");
        }
      }
    } else {
      await repo.trySetStatus(mid, [S.VALIDATING], S.FAILED, { reason: "Laporan gagal validasi dan tidak ditampilkan sebagai hasil akhir." });
      await err("validation", `Laporan gagal validasi: ${v.issues.slice(0, 3).join("; ")}`);
    }
  } catch (e) {
    if (e instanceof Cancelled) return;
    if (e instanceof NeedInput) {
      await repo.trySetStatus(mid, [S.PLANNING, S.RUNNING], S.WAITING_FOR_INPUT, { question: e.question });
      return;
    }
    if (e instanceof ProviderError || e instanceof FetchError || e instanceof BudgetExceeded) {
      await repo.trySetStatus(mid, ACTIVE, S.FAILED, { reason: e.message.slice(0, 200) });
      const source = e instanceof ProviderError ? "provider" : e instanceof FetchError ? "fetch" : "budget";
      await err(source, `${e.constructor.name}: ${e.message}`);
      return;
    }
    console.error(`[ventra] pipeline failed for ${mid}:`, e);
    await repo.trySetStatus(mid, ACTIVE, S.FAILED, { reason: "Terjadi kesalahan internal." }).catch(() => {});
    await err("internal", "Kesalahan internal pada pipeline (detail di log server).");
  }
}

export interface QueueOptions {
  repo: Repo;
  config: Config;
  providers: Providers;
  pipelines: Pipelines;
  log?: (m: string) => void;
  leaseMs?: number;
  tickMs?: number;
}

/**
 * Mission queue for shared hosting: no separate worker process exists, so missions run inside the web process.
 * The queue lives in the database (status "planning" + a lease), which makes it survive restarts and work even when
 * the host runs several app processes: each mission is run by whichever process holds its lease, renewed every tick.
 * A process that dies stops renewing; its missions are picked up again (from the start) by the next tick anywhere.
 */
export class MissionQueue {
  readonly id = newId("wrk");
  private readonly active = new Map<string, { ctx: Ctx; done: Promise<void> }>();
  private timer: NodeJS.Timeout | null = null;
  private pumping: Promise<void> | null = null;
  private again = false;
  private stopped = false;
  private readonly leaseMs: number;
  private readonly tickMs: number;

  constructor(private readonly o: QueueOptions) {
    this.leaseMs = o.leaseMs ?? 90_000;
    this.tickMs = o.tickMs ?? 20_000;
  }

  private log(m: string) {
    this.o.log?.(m);
  }

  /** Starts the periodic tick (lease renewal, crash recovery, picking up queued missions). */
  start() {
    if (this.timer) return;
    this.stopped = false;
    this.timer = setInterval(() => void this.tick(), this.tickMs);
    this.timer.unref();
    void this.tick();
  }

  /** Something was queued: look for work now instead of at the next tick. */
  kick() {
    if (this.stopped) return;
    if (this.pumping) {
      this.again = true;
      return;
    }
    this.pumping = this.pump()
      .catch((e) => this.log(`antrean misi: ${(e as Error).message}`))
      .finally(() => {
        this.pumping = null;
        if (this.again) {
          this.again = false;
          this.kick();
        }
      });
  }

  get running(): string[] {
    return [...this.active.keys()];
  }

  async tick() {
    if (this.stopped) return;
    try {
      const held = await this.o.repo.renewLeases(this.id, this.running, this.leaseMs);
      for (const [mid, a] of this.active) if (!held.has(mid)) a.ctx.stopped = true; // someone else took over (or it was cancelled)
      await this.recoverOrphans();
    } catch (e) {
      this.log(`antrean misi: ${(e as Error).message}`);
    }
    this.kick();
  }

  /** Running/validating missions nobody works on any more: back to the queue, or failed after MAX_ATTEMPTS. */
  async recoverOrphans() {
    for (const m of await this.o.repo.orphanedMissions()) {
      if (this.active.has(m.id)) continue;
      if (m.runAttempts >= MAX_ATTEMPTS) {
        const ok = await this.o.repo.trySetStatus(m.id, [m.status as "running" | "validating"], S.FAILED, {
          reason: "Server berhenti beberapa kali saat misi berjalan. Silakan coba lagi.",
        });
        if (ok) await this.o.repo.logError("internal", "Misi dihentikan setelah server berhenti berulang kali.", m.id, m.owner);
      } else if (await this.o.repo.requeueOrphan(m.id, m.status as "running" | "validating")) {
        this.log(`misi ${m.id} dilanjutkan ulang dari awal setelah server berhenti`);
      }
    }
  }

  private async pump() {
    const slots = () => this.o.config.MISSION_CONCURRENCY - this.active.size;
    while (!this.stopped && slots() > 0) {
      const ids = (await this.o.repo.queuedMissionIds(slots() + 3)).filter((id) => !this.active.has(id));
      let started = 0;
      for (const id of ids) {
        if (slots() <= 0) break;
        if (!(await this.o.repo.claimMission(id, this.id, this.leaseMs))) continue; // another process took it
        const m = await this.o.repo.getMissionAny(id);
        if (!m) continue;
        if (m.runAttempts > MAX_ATTEMPTS) {
          await this.o.repo.trySetStatus(id, [S.PLANNING], S.FAILED, { reason: "Server berhenti beberapa kali saat misi berjalan. Silakan coba lagi." });
          continue;
        }
        this.launch(m);
        started++;
      }
      if (!started) break;
    }
  }

  private launch(m: Mission) {
    const ctx = new Ctx(this.o.repo, this.o.config, this.o.providers, m);
    // the mission runs in the language it was created in (report text, agent reasons, task names)
    const done = withLang(asLang(m.input.lang), () => runMission(this.o.repo, this.o.config, this.o.providers, this.o.pipelines, m, ctx))
      .catch(() => {})
      .finally(async () => {
        await this.o.repo.releaseLease(m.id, this.id).catch(() => {});
        this.active.delete(m.id);
        this.kick();
      });
    this.active.set(m.id, { ctx, done });
  }

  /** Resolves when nothing is running or queued in this process (tests). */
  async idle(timeoutMs = 10_000): Promise<void> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (this.pumping) await this.pumping;
      const pending = [...this.active.values()].map((a) => a.done);
      if (!pending.length && !this.pumping) return;
      await Promise.all(pending);
    }
    throw new Error("mission queue did not become idle");
  }

  /**
   * Shutdown (SIGTERM on redeploy): stop taking work and give the leases back, so the next process restarts the
   * interrupted missions immediately instead of after the lease runs out.
   */
  async stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const [mid, a] of this.active) {
      a.ctx.stopped = true;
      await this.o.repo.releaseLease(mid, this.id).catch(() => {});
    }
  }
}
