import { useEffect, useState } from "react";
import type { Health } from "@ventra/shared";
import { api } from "../api/client";

/** Fase 0 placeholder: proves the React build is served by the API and can reach it. Replaced in Fase 5. */
export function HomePage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Health>("/health").then(setHealth, (e: { message: string }) => setError(e.message));
  }, []);

  return (
    <main className="page stack">
      <section className="hero">
        <span className="eyebrow">From Complexity to Clarity.</span>
        <h1>
          Cek penjualnya sebelum <span className="grad-text">membayar.</span>
        </h1>
        <p className="lead">VENTRA versi Node.js + React sedang dibangun (Fase 0: fondasi).</p>
      </section>
      <div className="glass card stack sm">
        <h3>Status server</h3>
        {error && <div className="err">{error}</div>}
        {health && (
          <p className="sub">
            Server {health.status} · database {health.database} · versi {health.version}
            {health.providers_missing?.length ? ` · belum dikonfigurasi: ${health.providers_missing.join("; ")}` : ""}
          </p>
        )}
        {!health && !error && <p className="sub">Memeriksa…</p>}
      </div>
    </main>
  );
}
