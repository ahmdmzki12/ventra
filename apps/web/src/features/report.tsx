/** Report rendering: the plain-language Smart Purchase report (layout_version 2), the technical detail, Business Starter. */
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { Report } from "../api/types";
import { useSession } from "../app/session";
import { Icon, type IconName } from "../components/Icon";
import { Chip, GuestSignup } from "../components/ui";
import { cleanExcerpt, isoToLocal, rp, safeUrl, when } from "../lib/format";
import { ATTR, KIND, MATCH, RISK, SEV } from "../lib/labels";

const SRC: Record<string, string> = { search_result: "Hasil pencarian web", user_url: "Tautan dari Anda", user_screenshot: "Screenshot dari Anda" };
const TIER: Record<string, string> = { A_official: "sumber resmi", B_reputable: "sumber tepercaya", C_user_generated: "dari pengguna", D_unverified: "belum terverifikasi" };

const Ext = ({ href, children }: { href: unknown; children: ReactNode }) => {
  const u = safeUrl(href);
  return u ? (
    <a href={u} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ) : (
    <>{children}</>
  );
};

/** Bar chart (revenue vs operating profit per scenario), plain SVG so it also prints. */
function ScenarioChart({ sc }: { sc: Report[] }) {
  const narrow = window.innerWidth < 600;
  const W = narrow ? 360 : 640;
  const H = narrow ? 250 : 230;
  const padL = 8;
  const padB = 34;
  const top = 26;
  const gw = (W - padL * 2) / sc.length;
  const bw = Math.min(narrow ? 40 : 54, gw / 3.2);
  const max = Math.max(1, ...sc.map((x) => Math.max(+x.revenue || 0, +x.operating_profit || 0)));
  const y = (v: number) => top + (H - padB - top) * (1 - Math.max(0, v) / max);
  const short = (v: number) => (v >= 1e6 ? "Rp" + (v / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt" : "Rp" + Math.round(v / 1e3) + " rb");
  return (
    <figure className="chartbox">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Grafik pendapatan dan laba operasi per skenario">
        <line x1={padL} x2={W - padL} y1={H - padB} y2={H - padB} className="ch-axis" />
        {sc.map((x, i) => {
          const cx = padL + gw * i + gw / 2;
          const rev = +x.revenue || 0;
          const op = +x.operating_profit || 0;
          const bars: [number, string, number][] = [
            [rev, "ch-rev", -bw - 3],
            [op, op < 0 ? "ch-loss" : "ch-op", 3],
          ];
          return (
            <g key={i}>
              {bars.map(([v, cls, dx]) => {
                const yy = y(Math.abs(v));
                const hh = Math.max(2, H - padB - yy);
                return (
                  <g key={cls}>
                    <rect x={cx + dx} y={yy} width={bw} height={hh} rx={6} className={cls} />
                    <text x={cx + dx + bw / 2} y={yy - 7} className="ch-val" textAnchor="middle">
                      {(v < 0 ? "−" : "") + short(Math.abs(v))}
                    </text>
                  </g>
                );
              })}
              <text x={cx} y={H - 12} className="ch-lbl" textAnchor="middle">
                {x.name}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="row">
        <span className="lg rev">Pendapatan</span>
        <span className="lg op">Laba operasi</span>
      </figcaption>
    </figure>
  );
}

// ---- Smart Purchase: plain-language report ------------------------------------------------------------------------
const VERDICT_ICON: Record<string, IconName> = { lower_risk: "check", caution: "warn", high_risk: "alert", insufficient_information: "clock" };
const FACT_CLS: Record<string, string> = { verified: "ok", unverified: "warn", user_provided: "warn", not_found: "" };
const RULES_PLAIN: [string, string][] = [
  ["RISIKO TINGGI", "ada laporan masalah serius (mis. barang tidak dikirim) dari minimal 2 sumber berbeda, atau 3 tanda bahaya sedang sekaligus."],
  ["INFORMASI BELUM CUKUP", "penjual tidak bisa dipastikan identitasnya, atau jejaknya di internet kurang dari 2 sumber."],
  ["WASPADA", "ada tanda bahaya, 2 atau lebih tanda kecil sekaligus, pembayaran belum jelas terlindungi, atau harga belum bisa dibandingkan."],
  ["RISIKO LEBIH RENDAH", "semua syarat di atas tidak berlaku: identitas jelas, ada di beberapa sumber, pembayaran terlindungi, harga wajar."],
];

function diffText(x: Report) {
  const pct = Math.abs(x.diff_pct).toLocaleString("id-ID", { maximumFractionDigits: 1 });
  return x.diff_sign === "-" ? "Hemat " + rp(x.diff_rp) + " (−" + pct + "%)" : "+" + rp(x.diff_rp) + " (+" + pct + "%)";
}

function StoreLink({ x }: { x: Report }) {
  return (
    <div className="row sb">
      <span className="k">Harga tertulis di sumber; cek lagi sebelum membeli</span>
      {safeUrl(x.url) ? (
        <a href={safeUrl(x.url)!} target="_blank" rel="noopener noreferrer">
          Lihat di {x.platform || "toko"}
          <span className="sr"> (membuka situs lain)</span>
        </a>
      ) : null}
    </div>
  );
}

function CardHead({ x }: { x: Report }) {
  return (
    <div className="row sb">
      <h4>{x.merchant}</h4>
      <span className="row nowrap">
        {x.platform ? <Chip>{x.platform}</Chip> : null}
        {x.label_text ? <Chip cls="info">{x.label_text}</Chip> : null}
      </span>
    </div>
  );
}

function AltCard({ x, premium }: { x: Report; premium: boolean }) {
  const list = (title: string, items: string[] | undefined, cls: string) =>
    items?.length ? (
      <div className={"alt-list " + cls}>
        <div className="k">{title}</div>
        <ul>
          {items.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <article className="alt-card">
      <CardHead x={x} />
      <div className="alt-price">{rp(x.total_cost)}</div>
      <div className={"diff " + (x.diff_sign === "-" ? "save" : "more")}>{diffText(x)}</div>
      {x.match_class === "equivalent" ? <div className="sub">Produk setara, bukan sama persis</div> : null}
      {list("Yang lebih baik", x.advantages, "good")}
      {premium ? list("Apa yang Anda dapat dengan selisih harga ini", x.you_get, "good") : null}
      {list("Kekurangan", x.drawbacks, "bad")}
      {x.reason ? (
        <p className="sub">
          <strong>Kenapa layak dipertimbangkan: </strong>
          {x.reason}
        </p>
      ) : null}
      {(x.notes ?? []).length ? <p className="sub">Catatan: {x.notes.join("; ")}</p> : null}
      <StoreLink x={x} />
    </article>
  );
}

function OtherCard({ x }: { x: Report }) {
  const facts = [
    x.rating != null
      ? "Rating " + String(x.rating).replace(".", ",") + (x.rating_count ? " dari " + Number(x.rating_count).toLocaleString("id-ID") + " penilaian" : "")
      : null,
    x.sold ? Number(x.sold).toLocaleString("id-ID") + "+ terjual" : null,
    x.match_class === "equivalent" ? "Produk setara, bukan sama persis" : null,
  ].filter(Boolean) as string[];
  return (
    <article className="alt-card">
      <CardHead x={x} />
      <div className="alt-price">{rp(x.total_cost)}</div>
      {facts.length ? (
        <ul>
          {facts.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      ) : null}
      {x.risk_status === "caution" ? (
        <p className="sub">
          <Chip cls="warn">Waspada</Chip> Ada hal yang perlu dicek pada penjual ini.
        </p>
      ) : null}
      <StoreLink x={x} />
    </article>
  );
}

function MarketBox({ m, price }: { m: Report | null | undefined; price: unknown }) {
  if (!m) return null;
  const ratio = price && Number(m.median) > 0 ? Number(price) / Number(m.median) : null;
  const cmp =
    ratio === null
      ? null
      : ratio >= 2.5
        ? "Harga yang Anda cek sekitar " + Math.round(ratio) + " kali harga tengah ini. Pastikan harga final ke penjual sebelum membayar."
        : ratio <= 0.5
          ? "Harga yang Anda cek jauh di bawah harga tengah ini. Hati-hati dengan harga yang terlalu murah."
          : "Harga yang Anda cek masih dalam kisaran wajar untuk produk sejenis.";
  return (
    <div className="market stack xs">
      <h3>Harga umum produk sejenis</h3>
      <p>
        Untuk "{m.query}" (merek apa saja), harga di toko online Indonesia berkisar {rp(m.low)} sampai {rp(m.high)}, dengan harga tengah {rp(m.median)} (dari{" "}
        {m.count} contoh).
      </p>
      {cmp ? <p className={ratio! >= 2.5 || ratio! <= 0.5 ? "warn-text" : "sub"}>{cmp}</p> : null}
      {(m.examples ?? []).length ? (
        <ul className="mex">
          {m.examples.map((x: Report, i: number) => (
            <li key={i}>
              <Ext href={x.url}>{x.name}</Ext> · <strong>{rp(x.price)}</strong>
              {x.platform ? <span className="k"> · {x.platform}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="k">Ini hanya gambaran harga pasar, bukan rekomendasi toko.</p>
    </div>
  );
}

function Bullets({ items, icon, cls, empty }: { items: string[]; icon: IconName; cls: string; empty: string }) {
  return items.length ? (
    <ul className={"blist " + cls}>
      {items.map((t, i) => (
        <li key={i}>
          <span className="bi" aria-hidden="true">
            <Icon name={icon} size={16} />
          </span>
          <span>{t}</span>
        </li>
      ))}
    </ul>
  ) : (
    <p className="sub">{empty}</p>
  );
}

function SmartSimple({ r }: { r: Report }) {
  const s = r.simple;
  const c = r.comparison ?? { cheaper: [], premium: [], notes: [], max_premium_pct: 30 };
  const st: string = s.status;
  const P = s.product ?? {};
  const noteFor = (kw: string) => (c.notes ?? []).find((n: string) => n.includes(kw)) ?? "Belum ditemukan.";
  const group = (title: string, sub: string, rows: Report[], premium: boolean, empty: string) => (
    <div className="alt-group stack sm">
      <h3>{title}</h3>
      <p className="sub">{sub}</p>
      {rows.length ? (
        <div className="alts">
          {rows.map((x, i) => (
            <AltCard key={i} x={x} premium={premium} />
          ))}
        </div>
      ) : (
        <p className="empty-note">{empty}</p>
      )}
    </div>
  );
  return (
    <>
      <section className={"glass card verdict v-" + st} aria-labelledby="vh">
        <div className="verdict-top">
          <span className="vicon" aria-hidden="true">
            <Icon name={VERDICT_ICON[st] ?? "shield"} size={30} />
          </span>
          <div className="stack xs">
            <Chip cls={RISK[st]}>{s.label}</Chip>
            <h2 id="vh">{s.headline}</h2>
          </div>
        </div>
        <p className="lead">{s.meaning}</p>
        <dl className="pmeta">
          <div>
            <dt>Produk</dt>
            <dd>{P.name || "-"}</dd>
          </div>
          <div>
            <dt>Harga</dt>
            <dd>{P.price ? rp(P.price) : "Belum diketahui"}</dd>
          </div>
          <div>
            <dt>Penjual</dt>
            <dd>{P.seller || "Tidak diketahui"}</dd>
          </div>
          <div>
            <dt>Sumber</dt>
            <dd>{P.source || "-"}</dd>
          </div>
        </dl>
        {r.summary ? (
          <details className="mini">
            <summary>Ringkasan dari AI</summary>
            <p>{r.summary}</p>
          </details>
        ) : null}
        <details className="mini">
          <summary>Bagaimana kategori ini ditentukan?</summary>
          <p className="sub">Kategori dihitung oleh aturan tetap, bukan opini AI. Aturannya dibaca dari atas:</p>
          <ol className="rules">
            {RULES_PLAIN.map(([k, v]) => (
              <li key={k}>
                <strong>{k}</strong>: {v}
              </li>
            ))}
          </ol>
          {(s.reasons ?? []).length ? <p className="sub">Untuk penjual ini: {s.reasons.join("; ")}.</p> : null}
        </details>
      </section>

      <section className="glass card stack sm" aria-labelledby="fh">
        <h2 id="fh">Data toko dan produk</h2>
        <p className="sub">Hijau = terbaca langsung dari halaman toko. Kuning = dari screenshot atau isian Anda, belum dicek.</p>
        {P.from_search ? (
          <div className="note-box">
            <p>
              <strong>{(P.platform || "Situs ini") + " menutup halaman produknya dari pembacaan otomatis."}</strong> Agen AI sudah mencari data iklan ini lewat mesin
              pencari, tetapi rating, jumlah terjual, dan label toko biasanya hanya tampil di halaman aslinya. VENTRA tidak menembus perlindungan situs dan tidak meminta
              akun Anda.
            </p>
            <p className="sub">
              Opsional: kalau ingin penilaian toko yang lengkap, mulai pemeriksaan baru dengan screenshot halaman produk (yang memperlihatkan harga, rating, dan jumlah
              terjual).
            </p>
            <Link className="btn ghost sm press" to="/new/smart">
              Cek ulang dengan screenshot
            </Link>
          </div>
        ) : null}
        <table className="t stackable facts">
          <thead>
            <tr>
              <th scope="col">Data</th>
              <th scope="col">Nilai</th>
              <th scope="col">Keterangan</th>
            </tr>
          </thead>
          <tbody>
            {s.facts.map((f: Report, i: number) => (
              <tr key={i} className={f.status === "not_found" ? "nf-row" : undefined}>
                <td data-label="Data">{f.label}</td>
                <td data-label="Nilai">{f.value}</td>
                <td data-label="Keterangan">
                  <Chip cls={FACT_CLS[f.status]}>{(f.status === "verified" ? "✓ " : f.status === "not_found" ? "– " : "! ") + f.status_text}</Chip>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="two">
        <section className="glass card stack sm" aria-labelledby="gh">
          <h2 id="gh">Sinyal positif</h2>
          <Bullets items={s.good} icon="check" cls="good" empty="Belum ada sinyal positif yang bisa dipastikan dari sumber." />
        </section>
        <section className="glass card stack sm" aria-labelledby="wh">
          <h2 id="wh">Yang perlu diwaspadai</h2>
          <Bullets items={s.watch} icon="warn" cls="bad" empty="Tidak ditemukan hal yang perlu diwaspadai di sumber yang kami periksa." />
        </section>
      </div>

      <section className="glass card stack" aria-labelledby="ah">
        <h2 id="ah">Pilihan lain yang bisa dipertimbangkan</h2>
        {s.searched_for ? (
          <p className="sub">
            Kami mencari "{s.searched_for}" di toko online Indonesia.
            {s.ignored_results ? " " + s.ignored_results + " hasil diabaikan (" + (s.ignored_reasons ?? []).join("; ") + ")." : ""}
          </p>
        ) : null}
        <MarketBox m={s.market} price={P.price} />
        {(c.others ?? []).length ? (
          <div className="alt-group stack sm">
            <h3>Toko lain yang menjual produk ini</h3>
            <p className="sub">Harga penawaran yang Anda cek belum diketahui, jadi toko lain diurutkan dari harga termurah.</p>
            <div className="alts">
              {c.others.map((x: Report, i: number) => (
                <OtherCard key={i} x={x} />
              ))}
            </div>
          </div>
        ) : null}
        {group("Lebih murah, penjual sebanding", "Produk sama, harga total lebih rendah, dan penilaian penjualnya tidak lebih buruk.", c.cheaper ?? [], false, noteFor("lebih murah"))}
        {group(
          "Lebih mahal, indikator kualitas lebih kuat",
          "Selisih harga paling banyak " + c.max_premium_pct + "% dan unggul pada minimal 2 hal yang terverifikasi.",
          c.premium ?? [],
          true,
          noteFor("lebih mahal"),
        )}
        <p className="k">Batas selisih harga: {c.max_premium_pct}%. Harga belum termasuk ongkir bila tidak tertulis.</p>
      </section>

      <section className="glass card stack sm" aria-labelledby="th">
        <h2 id="th">Saran sebelum membayar</h2>
        <ul className="checklist">
          {s.tips.map((t: string, i: number) => (
            <li key={i}>
              <span className="bi" aria-hidden="true">
                <Icon name="check" size={16} />
              </span>
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

// ---- technical detail (both mission types) -------------------------------------------------------------------------
function Sections({ sections }: { sections: Report[] }) {
  const [open, setOpen] = useState<boolean[]>(() => sections.map((s) => s.n <= 3));
  const all = open.every(Boolean);
  return (
    <div className="glass card">
      <div className="row sb">
        <h2>Laporan lengkap</h2>
        <button type="button" className="btn ghost sm press no-print" onClick={() => setOpen(sections.map(() => !all))}>
          {all ? "Tutup semua" : "Buka semua"}
        </button>
      </div>
      {sections.map((s, i) => (
        <details
          key={s.n}
          className="sec"
          open={open[i]}
          onToggle={(e) => {
            const v = (e.currentTarget as HTMLDetailsElement).open;
            setOpen((o) => (o[i] === v ? o : o.map((x, j) => (j === i ? v : x))));
          }}
        >
          <summary>
            {s.n}. {s.title}
          </summary>
          {s.claims.map((c: Report, j: number) => (
            <div key={j} className="claim">
              <div>{isoToLocal(c.text)}</div>
              <div className="k">
                {KIND[c.kind] ?? c.kind}
                {c.evidence_ids?.length ? " · bukti: " + c.evidence_ids.join(", ") : ""}
              </div>
            </div>
          ))}
        </details>
      ))}
    </div>
  );
}

function Technical({ r, techOnly }: { r: Report; techOnly: boolean }) {
  const ev: Report[] = r.evidence ?? [];
  return (
    <>
      {!techOnly && (
        <div className="glass card stack sm">
          <h2>Ringkasan</h2>
          <p>{r.summary}</p>
        </div>
      )}
      {r.type === "smart_purchase" ? (
        <>
          <div className="glass card stack sm">
            <div className="row sb">
              <h2>Penawaran awal</h2>
              <Chip cls={RISK[r.risk.status]}>{r.risk.label}</Chip>
            </div>
            <p className="sub">Dasar penilaian: {(r.risk.reasons ?? []).join("; ")}</p>
            {(r.risk.indicators ?? []).length ? (
              <ul>
                {r.risk.indicators.map((i: Report, k: number) => (
                  <li key={k}>
                    {i.label} (tingkat {SEV[i.severity] ?? i.severity}, {i.independent_sources} sumber)
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <h2>Perbandingan penawaran</h2>
          <div className="offers">
            {r.offers.map((o: Report) => (
              <div key={o.offer_id} className={"glass offer" + (o.is_best ? " best" : "")}>
                <div className="row">
                  {o.is_best && <Chip cls="info">Pilihan terbaik</Chip>}
                  {o.is_original && <Chip>Penawaran awal</Chip>}
                  {!o.eligible && <Chip cls="bad">Tidak layak</Chip>}
                </div>
                <h3>{o.merchant}</h3>
                <div className="price">{rp(o.total_cost)}</div>
                <div className="sub">{o.is_minimum_estimate ? "Estimasi minimum (ongkir/biaya belum diketahui)" : "Harga + ongkir"}</div>
                <div className="row">
                  <Chip cls={RISK[o.risk_status]}>{o.risk_label}</Chip>
                  {!o.is_original && <Chip>{MATCH[o.match_class] ?? o.match_class}</Chip>}
                </div>
                {o.ineligible_reasons?.length ? <p className="sub">{o.ineligible_reasons.join(", ")}</p> : null}
                {o.differing?.length ? <p className="sub">Beda: {o.differing.map((a: string) => ATTR[a] ?? a).join(", ")}</p> : null}
                {o.unknown?.length ? <p className="sub">Belum diketahui: {o.unknown.map((a: string) => ATTR[a] ?? a).join(", ")}</p> : null}
                {safeUrl(o.url) ? (
                  <a href={safeUrl(o.url)!} target="_blank" rel="noopener noreferrer">
                    Buka sumber
                  </a>
                ) : null}
              </div>
            ))}
          </div>
          {(r.seller_claims ?? []).length ? (
            <div className="glass card sm">
              <strong>Klaim penjual (tidak diverifikasi)</strong>
              <ul>
                {r.seller_claims.map((c: string, i: number) => (
                  <li key={i}>“{c}”</li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <BusinessFinance r={r} />
      )}
      <Sections sections={r.sections ?? []} />
      <div className="glass card stack sm">
        <h2>Sumber ({ev.length})</h2>
        {ev.length ? (
          ev.map((e) => (
            <div key={e.evidence_id} className="claim">
              <div>
                <strong>{e.evidence_id} </strong>
                {safeUrl(e.source_url) ? (
                  <a href={safeUrl(e.source_url)!} target="_blank" rel="noopener noreferrer">
                    {e.title || e.source_url}
                  </a>
                ) : (
                  e.title || e.source_type
                )}
              </div>
              <div className="k">
                {(SRC[e.source_type] ?? e.source_type) + " · " + (TIER[e.reliability_tier] ?? e.reliability_tier) + " · dicek " + when(e.retrieved_at)}
              </div>
              {e.excerpt ? <div className="sub excerpt">{cleanExcerpt(e.excerpt)}</div> : null}
            </div>
          ))
        ) : (
          <p className="sub">Tidak ada sumber.</p>
        )}
      </div>
    </>
  );
}

function BusinessFinance({ r }: { r: Report }) {
  const cols = ["Skenario", "Harga jual", "Terjual", "Pendapatan", "Margin kotor", "Laba operasi", "Titik impas"];
  const sc: Report[] = r.scenarios ?? [];
  return (
    <div className="glass card stack sm">
      <h2>Skenario keuangan (estimasi)</h2>
      {sc.length ? (
        <div className="overflow">
          <table className="t stackable">
            <thead>
              <tr>
                {cols.map((x) => (
                  <th key={x} scope="col">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sc.map((s) => (
                <tr key={s.name}>
                  <td data-label={cols[0]}>{s.name}</td>
                  <td data-label={cols[1]}>{rp(s.selling_price)}</td>
                  <td data-label={cols[2]}>{s.units_sold}</td>
                  <td data-label={cols[3]}>{rp(s.revenue)}</td>
                  <td data-label={cols[4]}>{s.gross_margin_pct}%</td>
                  <td data-label={cols[5]}>{rp(s.operating_profit)}</td>
                  <td data-label={cols[6]}>{s.break_even_units != null ? s.break_even_units + " unit" : s.break_even_note ? "Belum dihitung*" : "Tidak tercapai"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="sub">Skenario tidak dapat dihitung.</p>
      )}
      {sc.length ? <ScenarioChart sc={sc} /> : null}
      {sc.some((x) => x.break_even_note) ? (
        <p className="sub">
          * Titik impas belum dihitung karena biaya tetap per bulan (sewa, gaji, langganan) belum diisi. Tanpa biaya tetap, setiap unit yang terjual langsung untung.
        </p>
      ) : null}
      <p className="sub">Laba operasi bukan laba bersih (belum termasuk pajak). Lihat asumsi di bagian 11.</p>
    </div>
  );
}

// ---- whole report ----------------------------------------------------------------------------------------------------
/** Opens every collapsible part, then prints (the "Simpan PDF" button). */
export function printReport() {
  document.querySelectorAll<HTMLDetailsElement>("details.tech, details.sec").forEach((d) => {
    d.open = true;
  });
  window.print();
}

function PrintOrSignup({ onPrint }: { onPrint(): void }) {
  const { user } = useSession();
  return user?.is_guest ? (
    <span className="sub">
      <Icon name="lock" size={16} /> Ekspor PDF hanya untuk akun terdaftar. <GuestSignup text="Daftar gratis" />
    </span>
  ) : (
    <button className="btn ghost press" onClick={onPrint}>
      <Icon name="print" size={18} />
      Cetak / simpan PDF
    </button>
  );
}

export function ReportView({ r, sample }: { r: Report; sample?: boolean }) {
  const { user } = useSession();
  if (r.type === "smart_purchase" && r.simple) {
    return (
      <div className="stack">
        <SmartSimple r={r} />
        <details className="glass card tech">
          <summary>
            <span>Detail teknis</span>
            <span className="sub"> · semua penawaran, perhitungan, dan {(r.evidence ?? []).length} sumber</span>
          </summary>
          <div className="stack">
            <Technical r={r} techOnly />
          </div>
        </details>
        <p className="disclaimer">{r.disclaimer}</p>
        {!sample && (
          <div className="row no-print">
            <Link className="btn press" to="/new/smart">
              <Icon name="refresh" size={18} />
              Periksa tautan lain
            </Link>
            <Link className="btn ghost press" to="/dashboard">
              Kembali ke beranda
            </Link>
            <PrintOrSignup onPrint={printReport} />
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="stack">
      <Technical r={r} techOnly={false} />
      <p className="disclaimer">{r.disclaimer}</p>
      {sample ? (
        <div className="glass card stack sm center">
          <h2>Siap membuat laporan Anda sendiri?</h2>
          <p className="sub">Gratis 5 misi per bulan. Ceritakan tujuan Anda dalam beberapa kalimat.</p>
          <div className="row c">
            <Link className="btn press" to={user ? "/new/business" : "/register"}>
              Coba gratis
              <Icon name="arrow" size={18} />
            </Link>
            <Link className="btn ghost press" to="/pricing">
              Lihat harga
            </Link>
          </div>
        </div>
      ) : (
        <div className="row no-print">
          <Link className="btn press" to="/dashboard">
            Kembali ke beranda
          </Link>
          <PrintOrSignup onPrint={() => window.print()} />
        </div>
      )}
    </div>
  );
}
